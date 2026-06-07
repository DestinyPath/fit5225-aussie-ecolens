import { env } from "../config/env";
import type {
  ApiMessage,
  BulkTagUpdateRequest,
  DeleteFilesRequest,
  NotificationSubscribeRequest,
  PopularTag,
  SearchBySpeciesRequest,
  SearchByTagsRequest,
  SearchResult
} from "./types";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    if (response.status === 413) {
      throw new ApiError(
        "File too large for upload. AWS Lambda allows about 6 MB per request (use a smaller or compressed file).",
        413
      );
    }

    const fallback = `Request failed with status ${response.status}`;
    let message = fallback;

    try {
      const body = (await response.json()) as Partial<ApiMessage>;
      message = body.message ?? fallback;
    } catch {
      message = fallback;
    }

    throw new ApiError(message, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

function createHeaders(token: string, json = true) {
  const headers = new Headers({
    Authorization: `Bearer ${token}`
  });

  if (json) {
    headers.set("Content-Type", "application/json");
  }

  return headers;
}

function endpoint(path: string) {
  const base = env.apiBaseUrl.trim().replace(/\/$/, "").split("?")[0].split("#")[0];
  if (!base) {
    throw new ApiError("VITE_API_BASE_URL is not configured.", 0);
  }
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

export async function uploadFiles(files: FileList | File[], token: string) {
  const form = new FormData();
  Array.from(files).forEach((file) => form.append("files", file));

  const response = await fetch(endpoint("/uploads"), {
    method: "POST",
    headers: createHeaders(token, false),
    body: form
  });

  return parseResponse<SearchResult[]>(response);
}

export async function getObservation(id: string, token: string) {
  const response = await fetch(endpoint(`/observations/${encodeURIComponent(id)}`), {
    headers: createHeaders(token, false)
  });

  return parseResponse<SearchResult>(response);
}

export async function searchByTags(payload: SearchByTagsRequest, token: string) {
  const response = await fetch(endpoint("/search/tags"), {
    method: "POST",
    headers: createHeaders(token),
    body: JSON.stringify(payload)
  });

  return parseResponse<SearchResult[]>(response);
}

export async function searchBySpecies(payload: SearchBySpeciesRequest, token: string) {
  const response = await fetch(endpoint("/search/species"), {
    method: "POST",
    headers: createHeaders(token),
    body: JSON.stringify(payload)
  });

  return parseResponse<SearchResult[]>(response);
}

export async function getPopularTags(token: string, limit = 15) {
  const response = await fetch(endpoint(`/tags/popular?limit=${limit}`), {
    headers: createHeaders(token, false)
  });

  const body = await parseResponse<{ tags: PopularTag[] }>(response);
  return body.tags;
}

export async function lookupFullImage(thumbnailUrl: string, token: string) {
  const response = await fetch(endpoint(`/lookup/full-image?thumbnailUrl=${encodeURIComponent(thumbnailUrl)}`), {
    headers: createHeaders(token, false)
  });

  return parseResponse<{ originalUrl: string }>(response);
}

export async function searchByUploadedFile(file: File, token: string) {
  const form = new FormData();
  form.append("file", file);

  const response = await fetch(endpoint("/search/file"), {
    method: "POST",
    headers: createHeaders(token, false),
    body: form
  });

  return parseResponse<SearchResult[]>(response);
}

export async function updateTags(payload: BulkTagUpdateRequest, token: string) {
  const response = await fetch(endpoint("/tags/bulk"), {
    method: "POST",
    headers: createHeaders(token),
    body: JSON.stringify(payload)
  });

  return parseResponse<ApiMessage>(response);
}

export async function deleteFiles(payload: DeleteFilesRequest, token: string) {
  const response = await fetch(endpoint("/files/delete"), {
    method: "POST",
    headers: createHeaders(token),
    body: JSON.stringify(payload)
  });

  return parseResponse<ApiMessage>(response);
}

export async function subscribeToNotifications(payload: NotificationSubscribeRequest, token: string) {
  const response = await fetch(endpoint("/notifications/subscribe"), {
    method: "POST",
    headers: createHeaders(token),
    body: JSON.stringify(payload)
  });

  return parseResponse<ApiMessage>(response);
}
