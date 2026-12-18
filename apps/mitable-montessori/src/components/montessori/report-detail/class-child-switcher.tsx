"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Loader2, Users } from "lucide-react";
import { ToastBus } from "../primitives";
import { startNavigationFeedback } from "@/lib/navigation-feedback";
import type { ClassChildEntry, ClassChildrenResponse } from "@/lib/reports/class-batch";

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  changes_requested: "Changes requested",
  submitted_for_review: "In review",
  in_review: "In review",
  approved: "Approved",
  sent: "Sent",
};

export function optionLabel(child: ClassChildEntry, canCreate: boolean): string {
  if (child.reportId) return `${child.name} · ${STATUS_LABEL[child.status ?? ""] ?? "Started"}`;
  if (child.lockedByOtherTeacher) return `${child.name} · Another teacher's report`;
  if (child.status) return `${child.name} · Not submitted yet`;
  return canCreate ? `${child.name} · Not started` : `${child.name} · No report`;
}

function canOpen(child: ClassChildEntry, data: ClassChildrenResponse, current: boolean) {
  return current || !!child.reportId || (data.canCreate && !child.status);
}

type LoadState =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; data: ClassChildrenResponse };

/**
 * Class bar for Daily and End-of-term reports. Lists every child in the
 * class; picking one (or Previous / Next) saves the current report, then
 * opens that child's report for the same day or term — starting it,
 * prefilled from progress, when nothing has been written yet.
 */
export function ClassChildSwitcher({
  reportId,
  studentId,
  reportHref,
  saveBeforeLeaving,
}: {
  reportId: string;
  studentId: string;
  /** Builds the editor URL for a report id (teacher or admin routes). */
  reportHref: (reportId: string) => string;
  /** Flushes autosave; resolves false when the current edits could not be saved. */
  saveBeforeLeaving: () => Promise<boolean>;
}) {
  const router = useRouter();
  const [state, setState] = React.useState<LoadState>({ kind: "loading" });
  const [attempt, setAttempt] = React.useState(0);
  const [busyMessage, setBusyMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    setState({ kind: "loading" });
    fetch(`/api/v1/reports/${reportId}/class-children`, { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()) as ClassChildrenResponse;
      })
      .then((data) => {
        if (!cancelled) setState({ kind: "ready", data });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [reportId, attempt]);

  if (state.kind === "loading") {
    return (
      <div className="rd-class-bar" role="status">
        <Loader2 size={14} className="rd-class-bar-spin" aria-hidden />
        <span className="rd-class-bar-muted">Loading the class list…</span>
      </div>
    );
  }
  if (state.kind === "error") {
    return (
      <div className="rd-class-bar rd-class-bar--error" role="alert">
        <span>Couldn&rsquo;t load the class list, so you can&rsquo;t switch children yet.</span>
        <button
          type="button"
          className="rd-btn rd-btn-secondary"
          onClick={() => setAttempt((n) => n + 1)}
        >
          Try again
        </button>
      </div>
    );
  }

  const { data } = state;
  const children = data.children;
  const index = children.findIndex((c) => c.studentId === studentId);
  const busy = busyMessage !== null;

  const goTo = async (child: ClassChildEntry) => {
    if (child.studentId === studentId || busy) return;
    const firstName = child.name.split(" ")[0];
    setBusyMessage(child.reportId ? `Opening ${firstName}'s report…` : null);
    try {
      if (!(await saveBeforeLeaving())) {
        ToastBus.push({ message: "Your last changes didn't save, so we stayed on this report." });
        return;
      }
      let targetId = child.reportId;
      if (!targetId) {
        setBusyMessage(
          `Starting ${firstName}'s report. This can take up to a minute while we pull in their progress.`
        );
        const res = await fetch("/api/v1/reports", {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...data.createRequest,
            childId: child.studentId,
            transcripts: [],
            notes: [],
            tokenMap: [],
          }),
        });
        const json = (await res.json().catch(() => ({}))) as { reportId?: string; error?: string };
        if (!res.ok || !json.reportId) {
          ToastBus.push({ message: json.error || `Couldn't start ${firstName}'s report.` });
          return;
        }
        targetId = json.reportId;
      }
      startNavigationFeedback();
      router.push(reportHref(targetId));
    } finally {
      setBusyMessage(null);
    }
  };

  // Previous / Next skip children whose report can't be opened from here.
  const step = (dir: 1 | -1) => {
    for (let i = index + dir; i >= 0 && i < children.length; i += dir) {
      if (canOpen(children[i], data, false)) return children[i];
    }
    return null;
  };
  const prev = index >= 0 ? step(-1) : null;
  const next = index >= 0 ? step(1) : null;
  const typeLabel = data.kind === "major" ? "End-of-term reports" : "Daily reports";

  return (
    <div className="rd-class-bar" aria-busy={busy}>
      <div className="rd-class-bar-where">
        <Users size={15} strokeWidth={2} aria-hidden />
        <span>
          <strong>{data.classroomName ?? "This class"}</strong>
          <span className="rd-class-bar-muted"> · {typeLabel}</span>
        </span>
      </div>
      <div className="rd-class-bar-nav">
        <button
          type="button"
          className="rd-btn rd-btn-secondary"
          disabled={!prev || busy}
          onClick={() => prev && void goTo(prev)}
          aria-label={prev ? `Previous child: ${prev.name}` : "Previous child"}
        >
          <ChevronLeft size={15} strokeWidth={2} aria-hidden />
          Previous
        </button>
        <select
          aria-label="Switch child"
          value={studentId}
          disabled={busy}
          onChange={(e) => {
            const child = children.find((c) => c.studentId === e.target.value);
            if (child) void goTo(child);
          }}
        >
          {children.map((child) => {
            const current = child.studentId === studentId;
            return (
              <option
                key={child.studentId}
                value={child.studentId}
                disabled={!canOpen(child, data, current)}
              >
                {optionLabel(child, data.canCreate)}
              </option>
            );
          })}
        </select>
        <button
          type="button"
          className="rd-btn rd-btn-secondary"
          disabled={!next || busy}
          onClick={() => next && void goTo(next)}
          aria-label={next ? `Next child: ${next.name}` : "Next child"}
        >
          Next
          <ChevronRight size={15} strokeWidth={2} aria-hidden />
        </button>
        <span className="rd-class-bar-muted rd-class-bar-count">
          {index >= 0 ? `Child ${index + 1} of ${children.length}` : `${children.length} children`}
        </span>
      </div>
      {busyMessage ? (
        <p className="rd-class-bar-busy" role="status">
          <Loader2 size={14} className="rd-class-bar-spin" aria-hidden />
          {busyMessage}
        </p>
      ) : null}
      {children.length === 1 ? (
        <p className="rd-class-bar-muted rd-class-bar-note">
          This class has only one child enrolled, so there&rsquo;s nobody else to switch to.
        </p>
      ) : null}
    </div>
  );
}
