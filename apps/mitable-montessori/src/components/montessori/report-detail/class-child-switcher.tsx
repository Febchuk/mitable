"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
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

/**
 * Child dropdown for Daily and End-of-term reports. Every child in the class
 * is listed; picking one saves the current report, then opens that child's
 * report for the same day or term — starting it (prefilled from progress) when
 * nothing has been written yet.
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
  const [data, setData] = React.useState<ClassChildrenResponse | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/reports/${reportId}/class-children`, { credentials: "include" })
      .then((res) => (res.ok ? (res.json() as Promise<ClassChildrenResponse>) : null))
      .then((json) => {
        if (!cancelled) setData(json);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [reportId]);

  if (!data || data.children.length < 2) return null;

  const onChange = async (nextStudentId: string) => {
    if (nextStudentId === studentId || busy) return;
    const child = data.children.find((c) => c.studentId === nextStudentId);
    if (!child) return;
    setBusy(true);
    try {
      if (!(await saveBeforeLeaving())) {
        ToastBus.push({ message: "Your last changes didn't save, so we stayed on this report." });
        return;
      }
      let targetId = child.reportId;
      if (!targetId) {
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
          ToastBus.push({
            message: json.error || `Couldn't start ${child.name.split(" ")[0]}'s report.`,
          });
          return;
        }
        targetId = json.reportId;
      }
      startNavigationFeedback();
      router.push(reportHref(targetId));
    } finally {
      setBusy(false);
    }
  };

  const index = data.children.findIndex((c) => c.studentId === studentId);
  return (
    <label className="rd-class-switcher">
      <span className="rd-class-switcher-label">
        Child{index >= 0 ? ` ${index + 1} of ${data.children.length}` : ""}
      </span>
      <select
        aria-label="Switch child"
        value={studentId}
        disabled={busy}
        onChange={(e) => void onChange(e.target.value)}
      >
        {data.children.map((child) => {
          const current = child.studentId === studentId;
          const openable = current || !!child.reportId || (data.canCreate && !child.status);
          return (
            <option key={child.studentId} value={child.studentId} disabled={!openable}>
              {optionLabel(child, data.canCreate)}
            </option>
          );
        })}
      </select>
      {busy ? (
        <span className="rd-class-switcher-busy" role="status">
          Opening…
        </span>
      ) : null}
    </label>
  );
}
