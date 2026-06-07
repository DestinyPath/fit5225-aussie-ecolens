import { useMemo } from "react";
import type { PopularTag } from "../api/types";

interface TagWordCloudProps {
  tags: PopularTag[];
  loading?: boolean;
  disabled?: boolean;
  selectedTag?: string;
  onSelect: (tag: string) => void;
}

const CLOUD_COLORS = [
  "#1565a8",
  "#2f9b64",
  "#c9a227",
  "#3584d4",
  "#26a269",
  "#5ba3d9",
  "#8aab40",
  "#d4a017",
  "#1f8f54",
  "#6b9fd4",
  "#2f7fbf",
  "#689f38",
  "#0288d1",
  "#7cb342",
  "#38a868"
];

function displayLabel(tag: string) {
  return tag.replace(/_/g, " ");
}

function fontSizeForRank(rank: number, label: string) {
  let size = rank === 0 ? 1.28 : rank <= 3 ? 1.06 : rank <= 7 ? 0.94 : 0.84;

  if (label.length > 26) {
    size -= 0.12;
  } else if (label.length > 22) {
    size -= 0.08;
  } else if (label.length > 18) {
    size -= 0.04;
  }

  return `${Math.max(0.78, size)}rem`;
}

export function TagWordCloud({ tags, loading, disabled, selectedTag, onSelect }: TagWordCloudProps) {
  const sorted = useMemo(
    () => [...tags].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)),
    [tags]
  );

  if (loading) {
    return (
      <div className="tag-word-cloud tag-word-cloud-panel" aria-busy="true">
        <span className="tag-word-cloud-label">Popular species</span>
        <p className="tag-word-cloud-empty">Loading word cloud…</p>
      </div>
    );
  }

  if (sorted.length === 0) {
    return null;
  }

  return (
    <div className="tag-word-cloud tag-word-cloud-panel" aria-label="Popular species word cloud">
      <div className="tag-word-cloud-header">
        <span className="tag-word-cloud-label">Popular species</span>
        <p className="tag-word-cloud-hint">Click a species to search</p>
      </div>
      <div className={disabled ? "tag-word-cloud-canvas is-disabled" : "tag-word-cloud-canvas"}>
        <div className="tag-word-cloud-stage">
          {sorted.map((item, index) => {
            const label = displayLabel(item.tag);
            const isActive = item.tag === selectedTag;

            return (
              <button
                className={isActive ? "tag-word-cloud-chip active" : "tag-word-cloud-chip"}
                key={item.tag}
                type="button"
                disabled={disabled}
                style={{
                  fontSize: fontSizeForRank(index, label),
                  color: isActive ? "#ffffff" : CLOUD_COLORS[index % CLOUD_COLORS.length]
                }}
                onClick={() => onSelect(item.tag)}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
