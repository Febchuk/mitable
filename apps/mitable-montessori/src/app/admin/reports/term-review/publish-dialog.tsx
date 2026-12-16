"use client";

import * as React from "react";
import type { DeskPublishPreview, TermReviewService } from "./desk-service";

const STATUS_TEXT: Record<string, string> = {
  draft: "draft",
  changes_requested: "sent back to the teacher",
  submitted_for_review: "submitted for review",
  in_review: "in review",
  approved: "approved",
};

type Phase = "checking" | "ready" | "publishing" | "done" | "error";

/**
 * Publication confirmation. Nothing is sent until the admin confirms here, and
 * the warning says plainly that parents receive the reports by email.
 */
export function PublishDialog({
  open,
  onClose,
  classroomId,
  termId,
  className,
  missingReports,
  reportIds,
  previewOnly,
  service,
  flushAll,
  onPublished,
}: {
  open: boolean;
  onClose: () => void;
  classroomId: string;
  termId: string;
  className: string;
  missingReports: number;
  reportIds: string[];
  previewOnly: boolean;
  service: TermReviewService;
  flushAll: () => Promise<{ ok: boolean; failed: string[] }>;
  onPublished: () => void;
}) {
  const [phase, setPhase] = React.useState<Phase>("checking");
  const [preview, setPreview] = React.useState<DeskPublishPreview | null>(null);
  const [message, setMessage] = React.useState("");
  const [failures, setFailures] = React.useState<Array<{ name: string; error: string }>>([]);
  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  const cancelRef = React.useRef<HTMLButtonElement | null>(null);

  const prepare = React.useCallback(async () => {
    setPhase("checking");
    setMessage("");
    setFailures([]);
    const flushed = await flushAll();
    if (!flushed.ok) {
      setPhase("error");
      setMessage(`Finish saving ${flushed.failed.join(", ")} before publishing.`);
      return;
    }
    try {
      const next = await service.preparePublish(classroomId, termId);
      const ids = new Set(next.reports.map((report) => report.id));
      if (ids.size !== reportIds.length || reportIds.some((id) => !ids.has(id))) {
        throw new Error("The reports have changed. Search again before publishing.");
      }
      setPreview(next);
      setPhase("ready");
    } catch (e) {
      setPhase("error");
      setMessage((e as Error).message);
    }
  }, [classroomId, flushAll, reportIds, service, termId]);

  React.useEffect(() => {
    if (!open) return;
    void prepare();
  }, [open, prepare]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && phase !== "publishing") {
        onClose();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose, phase]);

  React.useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => cancelRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  const publish = async () => {
    if (!preview) return;
    setPhase("publishing");
    try {
      const { outcomes } = await service.publish({
        classroomId,
        termId,
        reports: preview.reports.map(({ id, updatedAt }) => ({ id, updatedAt })),
      });
      const names = new Map(preview.reports.map((row) => [row.id, row.studentName]));
      const failed = outcomes.filter((row) => !row.ok);
      setFailures(
        failed.map((row) => ({ name: names.get(row.id) ?? "A child", error: row.error ?? "" }))
      );
      setMessage(
        `${outcomes.length - failed.length} of ${outcomes.length} reports published to parents.${
          failed.length ? " Fix the ones below before trying again." : ""
        }`
      );
      setPhase("done");
      onPublished();
    } catch (e) {
      setPhase("error");
      setMessage((e as Error).message);
    }
  };

  if (!open) return null;

  const count = preview?.reports.length ?? 0;
  const statuses = new Map<string, number>();
  for (const row of preview?.reports ?? [])
    statuses.set(row.status, (statuses.get(row.status) ?? 0) + 1);
  const breakdown = [...statuses]
    .map(([status, total]) => `${total} ${STATUS_TEXT[status] ?? status}`)
    .join(", ");

  return (
    <div
      className="trs-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && phase !== "publishing") onClose();
      }}
    >
      <div
        className="trs-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="trs-dialog-title"
        ref={dialogRef}
      >
        <h2 id="trs-dialog-title">
          {phase === "done" ? `${className}: publishing finished` : `Publish ${className}?`}
        </h2>

        {phase === "checking" ? (
          <p className="trs-dialog-text">Checking what will be sent…</p>
        ) : null}

        {phase === "ready" && preview ? (
          <>
            <p className="trs-dialog-warning">
              Publishing emails each report to that child&apos;s parents. They can read it straight
              away and you can&apos;t undo it here.
            </p>
            <p className="trs-dialog-text">
              {count
                ? `${count} report${count === 1 ? "" : "s"} will be published${
                    breakdown ? ` (${breakdown})` : ""
                  }.`
                : "No unpublished reports are left in this class."}
              {missingReports
                ? ` ${missingReports} child${missingReports === 1 ? " has" : "ren have"} no report and will be left out.`
                : ""}
            </p>
            {previewOnly ? (
              <p className="trs-dialog-text trs-dialog-note">
                Local preview: publishing is off and no email will be sent.
              </p>
            ) : null}
            <div className="trs-dialog-actions">
              <button
                type="button"
                className="trs-btn trs-btn-primary"
                disabled={previewOnly || count === 0}
                onClick={() => void publish()}
              >
                Publish {count} report{count === 1 ? "" : "s"}
              </button>
              <button type="button" className="trs-btn" ref={cancelRef} onClick={onClose}>
                Cancel
              </button>
            </div>
          </>
        ) : null}

        {phase === "publishing" ? <p className="trs-dialog-text">Publishing…</p> : null}

        {phase === "done" ? (
          <>
            <p className="trs-dialog-text" role="status">
              {message}
            </p>
            {failures.length ? (
              <ul className="trs-dialog-failures">
                {failures.map((row) => (
                  <li key={row.name}>
                    {row.name}: {row.error}
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="trs-dialog-actions">
              <button type="button" className="trs-btn" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        ) : null}

        {phase === "error" ? (
          <>
            <p className="trs-dialog-text" role="alert">
              {message}
            </p>
            <div className="trs-dialog-actions">
              <button type="button" className="trs-btn" onClick={() => void prepare()}>
                Try again
              </button>
              <button type="button" className="trs-btn" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
