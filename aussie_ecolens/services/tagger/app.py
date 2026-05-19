from __future__ import annotations

import mimetypes
from contextlib import asynccontextmanager

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

import logging

from inference import predict_image_bytes, predict_video_bytes, validate_model_files

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.model_paths = validate_model_files()
    logging.getLogger("tagger").info(
        "Tagger started. Models load on first /predict (1–3 min, needs ~8GB RAM)."
    )
    yield


app = FastAPI(title="Aussie EcoLens Tagger", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _is_video(file_name: str, content_type: str | None) -> bool:
    if content_type and content_type.startswith("video/"):
        return True
    guessed, _ = mimetypes.guess_type(file_name)
    return bool(guessed and guessed.startswith("video/"))


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/predict")
async def predict(file: UploadFile = File(...)) -> dict[str, dict[str, int]]:
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    file_name = file.filename or "upload.bin"
    logging.getLogger("tagger").info("Received predict request: %s", file_name)
    try:
        if _is_video(file_name, file.content_type):
            tags = predict_video_bytes(content, file_name)
        else:
            tags = predict_image_bytes(content, file_name)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Tagging failed: {exc}") from exc

    return {"tags": tags}
