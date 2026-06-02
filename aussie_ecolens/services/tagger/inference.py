from __future__ import annotations

import logging
import os
import tempfile
from collections import Counter
from math import isfinite
from time import perf_counter
from pathlib import Path

# Reduce thread/memory spikes on Mac when loading MegaDetector + PyTorch.
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")
os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")

import numpy as np
import torch
import torchvision.transforms as transforms
import yaml
from PIL import Image

from classes import CLASSES


def _patch_torch_load_for_legacy_checkpoints() -> None:
    """MegaDetector's mdv5a.pt is a pickled YOLO checkpoint; PyTorch 2.6+ defaults weights_only=True."""
    if getattr(torch.load, "_ecolens_legacy_patch", False):
        return

    _original_torch_load = torch.load

    def _torch_load(*args, **kwargs):
        kwargs.setdefault("weights_only", False)
        return _original_torch_load(*args, **kwargs)

    _torch_load._ecolens_legacy_patch = True  # type: ignore[attr-defined]
    torch.load = _torch_load  # type: ignore[method-assign]


_patch_torch_load_for_legacy_checkpoints()

logger = logging.getLogger("tagger")
TagCounts = dict[str, int]

_MODEL = None
_DEVICE: str | None = None
_MD_PATH: Path | None = None
_SPECIES_PATH: Path | None = None
_CONF_THRESH = 0.05
_SNIP_SIZE = 600
_TRANSFORM = transforms.Compose(
    [
        transforms.Resize((480, 480)),
        transforms.ToTensor(),
    ]
)


def _resolve_device() -> str:
    if os.getenv("TAGGER_FORCE_CPU", "1").lower() in {"1", "true", "yes"}:
        return "cpu"
    if torch.cuda.is_available():
        return "cuda"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def _skip_megadetector() -> bool:
    return os.getenv("SKIP_MEGADETECTOR", "").lower() in {"1", "true", "yes"}


def _read_config() -> dict:
    config_path = Path(__file__).resolve().parent / "config.yaml"
    config: dict = {}
    if config_path.exists():
        with config_path.open("r", encoding="utf-8") as handle:
            config = yaml.safe_load(handle) or {}
    for key in list(config.keys()):
        if key in os.environ:
            config[key] = os.environ[key]
    return config


def _model_dir() -> Path:
    return Path(os.getenv("MODEL_DIR", Path(__file__).resolve().parent / "models"))


def validate_model_files() -> dict[str, str]:
    model_dir = _model_dir()
    md_path = Path(os.getenv("MEGADETECTOR_MODEL_PATH", model_dir / "mdv5a.pt"))
    species_path = Path(os.getenv("SPECIES_MODEL_PATH", model_dir / "model.pt"))
    if not md_path.exists():
        raise FileNotFoundError(f"MegaDetector weights not found: {md_path}")
    if not species_path.exists():
        raise FileNotFoundError(f"Species model not found: {species_path}")
    return {"megadetector": str(md_path), "species": str(species_path)}


def ensure_models_loaded() -> None:
    global _MODEL, _DEVICE, _MD_PATH, _SPECIES_PATH, _CONF_THRESH, _SNIP_SIZE

    if _MODEL is not None:
        return

    config = _read_config()
    _CONF_THRESH = float(config.get("LOWER_CONF", _CONF_THRESH))
    _SNIP_SIZE = int(config.get("SNIP_SIZE", _SNIP_SIZE))

    paths = validate_model_files()
    _MD_PATH = Path(paths["megadetector"])
    _SPECIES_PATH = Path(paths["species"])

    _DEVICE = _resolve_device()
    logger.info("Loading species model on %s ...", _DEVICE)
    _MODEL = torch.load(str(_SPECIES_PATH), map_location=_DEVICE, weights_only=False)
    _MODEL.eval()
    _MODEL.to(_DEVICE)
    logger.info("Species model ready.")


def _snip_detections(image_path: Path) -> list[Image.Image]:
    img = Image.open(image_path).convert("RGB")

    if _skip_megadetector():
        logger.warning("SKIP_MEGADETECTOR=1 — classifying full frame only.")
        return [img.resize((_SNIP_SIZE, _SNIP_SIZE), Image.BILINEAR)]

    try:
        from megadetector.detection import run_detector_batch
    except ModuleNotFoundError:
        # megadetector 5.x installs top-level `detection` (course demo uses 4.x layout).
        from detection import run_detector_batch

    logger.info("Running MegaDetector on %s ...", image_path.name)
    md_data = run_detector_batch.load_and_run_detector_batch(
        image_file_names=[str(image_path)],
        model_file=str(_MD_PATH),
    )
    logger.info("MegaDetector finished.")
    if not md_data:
        return []

    entry = md_data[0]
    detections = entry.get("detections", [])
    width, height = img.size
    crops: list[Image.Image] = []

    for detection in detections:
        if detection.get("category") != "1":
            continue
        conf = float(detection.get("conf", 0))
        if conf < _CONF_THRESH:
            continue

        x, y, w, h = detection["bbox"]
        left = int(x * width)
        top = int(y * height)
        right = int((x + w) * width)
        bottom = int((y + h) * height)
        crop = img.crop((left, top, right, bottom))
        crops.append(crop.resize((_SNIP_SIZE, _SNIP_SIZE), Image.BILINEAR))

    if not crops:
        crops.append(img.resize((_SNIP_SIZE, _SNIP_SIZE), Image.BILINEAR))

    return crops


@torch.no_grad()
def _classify_crop(crop: Image.Image) -> tuple[str, float]:
    ensure_models_loaded()
    assert _MODEL is not None and _DEVICE is not None

    tensor = _TRANSFORM(crop.convert("RGB"))
    batch = tensor.unsqueeze(0).permute(0, 2, 3, 1).to(_DEVICE)
    logits = _MODEL(batch)
    probs = torch.softmax(logits, dim=1)[0].cpu().numpy()
    best_idx = int(np.argmax(probs))
    return CLASSES[best_idx], float(probs[best_idx])


def predict_image_path(image_path: Path) -> TagCounts:
    ensure_models_loaded()
    logger.info("Predicting tags for %s", image_path.name)
    counts: Counter[str] = Counter()
    confidences: list[float] = []

    for crop in _snip_detections(image_path):
        species, confidence = _classify_crop(crop)
        counts[species] += 1
        confidences.append(confidence)

    if not counts:
        species, _ = _classify_crop(Image.open(image_path).convert("RGB"))
        counts[species] = 1

    return dict(counts)


def predict_image_bytes(content: bytes, file_name: str) -> TagCounts:
    suffix = Path(file_name).suffix or ".jpg"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(content)
        tmp_path = Path(tmp.name)
    try:
        return predict_image_path(tmp_path)
    finally:
        tmp_path.unlink(missing_ok=True)


def _classify_video_frame(frame_rgb: Image.Image) -> str:
    """Species model on one frame (no MegaDetector) — fast enough for ~10 frames within API limits."""
    ensure_models_loaded()
    crop = frame_rgb.convert("RGB").resize((_SNIP_SIZE, _SNIP_SIZE), Image.BILINEAR)
    species, _ = _classify_crop(crop)
    return species


def _top_k_tags(tags: Counter[str], k: int) -> TagCounts:
    if k <= 0:
        return {}
    ordered = sorted(tags.items(), key=lambda item: (-int(item[1]), str(item[0])))
    return {species: int(count) for species, count in ordered[:k] if int(count) > 0}


def predict_video_bytes(content: bytes, file_name: str) -> TagCounts:
    suffix = Path(file_name).suffix or ".mp4"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(content)
        video_path = Path(tmp.name)

    try:
        import cv2

        max_frames = int(os.getenv("MAX_VIDEO_FRAMES", "10"))
        max_seconds = float(os.getenv("MAX_VIDEO_SECONDS", "8"))
        counts: Counter[str] = Counter()
        capture = cv2.VideoCapture(str(video_path))
        start = perf_counter()
        frame_index = 0
        sampled = 0

        try:
            fps = float(capture.get(cv2.CAP_PROP_FPS) or 0.0)
            # Some codecs/containers report 0, NaN, or wildly incorrect fps. Fall back to ~1fps via a conservative step.
            if not isfinite(fps) or fps < 0.5 or fps > 240:
                step = 30
            else:
                step = max(int(round(fps)), 1)

            logger.info(
                "Video %s: sampling up to %d frames at ~1 fps (step=%d, max_seconds=%.1f)",
                file_name,
                max_frames,
                step,
                max_seconds,
            )

            while True:
                if perf_counter() - start > max_seconds:
                    logger.warning(
                        "Video %s: stopping early after %.1fs (sampled=%d/%d)",
                        file_name,
                        max_seconds,
                        sampled,
                        max_frames,
                    )
                    break

                ok, frame = capture.read()
                if not ok:
                    break
                if frame_index % step == 0:
                    if sampled >= max_frames:
                        break
                    sampled += 1
                    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                    species = _classify_video_frame(Image.fromarray(rgb))
                    counts[species] += 1
                frame_index += 1
        finally:
            capture.release()

        if not counts:
            raise ValueError("No frames could be read from the video.")
        # Return the top-2 vote winners to avoid long tail noise in UI.
        return _top_k_tags(counts, 2)
    finally:
        video_path.unlink(missing_ok=True)
