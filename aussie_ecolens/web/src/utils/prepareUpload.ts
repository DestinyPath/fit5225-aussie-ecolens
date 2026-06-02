import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";

import { IMAGE_COMPRESS_ABOVE_BYTES, MAX_UPLOAD_BYTES } from "./uploadLimits";

/** Keep uploads short: tagger samples ~1 fps, so 8s ~= up to 8 frames. */
const MAX_VIDEO_SECONDS = 8;

type ProgressCallback = (message: string) => void;

let ffmpegLoader: Promise<FFmpeg> | null = null;

function isVideo(file: File) {
  return file.type.startsWith("video/") || /\.(mp4|mov|webm|avi|mkv|m4v)$/i.test(file.name);
}

function isImage(file: File) {
  return file.type.startsWith("image/") || /\.(jpe?g|png|gif|webp|bmp|heic)$/i.test(file.name);
}

function replaceExtension(name: string, extension: string) {
  return name.includes(".") ? name.replace(/\.[^.]+$/, extension) : `${name}${extension}`;
}

async function getVideoDurationSeconds(file: File): Promise<number> {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        video.onloadedmetadata = null;
        video.onerror = null;
      };
      video.onloadedmetadata = () => {
        cleanup();
        resolve();
      };
      video.onerror = () => {
        cleanup();
        reject(new Error("Could not read video metadata."));
      };
    });
    const duration = Number(video.duration);
    return Number.isFinite(duration) ? duration : 0;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function loadFfmpeg(onProgress?: ProgressCallback): Promise<FFmpeg> {
  if (!ffmpegLoader) {
    ffmpegLoader = (async () => {
      onProgress?.("Loading video encoder (first time may take a moment)...");
      const ffmpeg = new FFmpeg();
      const base = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm";
      await ffmpeg.load({
        coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, "application/wasm")
      });
      return ffmpeg;
    })();
  }
  return ffmpegLoader;
}

async function compressImage(file: File, maxBytes: number, onProgress?: ProgressCallback): Promise<File> {
  onProgress?.(`Compressing image ${file.name}...`);
  const bitmap = await createImageBitmap(file);
  let quality = file.size > 4 * 1024 * 1024 ? 0.75 : 0.88;
  let scale = file.size > 4 * 1024 * 1024 ? 0.85 : 1;

  try {
    while (quality >= 0.35) {
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("Canvas is not available in this browser.");
      }
      context.drawImage(bitmap, 0, 0, width, height);

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, "image/jpeg", quality);
      });

      if (blob && blob.size <= maxBytes) {
        return new File([blob], replaceExtension(file.name, ".jpg"), { type: "image/jpeg" });
      }

      quality -= 0.12;
      if (quality < 0.55) {
        scale *= 0.85;
      }
    }
  } finally {
    bitmap.close();
  }

  throw new Error(
    `Could not compress ${file.name} below ${(maxBytes / (1024 * 1024)).toFixed(1)} MB. Try a smaller image.`
  );
}

async function compressVideo(file: File, maxBytes: number, onProgress?: ProgressCallback): Promise<File> {
  const ffmpeg = await loadFfmpeg(onProgress);
  const inputName = `input-${Date.now()}${file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")) : ".mp4"}`;
  const outputName = "output.mp4";
  const pretrimName = "pretrim.mp4";

  await ffmpeg.writeFile(inputName, await fetchFile(file));

  let sourceName = inputName;
  const durationSeconds = await getVideoDurationSeconds(file).catch(() => 0);
  if (durationSeconds > MAX_VIDEO_SECONDS + 0.25) {
    onProgress?.(`Trimming video to ${MAX_VIDEO_SECONDS}s for upload...`);
    await ffmpeg.exec([
      "-i",
      inputName,
      "-t",
      String(MAX_VIDEO_SECONDS),
      "-vf",
      "scale='min(640,iw)':-2",
      "-c:v",
      "libx264",
      "-preset",
      "fast",
      "-crf",
      "32",
      "-c:a",
      "aac",
      "-b:a",
      "64k",
      "-movflags",
      "+faststart",
      pretrimName
    ]);
    sourceName = pretrimName;
    // Original input is no longer needed once we have the trimmed intermediate.
    await ffmpeg.deleteFile(inputName).catch(() => undefined);
  }

  const attempts = [
    { scale: 1280, crf: 28, audioK: 96 },
    { scale: 960, crf: 30, audioK: 64 },
    { scale: 640, crf: 32, audioK: 48 },
    { scale: 480, crf: 34, audioK: 48 }
  ];

  try {
    for (const attempt of attempts) {
      onProgress?.(
        `Compressing video ${file.name} (${attempt.scale}px wide, quality ${attempt.crf})...`
      );
      await ffmpeg.exec([
        "-i",
        sourceName,
        "-vf",
        `scale='min(${attempt.scale},iw)':-2`,
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        String(attempt.crf),
        "-c:a",
        "aac",
        "-b:a",
        `${attempt.audioK}k`,
        "-movflags",
        "+faststart",
        outputName
      ]);

      const data = await ffmpeg.readFile(outputName);
      const bytes = data instanceof Uint8Array ? data : new TextEncoder().encode(String(data));
      await ffmpeg.deleteFile(outputName);

      if (bytes.byteLength <= maxBytes) {
        const blob = new Blob([new Uint8Array(bytes)], { type: "video/mp4" });
        return new File([blob], replaceExtension(file.name, ".mp4"), { type: "video/mp4" });
      }
    }

    onProgress?.(`Further compressing ${file.name}...`);
    await ffmpeg.exec([
      "-i",
      sourceName,
      "-vf",
      "scale='min(480,iw)':-2",
      "-c:v",
      "libx264",
      "-preset",
      "fast",
      "-crf",
      "36",
      "-c:a",
      "aac",
      "-b:a",
      "48k",
      "-movflags",
      "+faststart",
      outputName
    ]);

    const trimmed = await ffmpeg.readFile(outputName);
    const trimmedBytes = trimmed instanceof Uint8Array ? trimmed : new TextEncoder().encode(String(trimmed));
    if (trimmedBytes.byteLength <= maxBytes) {
      const blob = new Blob([new Uint8Array(trimmedBytes)], { type: "video/mp4" });
      return new File([blob], replaceExtension(file.name, ".mp4"), { type: "video/mp4" });
    }
  } finally {
    if (sourceName === inputName) {
      await ffmpeg.deleteFile(inputName).catch(() => undefined);
    }
    if (sourceName === pretrimName) {
      await ffmpeg.deleteFile(pretrimName).catch(() => undefined);
    }
    await ffmpeg.deleteFile(outputName).catch(() => undefined);
  }

  throw new Error(
    `Could not compress ${file.name} below ${(maxBytes / (1024 * 1024)).toFixed(1)} MB. Upload a shorter clip.`
  );
}

export async function prepareFileForUpload(
  file: File,
  maxBytes: number = MAX_UPLOAD_BYTES,
  onProgress?: ProgressCallback
): Promise<File> {
  if (isVideo(file)) {
    return compressVideo(file, maxBytes, onProgress);
  }

  if (isImage(file)) {
    if (file.size > IMAGE_COMPRESS_ABOVE_BYTES || file.size > maxBytes) {
      return compressImage(file, maxBytes, onProgress);
    }
    return file;
  }

  if (file.size <= maxBytes) {
    return file;
  }

  throw new Error(
    `${file.name} is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Only images and videos can be auto-compressed.`
  );
}

export async function prepareFilesForUpload(
  files: FileList | File[],
  maxBytes: number = MAX_UPLOAD_BYTES,
  onProgress?: ProgressCallback
): Promise<File[]> {
  const prepared: File[] = [];
  for (const file of Array.from(files)) {
    prepared.push(await prepareFileForUpload(file, maxBytes, onProgress));
  }
  return prepared;
}
