export interface TagCounts {
  [species: string]: number;
}

export interface SearchResult {
  id?: string;
  fileName?: string;
  fileType: "image" | "video" | string;
  originalUrl: string;
  thumbnailUrl?: string;
  tags: TagCounts;
  status?: "processing" | "ready" | "failed" | string;
  confidence?: number;
  createdAt?: string;
}

export interface ApiMessage {
  message: string;
}

export interface SearchByTagsRequest {
  tags: TagCounts;
}

export interface SearchBySpeciesRequest {
  species: string[];
}

export interface BulkTagUpdateRequest {
  urls: string[];
  tags: string[];
  operation: 1 | 0;
}

export interface DeleteFilesRequest {
  urls: string[];
}

export interface NotificationSubscribeRequest {
  email: string;
  tags: string[];
}

export interface PopularTag {
  tag: string;
  count: number;
}
