"use client";

import * as React from "react";
import { SUBTOPIC_INFO } from "@/components/montessori/data";
import styles from "./progress.module.css";

type SubtopicPopoverProps = {
  subtopic: string;
  subjectName?: string;
  topicName?: string;
  aliases?: string[];
  anchorRect: DOMRect;
  onClose: () => void;
};

export function SubtopicPopover({
  subtopic,
  subjectName,
  topicName,
  aliases,
  anchorRect,
  onClose,
}: SubtopicPopoverProps) {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const desc = SUBTOPIC_INFO[subtopic] || "Description coming soon for this subtopic.";
  const distinctSubjectName =
    subjectName && topicName && subjectName.trim().toLowerCase() === topicName.trim().toLowerCase()
      ? undefined
      : subjectName;
  const breadcrumb = [distinctSubjectName, topicName].filter(Boolean).join(" · ");

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener("keydown", onKey);
    const t = window.setTimeout(() => window.addEventListener("mousedown", onClick), 0);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(t);
      window.removeEventListener("mousedown", onClick);
    };
  }, [onClose]);

  const popW = 290;
  const margin = 12;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  let left = anchorRect.right + 10;
  let top = anchorRect.top - 6;
  if (left + popW > vw - margin) {
    left = Math.max(margin, anchorRect.left - popW - 10);
  }
  if (left < margin || vw < 600) {
    left = Math.max(margin, Math.min(vw - popW - margin, (vw - popW) / 2));
    top = Math.min(vh - 180, anchorRect.bottom + 8);
  }
  top = Math.max(margin, Math.min(vh - 180, top));

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`About ${subtopic}`}
      className={styles.fadeIn}
      style={{
        position: "fixed",
        left,
        top,
        width: popW,
        maxWidth: `calc(100vw - ${margin * 2}px)`,
        background: "var(--color-surface)",
        border: "1px solid var(--color-border)",
        borderRadius: 14,
        padding: "14px 16px",
        boxShadow: "0 18px 40px rgba(42,39,35,0.18), 0 4px 12px rgba(42,39,35,0.08)",
        zIndex: 80,
        fontSize: 13,
        lineHeight: 1.5,
        color: "var(--color-ink)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 10,
          marginBottom: 8,
        }}
      >
        <div className="label-cap" style={{ color: "var(--color-ink-muted)" }}>
          About this subtopic
        </div>
        <button
          type="button"
          className="tap"
          onClick={onClose}
          aria-label="Close"
          style={{
            background: "transparent",
            border: 0,
            color: "var(--color-ink-muted)",
            fontSize: 14,
            padding: 0,
            lineHeight: 1,
            cursor: "pointer",
          }}
        >
          ✕
        </button>
      </div>
      {breadcrumb ? (
        <div
          style={{
            fontSize: 11.5,
            fontWeight: 500,
            color: "var(--color-ink-muted)",
            marginBottom: 3,
          }}
        >
          {breadcrumb}
        </div>
      ) : null}
      <div
        style={{
          fontSize: 14,
          fontWeight: 600,
          color: "var(--color-ink)",
          marginBottom: 4,
        }}
      >
        {subtopic}
      </div>
      {aliases && aliases.length > 0 ? (
        <div
          style={{
            fontSize: 11.5,
            color: "var(--color-ink-muted)",
            marginBottom: 6,
          }}
        >
          Also known as: {aliases.join(", ")}
        </div>
      ) : null}
      <div style={{ color: "var(--color-ink-secondary)" }}>{desc}</div>
    </div>
  );
}
