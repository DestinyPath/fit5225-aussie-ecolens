import { type DragEvent, type FormEvent, useEffect, useRef, useState } from "react";
import {
  deleteFiles,
  getObservation,
  getPopularTags,
  lookupFullImage,
  searchBySpecies,
  searchByTags,
  searchByUploadedFile,
  subscribeToNotifications,
  updateTags,
  uploadFiles
} from "../api/client";
import type { PopularTag, SearchResult, TagCounts } from "../api/types";
import { ResultGrid } from "../components/ResultGrid";
import { StatusMessage } from "../components/StatusMessage";
import { TagWordCloud } from "../components/TagWordCloud";
import { env } from "../config/env";
import { prepareFilesForUpload } from "../utils/prepareUpload";
import {
  formatMegabytes,
  IMAGE_COMPRESS_ABOVE_BYTES,
  MAX_UPLOAD_BYTES
} from "../utils/uploadLimits";

interface DashboardPageProps {
  accessToken: string;
}

type Status = {
  type: "info" | "success" | "error";
  message: string;
} | null;

type ActiveTool = "upload" | "search" | "manage" | "alerts";

const POLL_INTERVAL_MS = 4000;
const POLL_TIMEOUT_MS = 180000;

function delay(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function isProcessingResult(result: SearchResult) {
  return result.status === "processing";
}

function parseTagCounts(input: string): TagCounts {
  const value = input.trim();

  if (!value) {
    throw new Error("Please enter at least one tag.");
  }

  if (value.startsWith("{")) {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(parsed).map(([tag, count]) => {
        const numericCount = Number(count);
        if (!tag || !Number.isFinite(numericCount) || numericCount < 1) {
          throw new Error("Tag counts must be positive numbers.");
        }
        return [tag, numericCount];
      })
    );
  }

  return Object.fromEntries(
    value.split(/[,\n]/).map((item) => {
      const [tag, count = "1"] = item.split(":").map((part) => part.trim());
      const numericCount = Number(count);
      if (!tag || !Number.isFinite(numericCount) || numericCount < 1) {
        throw new Error("Use tag:count format, for example koala:2.");
      }
      return [tag, numericCount];
    })
  );
}

function parseList(input: string) {
  return input
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function selectedFileNames(files: FileList | null): string[] {
  if (!files) {
    return [];
  }
  return Array.from(files).map((file) => file.name);
}

function formatActionError(error: unknown) {
  if (error instanceof Error && error.message === "Failed to fetch") {
    return `Cannot connect to the API at ${env.apiBaseUrl || "VITE_API_BASE_URL"}. Check that the backend is running and VITE_API_BASE_URL is correct.`;
  }

  return error instanceof Error ? error.message : "Something went wrong.";
}

export function DashboardPage({ accessToken }: DashboardPageProps) {
  const [results, setResults] = useState<SearchResult[]>([]);
  const [status, setStatus] = useState<Status>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [activeTool, setActiveTool] = useState<ActiveTool>("upload");
  const pollRun = useRef(0);

  const [uploadFilesInput, setUploadFilesInput] = useState<FileList | null>(null);
  const [uploadDragActive, setUploadDragActive] = useState(false);
  const [tagQuery, setTagQuery] = useState('{"koala": 1}');
  const [speciesQuery, setSpeciesQuery] = useState("koala, wombat");
  const [thumbnailUrl, setThumbnailUrl] = useState("");
  const [queryFile, setQueryFile] = useState<File | null>(null);
  const [adminUrls, setAdminUrls] = useState("");
  const [adminTags, setAdminTags] = useState("");
  const [tagOperation, setTagOperation] = useState<"1" | "0">("1");
  const [notificationEmail, setNotificationEmail] = useState("");
  const [notificationTags, setNotificationTags] = useState("");
  const [popularTags, setPopularTags] = useState<PopularTag[]>([]);
  const [popularTagsLoading, setPopularTagsLoading] = useState(false);
  const [selectedCloudTag, setSelectedCloudTag] = useState("");

  useEffect(() => {
    if (activeTool !== "search" || !accessToken) {
      return;
    }

    let cancelled = false;
    setPopularTagsLoading(true);

    getPopularTags(accessToken, 15)
      .then((tags) => {
        if (!cancelled) {
          setPopularTags(tags);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPopularTags([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setPopularTagsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeTool, accessToken]);

  async function runAction<T>(message: string, action: () => Promise<T>) {
    pollRun.current += 1;
    setIsBusy(true);
    setStatus({ type: "info", message });

    try {
      const response = await action();
      setStatus({ type: "success", message: "Done." });
      return response;
    } catch (error) {
      setStatus({
        type: "error",
        message: formatActionError(error)
      });
      return null;
    } finally {
      setIsBusy(false);
    }
  }

  async function pollProcessingResults(initialResults: SearchResult[]) {
    const runId = (pollRun.current += 1);
    let latest = initialResults;
    const deadline = Date.now() + POLL_TIMEOUT_MS;

    while (Date.now() < deadline && latest.some(isProcessingResult)) {
      await delay(POLL_INTERVAL_MS);
      if (runId !== pollRun.current) {
        return;
      }

      latest = await Promise.all(
        latest.map(async (result) => {
          if (!isProcessingResult(result) || !result.id) {
            return result;
          }
          try {
            return await getObservation(result.id, accessToken);
          } catch {
            return result;
          }
        })
      );

      if (runId !== pollRun.current) {
        return;
      }
      setResults(latest);
    }

    if (runId !== pollRun.current) {
      return;
    }

    const processing = latest.filter(isProcessingResult).length;
    const failed = latest.filter((result) => result.status === "failed").length;
    if (processing > 0) {
      setStatus({ type: "info", message: `${processing} upload(s) are still processing.` });
    } else if (failed > 0) {
      setStatus({ type: "error", message: `${failed} upload(s) failed during processing.` });
    } else {
      setStatus({ type: "success", message: "Processing complete." });
    }
  }

  async function handleUpload(event: FormEvent) {
    event.preventDefault();
    if (!uploadFilesInput || uploadFilesInput.length === 0) {
      setStatus({ type: "error", message: "Please choose at least one image or video." });
      return;
    }

    if (/[?&]code=/.test(window.location.search)) {
      setStatus({ type: "info", message: "Finishing sign-in… try upload again in a moment." });
      return;
    }

    if (!accessToken) {
      setStatus({ type: "error", message: "Not signed in. Please sign in again." });
      return;
    }

    pollRun.current += 1;
    setIsBusy(true);
    try {
      const needsCompression = Array.from(uploadFilesInput).some(
        (file) =>
          file.size > MAX_UPLOAD_BYTES ||
          file.size > IMAGE_COMPRESS_ABOVE_BYTES ||
          /\.(mp4|mov|webm|avi|mkv|m4v)$/i.test(file.name)
      );
      if (needsCompression) {
        setStatus({
          type: "info",
          message: "Preparing media (large images are compressed; videos over 8s are trimmed)..."
        });
      }

      const prepared = await prepareFilesForUpload(uploadFilesInput, MAX_UPLOAD_BYTES, (message) => {
        setStatus({ type: "info", message });
      });

      setStatus({ type: "info", message: "Uploading files..." });
      const response = await uploadFiles(prepared, accessToken);
      setResults(response);
      const processing = response.filter(isProcessingResult).length;
      if (processing > 0) {
        setStatus({
          type: "info",
          message: `Uploaded ${response.length} file result(s); ${processing} processing in the background.`
        });
        void pollProcessingResults(response);
      } else {
        setStatus({
          type: "success",
          message: needsCompression
            ? `Uploaded ${response.length} file result(s) after compression.`
            : `Uploaded ${response.length} file result(s).`
        });
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : typeof error === "string"
            ? error
            : `Upload failed: ${JSON.stringify(error)}`;
      setStatus({
        type: "error",
        message
      });
    } finally {
      setIsBusy(false);
    }
  }

  function handleUploadDragOver(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setUploadDragActive(true);
  }

  function handleUploadDragLeave(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setUploadDragActive(false);
  }

  function handleUploadDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setUploadDragActive(false);
    if (event.dataTransfer.files?.length) {
      setUploadFilesInput(event.dataTransfer.files);
    }
  }

  async function handleTagSearch(event: FormEvent) {
    event.preventDefault();

    let tags: TagCounts;
    try {
      tags = parseTagCounts(tagQuery);
    } catch (error) {
      setStatus({
        type: "error",
        message: error instanceof Error ? error.message : "Please check the tag query."
      });
      return;
    }

    const response = await runAction("Searching by tag counts...", () => searchByTags({ tags }, accessToken));
    if (response) {
      pollRun.current += 1;
      setResults(response);
      setStatus({ type: "success", message: `Found ${response.length} matching result(s).` });
    }
  }

  async function performSpeciesSearch(species: string[]) {
    const response = await runAction("Searching by species...", () => searchBySpecies({ species }, accessToken));
    if (response) {
      pollRun.current += 1;
      setResults(response);
      setStatus({ type: "success", message: `Found ${response.length} matching result(s).` });
    }
  }

  async function handleSpeciesSearch(event: FormEvent) {
    event.preventDefault();
    const species = parseList(speciesQuery);
    if (species.length === 0) {
      setStatus({ type: "error", message: "Please enter at least one species." });
      return;
    }

    setSelectedCloudTag(species.length === 1 ? species[0] : "");
    await performSpeciesSearch(species);
  }

  async function handleWordCloudSelect(tag: string) {
    setSpeciesQuery(tag);
    setSelectedCloudTag(tag);
    await performSpeciesSearch([tag]);
  }

  async function lookupThumbnailUrl(url: string) {
    const response = await runAction("Looking up original image...", () =>
      lookupFullImage(url.trim(), accessToken)
    );
    if (response) {
      window.open(response.originalUrl, "_blank", "noreferrer");
    }
  }

  async function handleThumbnailLookup(event: FormEvent) {
    event.preventDefault();
    if (!thumbnailUrl.trim()) {
      setStatus({ type: "error", message: "Please paste a thumbnail URL." });
      return;
    }
    await lookupThumbnailUrl(thumbnailUrl);
  }

  async function handleQueryFileSearch(event: FormEvent) {
    event.preventDefault();
    if (!queryFile) {
      setStatus({ type: "error", message: "Please choose a query image or video." });
      return;
    }

    const response = await runAction("Detecting query file tags...", () => searchByUploadedFile(queryFile, accessToken));
    if (response) {
      pollRun.current += 1;
      setResults(response);
      setStatus({ type: "success", message: `Found ${response.length} matching result(s).` });
    }
  }

  async function handleTagUpdate(event: FormEvent) {
    event.preventDefault();
    const urls = parseList(adminUrls);
    const tags = parseList(adminTags);

    if (urls.length === 0 || tags.length === 0) {
      setStatus({ type: "error", message: "Please enter URLs and tags." });
      return;
    }

    const response = await runAction("Updating tags...", () =>
      updateTags({ urls, tags, operation: Number(tagOperation) as 1 | 0 }, accessToken)
    );
    if (response) {
      setStatus({ type: "success", message: response.message || "Tags updated." });
    }
  }

  async function handleDelete() {
    const urls = parseList(adminUrls);

    if (urls.length === 0) {
      setStatus({ type: "error", message: "Please enter file URLs to delete." });
      return;
    }

    const response = await runAction("Deleting files...", () => deleteFiles({ urls }, accessToken));
    if (response) {
      pollRun.current += 1;
      setResults((current) => current.filter((result) => !urls.includes(result.originalUrl)));
      setStatus({ type: "success", message: response.message || "Files deleted." });
    }
  }

  async function handleSubscribe(event: FormEvent) {
    event.preventDefault();
    const tags = parseList(notificationTags);

    if (!notificationEmail.trim() || tags.length === 0) {
      setStatus({ type: "error", message: "Please enter an email and at least one tag." });
      return;
    }

    const response = await runAction("Subscribing to notifications...", () =>
      subscribeToNotifications({ email: notificationEmail.trim(), tags }, accessToken)
    );
    if (response) {
      setStatus({ type: "success", message: response.message || "Notification subscription created." });
    }
  }

  const tools: Array<{ id: ActiveTool; title: string; description: string }> = [
    {
      id: "upload",
      title: "Upload",
      description: "Add new wildlife images or videos"
    },
    {
      id: "search",
      title: "Search",
      description: "Find observations by species or image"
    },
    {
      id: "manage",
      title: "Manage",
      description: "Edit tags and remove files"
    },
    {
      id: "alerts",
      title: "Alerts",
      description: "Subscribe to species updates"
    }
  ];

  return (
    <div className="dashboard">
      {status && (
        <StatusMessage type={status.type} onDismiss={() => setStatus(null)}>
          {status.message}
        </StatusMessage>
      )}

      <section className="workspace-layout">
        <aside className="dashboard-sidebar">
          <div className="workspace-summary">
            <span className="summary-label">Current session</span>
            <strong>{results.length}</strong>
            <span>matching result{results.length === 1 ? "" : "s"}</span>
          </div>

          <nav className="workflow-tabs" aria-label="Aussie EcoLens tools">
            {tools.map((tool) => (
              <button
                className={activeTool === tool.id ? "tab-button active" : "tab-button"}
                key={tool.id}
                type="button"
                onClick={() => setActiveTool(tool.id)}
              >
                <span>{tool.title}</span>
                <small>{tool.description}</small>
              </button>
            ))}
          </nav>

          <div className="capability-list" aria-label="Platform capabilities">
            <span>Cognito auth</span>
            <span>Images & videos</span>
            <span>Species + tag counts</span>
          </div>
        </aside>

        <div className="tool-panel">
          {activeTool === "upload" && (
            <div className="panel-section">
              <div className="section-heading">
                <p className="eyebrow">New observation</p>
                <h2>Upload media</h2>
                <p>Choose one or more images or videos. Processing starts automatically after upload.</p>
              </div>

              <form className="form-card" onSubmit={handleUpload}>
                <label
                  className={uploadDragActive ? "file-drop file-drop-active" : "file-drop"}
                  onDragOver={handleUploadDragOver}
                  onDragLeave={handleUploadDragLeave}
                  onDrop={handleUploadDrop}
                >
                  <input
                    type="file"
                    accept="image/*,video/*"
                    multiple
                    onChange={(event) => setUploadFilesInput(event.currentTarget.files)}
                  />
                  <span>Drag files here or click to browse</span>
                  {selectedFileNames(uploadFilesInput).length > 0 ? (
                    <ul className="selected-file-list">
                      {selectedFileNames(uploadFilesInput).map((name, index) => (
                        <li key={`${name}-${index}`}>{name}</li>
                      ))}
                    </ul>
                  ) : (
                    <small>
                      Images over {formatMegabytes(IMAGE_COMPRESS_ABOVE_BYTES)} are auto-compressed
                      (Lambda limit ~{formatMegabytes(MAX_UPLOAD_BYTES)} per upload). Videos over 8s
                      are trimmed to 8s.
                    </small>
                  )}
                </label>

                <button type="submit" disabled={isBusy}>
                  Start upload
                </button>
              </form>
            </div>
          )}

          {activeTool === "search" && (
            <div className="panel-section panel-section-search">
              <div className="section-heading">
                <p className="eyebrow">Observation library</p>
                <h2>Search detections</h2>
                <p>Search by known species, required tag counts, a reference file, or a thumbnail URL.</p>
              </div>

              <div className="stacked-forms">
                <form className="form-card elevated-card" onSubmit={handleSpeciesSearch}>
                  <label>
                    Species
                    <input
                      type="text"
                      value={speciesQuery}
                      onChange={(event) => {
                        setSpeciesQuery(event.currentTarget.value);
                        setSelectedCloudTag("");
                      }}
                      placeholder="koala, wombat"
                    />
                  </label>
                  <button type="submit" disabled={isBusy}>
                    Search species
                  </button>
                </form>

                <form className="form-card elevated-card" onSubmit={handleTagSearch}>
                  <label>
                    Minimum counts
                    <input
                      type="text"
                      value={tagQuery}
                      onChange={(event) => setTagQuery(event.currentTarget.value)}
                      placeholder="koala:2, wombat:1"
                    />
                  </label>
                  <button type="submit" disabled={isBusy}>
                    Search tag counts
                  </button>
                </form>

                <form className="form-card elevated-card" onSubmit={handleQueryFileSearch}>
                  <label>
                    Reference file
                    <input
                      type="file"
                      accept="image/*,video/*"
                      onChange={(event) => setQueryFile(event.currentTarget.files?.[0] ?? null)}
                    />
                  </label>
                  <button type="submit" disabled={isBusy}>
                    Match similar tags
                  </button>
                </form>

                <form className="form-card elevated-card" onSubmit={handleThumbnailLookup}>
                  <label>
                    Thumbnail URL
                    <input
                      type="url"
                      placeholder="https://.../thumbnails/abc123.jpg"
                      value={thumbnailUrl}
                      onChange={(event) => setThumbnailUrl(event.currentTarget.value)}
                    />
                  </label>
                  <p className="muted form-hint">
                    Use <strong>Copy thumbnail URL</strong> on a result card, paste here, then open the original.
                  </p>
                  <button type="submit" disabled={isBusy}>
                    Open original image
                  </button>
                </form>
              </div>

              <TagWordCloud
                tags={popularTags}
                loading={popularTagsLoading}
                disabled={isBusy}
                selectedTag={selectedCloudTag}
                onSelect={handleWordCloudSelect}
              />
            </div>
          )}

          {activeTool === "manage" && (
            <div className="panel-section">
              <div className="section-heading">
                <p className="eyebrow">Curate records</p>
                <h2>Manage observations</h2>
                <p>
                  Paste one or more <strong>original</strong> file URLs (from Open original), one per line.
                  Thumbnail URLs also work for images.
                </p>
              </div>

              <form className="form-card admin-form" onSubmit={handleTagUpdate}>
                <label>
                  File URLs
                  <textarea
                    value={adminUrls}
                    onChange={(event) => setAdminUrls(event.currentTarget.value)}
                    placeholder="https://.../originals/{checksum}.mp4"
                    rows={4}
                  />
                </label>
                <label>
                  Tags
                  <input
                    type="text"
                    placeholder="koala, wombat"
                    value={adminTags}
                    onChange={(event) => setAdminTags(event.currentTarget.value)}
                  />
                </label>
                <label>
                  Action
                  <select
                    value={tagOperation}
                    onChange={(event) => setTagOperation(event.currentTarget.value as "1" | "0")}
                  >
                    <option value="1">Add tags</option>
                    <option value="0">Remove tags</option>
                  </select>
                </label>
                <div className="button-row">
                  <button type="submit" disabled={isBusy}>
                    Save tag changes
                  </button>
                  <button className="danger-button" type="button" disabled={isBusy} onClick={handleDelete}>
                    Delete selected files
                  </button>
                </div>
              </form>
            </div>
          )}

          {activeTool === "alerts" && (
            <div className="panel-section">
              <div className="section-heading">
                <p className="eyebrow">Species watchlist</p>
                <h2>Notification alerts</h2>
                <p>
                  Receive email when observations include your species tags. After subscribing, confirm the
                  AWS SNS message in your inbox.
                </p>
              </div>

              <form className="form-card" onSubmit={handleSubscribe}>
                <label>
                  Email address
                  <input
                    type="email"
                    placeholder="student@example.com"
                    value={notificationEmail}
                    onChange={(event) => setNotificationEmail(event.currentTarget.value)}
                  />
                </label>
                <label>
                  Species tags
                  <input
                    type="text"
                    placeholder="koala, wombat"
                    value={notificationTags}
                    onChange={(event) => setNotificationTags(event.currentTarget.value)}
                  />
                </label>
                <button type="submit" disabled={isBusy}>
                  Create alert
                </button>
              </form>
            </div>
          )}
        </div>

        <div className="results-panel">
          <div className="results-heading">
            <div className="section-heading compact">
              <p className="eyebrow">Results</p>
              <h2>Observation matches</h2>
            </div>
            <span className="result-count">{results.length}</span>
          </div>
          <ResultGrid results={results} />
        </div>
      </section>
    </div>
  );
}
