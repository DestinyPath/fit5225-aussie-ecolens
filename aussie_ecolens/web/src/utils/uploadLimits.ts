/**
 * AWS Lambda sync invoke payload is ~6 MB (stricter than API Gateway's 10 MB).
 * Stay under 5 MB after multipart overhead.
 */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/** Compress images above this size before upload (even if under MAX). */
export const IMAGE_COMPRESS_ABOVE_BYTES = 1 * 1024 * 1024;

export function formatMegabytes(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
