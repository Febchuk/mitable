"use client";

import * as React from "react";
import { DeskError, type DeskReportPatch, type TermReviewService } from "./desk-service";

export type DeskSaveState = "saved" | "pending" | "saving" | "error" | "conflict";

const DEBOUNCE_MS = 400;

/**
 * Debounced autosave for one report on the review desk.
 *
 * Saves run one at a time, each carrying the revision the last save returned, so
 * the server's stale-write guard never trips on our own back-to-back saves. A
 * pending write is flushed when the page hides or the pane unmounts. `flush`
 * resolves true only once every edit is on the server; the desk awaits it before
 * a download or a publication.
 */
export function useReportAutosave({
  reportId,
  updatedAt,
  save,
  onSaved,
  enabled = true,
}: {
  reportId: string;
  updatedAt?: string;
  save: TermReviewService["saveReport"];
  onSaved: () => void;
  enabled?: boolean;
}) {
  const [state, setState] = React.useState<DeskSaveState>("saved");
  const [error, setError] = React.useState("");
  const pending = React.useRef<DeskReportPatch | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = React.useRef<Promise<boolean>>(Promise.resolve(true));
  const revision = React.useRef<string | undefined>(updatedAt);
  const failed = React.useRef<DeskSaveState | null>(null);

  const settle = React.useCallback((next: DeskSaveState) => setState(next), []);

  const drain = React.useCallback((): Promise<boolean> => {
    const run = chain.current.then(async () => {
      const patch = pending.current;
      if (!patch) return failed.current === null;
      if (failed.current === "conflict") return false;
      pending.current = null;
      settle("saving");
      try {
        const result = await save(reportId, { ...patch, baseUpdatedAt: revision.current });
        if (result.updatedAt) revision.current = result.updatedAt;
        failed.current = null;
        setError("");
        settle(pending.current ? "pending" : "saved");
        onSaved();
        return true;
      } catch (e) {
        if (!pending.current) pending.current = patch;
        const conflict = e instanceof DeskError && e.conflict;
        failed.current = conflict ? "conflict" : "error";
        setError(e instanceof Error ? e.message : "Could not save");
        settle(failed.current);
        return false;
      }
    });
    chain.current = run.catch(() => false);
    return run;
  }, [onSaved, reportId, save, settle]);

  const change = React.useCallback(
    (patch: DeskReportPatch) => {
      if (!enabled) return;
      pending.current = patch;
      if (failed.current !== "conflict") settle("pending");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        void drain();
      }, DEBOUNCE_MS);
    },
    [drain, enabled, settle]
  );

  const flush = React.useCallback(async (): Promise<boolean> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    return drain();
  }, [drain]);

  const retry = React.useCallback(() => {
    if (failed.current === "error") failed.current = null;
    return flush();
  }, [flush]);

  React.useEffect(() => {
    if (!enabled) return;
    const flushQuietly = () => {
      const patch = pending.current;
      if (!patch || failed.current === "conflict") return;
      pending.current = null;
      if (timer.current) clearTimeout(timer.current);
      void save(reportId, { ...patch, baseUpdatedAt: revision.current }, { keepalive: true }).catch(
        () => {}
      );
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    window.addEventListener("pagehide", flushQuietly);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flushQuietly);
      document.removeEventListener("visibilitychange", onHide);
      flushQuietly();
    };
  }, [enabled, flush, reportId, save]);

  return { state, error, change, flush, retry };
}
