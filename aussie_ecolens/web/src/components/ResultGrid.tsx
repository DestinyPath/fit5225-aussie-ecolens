import { useState } from "react";
import type { SearchResult } from "../api/types";

interface ResultGridProps {
  results: SearchResult[];
}

function formatTags(tags: SearchResult["tags"]) {
  return Object.entries(tags);
}

function statusLabel(status: SearchResult["status"]) {
  if (status === "processing") {
    return "Processing";
  }
  if (status === "failed") {
    return "Failed";
  }
  return null;
}

async function copyText(value: string) {
  await navigator.clipboard.writeText(value);
}

export function ResultGrid({ results }: ResultGridProps) {
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  if (results.length === 0) {
    return (
      <section className="empty-state">
        <div className="empty-icon">A</div>
        <h2>No observations selected</h2>
        <p>Upload media or run a search to populate this area with matching records.</p>
      </section>
    );
  }

  return (
    <section className="results-grid" aria-label="Search results">
      {results.map((result, index) => {
        const displayUrl = result.thumbnailUrl || result.originalUrl;
        const processing = result.status === "processing";
        const failed = result.status === "failed";
        const tags = formatTags(result.tags);
        const label = statusLabel(result.status);

        return (
          <article className="result-card" key={`${result.originalUrl}-${index}`}>
            {processing ? (
              <div className="processing-placeholder">
                <span>Processing</span>
              </div>
            ) : result.fileType === "image" ? (
              <a href={result.originalUrl} target="_blank" rel="noreferrer">
                <img src={displayUrl} alt={result.fileName || "Wildlife observation"} />
              </a>
            ) : (
              <div className="video-placeholder">
                <span>Video</span>
                <a href={result.originalUrl} target="_blank" rel="noreferrer">
                  Open full video
                </a>
              </div>
            )}

            <div className="result-card-body">
              <h3>{result.fileName || `Observation ${index + 1}`}</h3>
              <p className="muted">{result.fileType === "image" ? "Image observation" : "Video observation"}</p>
              {label && <span className={`status-pill status-pill-${result.status}`}>{label}</span>}
              <div className="tag-list">
                {tags.map(([tag, count]) => (
                  <span className="tag-pill" key={tag}>
                    {tag} <strong>{count}</strong>
                  </span>
                ))}
                {tags.length === 0 && (
                  <span className="tag-empty">
                    {processing ? "Detecting tags..." : failed ? "Processing failed" : "No tags"}
                  </span>
                )}
              </div>
              {typeof result.confidence === "number" && <p className="muted">Confidence {result.confidence}</p>}
              {!processing && result.thumbnailUrl && result.fileType === "image" && (
                <button
                  type="button"
                  className="text-link"
                  onClick={async () => {
                    await copyText(result.thumbnailUrl!);
                    setCopiedUrl(result.thumbnailUrl!);
                    window.setTimeout(() => setCopiedUrl(null), 2000);
                  }}
                >
                  {copiedUrl === result.thumbnailUrl ? "Copied!" : "Copy thumbnail URL"}
                </button>
              )}
              {!processing && (
                <a href={result.originalUrl} target="_blank" rel="noreferrer">
                  Open original
                </a>
              )}
            </div>
          </article>
        );
      })}
    </section>
  );
}
