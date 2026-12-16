"use client";

import * as React from "react";
import type { DeskChangelogEntry, TermReviewService } from "./desk-service";

function when(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Saved changes for one report, read from the audit trail the app already keeps. */
export function ChangelogButton({
  reportId,
  studentId,
  termId,
  service,
  saveVersion,
}: {
  reportId: string;
  studentId: string;
  termId: string;
  service: TermReviewService;
  saveVersion: number;
}) {
  const [open, setOpen] = React.useState(false);
  const [state, setState] = React.useState<"idle" | "loading" | "ready" | "error">("idle");
  const [entries, setEntries] = React.useState<DeskChangelogEntry[]>([]);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    let current = true;
    setState("loading");
    void service.loadChangelog({ reportId, studentId, termId }).then(
      (savedEntries) => {
        if (!current) return;
        setEntries(savedEntries);
        setState("ready");
      },
      (e: Error) => {
        if (!current) return;
        setError(e.message);
        setState("error");
      }
    );
    return () => {
      current = false;
    };
  }, [open, reportId, saveVersion, service, studentId, termId]);

  return (
    <div className="trs-changelog">
      <button
        type="button"
        className="trs-strip-link"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Changelog
      </button>
      {open ? (
        <div className="trs-changelog-panel" role="region" aria-label="Report changelog">
          {state === "loading" ? <p className="trs-hint">Loading changes…</p> : null}
          {state === "error" ? <p className="trs-hint">{error}</p> : null}
          {state === "ready" && !entries.length ? (
            <p className="trs-hint">No saved changes yet. Edits appear here once they save.</p>
          ) : null}
          {entries.length ? (
            <ol className="trs-changelog-list">
              {entries.map((entry, index) => (
                <li key={`${entry.at}-${index}`}>
                  <span className="trs-changelog-when">{when(entry.at)}</span>
                  <span className="trs-changelog-what">
                    {entry.summary}
                    {entry.actor ? (
                      <span className="trs-changelog-who"> · {entry.actor}</span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
