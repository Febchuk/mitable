"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Sparkles, Trash2 } from "lucide-react";
import { downloadReportPdfFromUrl } from "@/lib/pdf/download-client";
import { initialsFor } from "@/components/montessori/data";
import type { ReportListRow } from "@/lib/queries/reports";
import { FilterSelect, PageHeader, cardStyle } from "@/components/montessori/page-header";
import { NewReportTrigger } from "@/components/montessori/new-report";
import { Avatar, HandCheck, ToastBus } from "@/components/montessori/primitives";
import { useUiLocale } from "@/lib/hooks/use-ui-locale";
import { ReportFoldersView } from "./report-folders-view";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const STATUS_TONE: Record<
  ReportListRow["status"],
  { bg: string; fg: string; label: string; sparkle?: boolean; sent?: boolean }
> = {
  draft: {
    bg: "var(--color-butter-soft)",
    fg: "var(--color-butter-deep)",
    label: "Drafted by Mitable",
    sparkle: true,
  },
  submitted_for_review: {
    bg: "var(--color-clay-soft)",
    fg: "var(--color-terracotta-deep)",
    label: "Awaiting admin review",
  },
  in_review: {
    bg: "var(--color-clay-soft)",
    fg: "var(--color-terracotta-deep)",
    label: "In review",
  },
  changes_requested: {
    bg: "var(--color-butter-soft)",
    fg: "var(--color-butter-deep)",
    label: "Changes requested",
  },
  approved: {
    bg: "var(--color-sage-soft)",
    fg: "var(--color-sage-deep)",
    label: "Approved",
  },
  sent: {
    bg: "var(--color-sage-soft)",
    fg: "var(--color-sage-deep)",
    label: "Approved · sent",
    sent: true,
  },
};

function kindLabel(t: ReportListRow["reportType"]): string {
  if (t === "project") return "Project letter";
  if (t === "sen") return "SEN";
  if (t === "daily") return "Daily";
  if (t === "major") return "End-of-term";
  return "Incident";
}

function formatWhen(row: ReportListRow, locale: string): string {
  const date = row.reportDate || row.createdAt.slice(0, 10);
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(locale, { month: "short", day: "numeric" });
}

function tonesByIndex(i: number): "clay" | "sage" | "butter" | "blue" | "terracotta" {
  return (["clay", "sage", "butter", "blue", "terracotta"] as const)[i % 5];
}

function teacherReportsSubtitle(classroomName: string | null | undefined): string {
  if (classroomName) {
    return `Draft and send ${classroomName} progress reports to families.`;
  }
  return "Draft and send progress reports to families.";
}

export function ReportsListView({
  reports,
  variant = "teacher",
  classroomName,
  classrooms = [],
}: {
  reports: ReportListRow[];
  variant?: "teacher" | "admin";
  classroomName?: string | null;
  classrooms?: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const locale = useUiLocale();
  const isAdmin = variant === "admin";
  const [classroomFilter, setClassroomFilter] = React.useState("all");
  const [filter, setFilter] = React.useState("all");
  const [view, setView] = React.useState<"folders" | "list">(
    // Teachers write a class at a time; admins mostly scan what came in for review.
    isAdmin ? "list" : "folders"
  );
  const [pendingDelete, setPendingDelete] = React.useState<ReportListRow | null>(null);
  const [deleteBusy, setDeleteBusy] = React.useState(false);
  const [downloadingId, setDownloadingId] = React.useState<string | null>(null);

  const handleRowDownloadPdf = React.useCallback(
    async (r: ReportListRow) => {
      if (downloadingId) return;
      setDownloadingId(r.id);
      try {
        const fallback = `${r.studentName.replace(/[^a-zA-Z0-9]+/g, "-")}-${r.reportType}-report.pdf`;
        await downloadReportPdfFromUrl(`/api/v1/reports/${encodeURIComponent(r.id)}/pdf`, fallback);
      } catch (err) {
        ToastBus.push({
          message: err instanceof Error ? err.message : "Couldn't download the PDF report.",
        });
      } finally {
        setDownloadingId(null);
      }
    },
    [downloadingId]
  );

  const confirmListDelete = React.useCallback(async () => {
    if (!pendingDelete) return;
    setDeleteBusy(true);
    try {
      const res = await fetch(`/api/v1/reports/${pendingDelete.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        ToastBus.push({ message: data.error || "Couldn't delete this report." });
        return;
      }
      setPendingDelete(null);
      router.refresh();
    } finally {
      setDeleteBusy(false);
    }
  }, [pendingDelete, router]);
  const detailHref = (id: string) => (isAdmin ? `/admin/reports/${id}` : `/app/reports/${id}`);

  const selectFilters = isAdmin
    ? [
        { value: "all", label: "All reports" },
        { value: "awaiting", label: "Awaiting review" },
        { value: "approved", label: "Approved" },
        { value: "sent", label: "Sent" },
        { value: "daily", label: "Daily" },
        { value: "major", label: "End-of-term" },
        { value: "incident", label: "Incident" },
        { value: "sen", label: "SEN" },
        { value: "project", label: "Project letters" },
      ]
    : [
        { value: "all", label: "All reports" },
        { value: "drafts", label: "Drafts" },
        { value: "awaiting", label: "Awaiting review" },
        { value: "sent", label: "Sent" },
        { value: "daily", label: "Daily" },
        { value: "major", label: "End-of-term" },
        { value: "incident", label: "Incident" },
        { value: "sen", label: "SEN" },
        { value: "project", label: "Project letters" },
      ];

  const filtered = reports.filter((r) => {
    if (classroomFilter !== "all" && r.classroomId !== classroomFilter) return false;
    if (filter === "all") return true;
    if (filter === "drafts") return r.status === "draft";
    if (filter === "awaiting")
      return r.status === "submitted_for_review" || r.status === "in_review";
    if (filter === "approved") return r.status === "approved";
    if (filter === "sent")
      return isAdmin ? r.status === "sent" : r.status === "sent" || r.status === "approved";
    if (filter === "project") return r.reportType === "project";
    if (filter === "sen") return r.reportType === "sen";
    if (filter === "daily") return r.reportType === "daily";
    if (filter === "major") return r.reportType === "major";
    if (filter === "incident") return r.reportType === "incident";
    return true;
  });

  return (
    <div>
      <PageHeader
        title="Reports"
        subtitle={
          isAdmin
            ? "Review and manage reports across the school."
            : teacherReportsSubtitle(classroomName)
        }
        actions={isAdmin ? undefined : <NewReportTrigger />}
      />

      <div
        style={{
          padding: "16px 24px 0",
          display: "flex",
          gap: 12,
          flexWrap: "wrap",
          alignItems: "flex-end",
        }}
      >
        <FilterSelect
          label="Class"
          style={{ flex: "1 1 140px" }}
          value={classroomFilter}
          onChange={setClassroomFilter}
          options={[
            { value: "all", label: "All classes" },
            ...classrooms.map((room) => ({ value: room.id, label: room.name })),
          ]}
        />
        <FilterSelect
          label="Show"
          value={filter}
          onChange={setFilter}
          options={selectFilters}
          style={{ flex: "1 1 140px" }}
        />
        <div
          role="group"
          aria-label="View"
          style={{
            display: "inline-flex",
            border: "1px solid var(--color-border)",
            borderRadius: 10,
            overflow: "hidden",
            marginLeft: "auto",
          }}
        >
          {(["folders", "list"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              style={{
                border: 0,
                padding: "9px 14px",
                font: "inherit",
                fontSize: 13,
                fontWeight: 500,
                cursor: "pointer",
                background: view === v ? "var(--color-ink)" : "var(--color-surface)",
                color: view === v ? "var(--color-canvas)" : "var(--color-ink)",
              }}
            >
              {v === "folders" ? "Folders" : "List"}
            </button>
          ))}
        </div>
      </div>

      {/* Empty state */}
      {filtered.length === 0 && (
        <div style={{ padding: "48px 24px", textAlign: "center", color: "var(--color-ink-muted)" }}>
          <p style={{ fontSize: 14, margin: 0 }}>
            {reports.length === 0
              ? isAdmin
                ? "No reports in review or sent yet."
                : "No reports yet. Tap + to start drafting."
              : "No reports match this filter."}
          </p>
        </div>
      )}

      {view === "folders" && filtered.length > 0 ? (
        <ReportFoldersView rows={filtered} detailHref={detailHref} locale={locale} />
      ) : null}

      {view === "list" ? (
        <>
          {/* Desktop table */}
          <div className="hidden lg:block" style={{ padding: "16px 24px 60px" }}>
            {filtered.length > 0 && (
              <div style={cardStyle}>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1.4fr 1fr 0.7fr 0.8fr 0.7fr 1.2fr 68px",
                    padding: "12px 20px",
                    borderBottom: "1px solid var(--color-border)",
                  }}
                >
                  {["Child", "Class", "Type", "Date", "Time", "Status", ""].map((h, i) => (
                    <div key={i} className="label-cap" style={{ color: "var(--color-ink-muted)" }}>
                      {h}
                    </div>
                  ))}
                </div>
                {filtered.map((r, idx) => {
                  const tone = STATUS_TONE[r.status];
                  return (
                    <div
                      key={r.id}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1.4fr 1fr 0.7fr 0.8fr 0.7fr 1.2fr 68px",
                        alignItems: "center",
                        padding: "12px 20px",
                        borderTop: "1px solid var(--color-border)",
                      }}
                    >
                      <Link
                        href={detailHref(r.id)}
                        style={{
                          display: "contents",
                          textDecoration: "none",
                          color: "inherit",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                          <Avatar
                            initials={initialsFor(r.studentName)}
                            tone={tonesByIndex(idx)}
                            size={32}
                          />
                          <div>
                            <div
                              style={{ fontWeight: 600, fontSize: 14, color: "var(--color-ink)" }}
                            >
                              {r.studentName}
                            </div>
                            <div style={{ fontSize: 11, color: "var(--color-ink-muted)" }}>
                              {r.title || "Untitled"}
                            </div>
                          </div>
                        </div>
                        <div style={{ fontSize: 13 }}>{r.classroomName ?? "—"}</div>
                        <div style={{ fontSize: 13, color: "var(--color-ink-secondary)" }}>
                          {kindLabel(r.reportType)}
                        </div>
                        <div style={{ fontSize: 13, color: "var(--color-ink-secondary)" }}>
                          {formatWhen(r, locale)}
                        </div>
                        <div style={{ fontSize: 13 }} title="Time created">
                          {new Date(r.createdAt).toLocaleTimeString(locale, {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                        <div>
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                              fontSize: 11,
                              fontWeight: 500,
                              padding: "3px 9px",
                              background: tone.bg,
                              color: tone.fg,
                              borderRadius: 999,
                            }}
                          >
                            {tone.sparkle && <Sparkles size={11} strokeWidth={1.5} />}
                            {tone.sent && <HandCheck color={tone.fg} size={11} />}
                            {tone.label}
                          </span>
                        </div>
                      </Link>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "flex-end",
                          gap: 2,
                        }}
                      >
                        <button
                          type="button"
                          aria-label={`Download PDF for ${r.studentName}`}
                          title="Download PDF"
                          disabled={downloadingId === r.id}
                          onClick={(e) => {
                            e.preventDefault();
                            void handleRowDownloadPdf(r);
                          }}
                          style={{
                            border: "none",
                            background: "transparent",
                            cursor: "pointer",
                            padding: 6,
                            borderRadius: 8,
                            color: "var(--color-ink-muted)",
                            opacity: downloadingId === r.id ? 0.5 : 1,
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Download size={16} strokeWidth={2} />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete report for ${r.studentName}`}
                          onClick={(e) => {
                            e.preventDefault();
                            setPendingDelete(r);
                          }}
                          style={{
                            border: "none",
                            background: "transparent",
                            cursor: "pointer",
                            padding: 6,
                            borderRadius: 8,
                            color: "var(--color-ink-muted)",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Trash2 size={16} strokeWidth={2} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Mobile cards */}
          <div className="lg:hidden" style={{ padding: "16px 16px 60px" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {filtered.map((r, idx) => {
                const tone = STATUS_TONE[r.status];
                return (
                  <div
                    key={r.id}
                    className="tap"
                    style={{
                      background: "var(--color-surface)",
                      border: "1px solid var(--color-border)",
                      borderRadius: 14,
                      padding: 14,
                      display: "flex",
                      gap: 8,
                      alignItems: "flex-start",
                    }}
                  >
                    <Link
                      href={detailHref(r.id)}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        display: "flex",
                        gap: 12,
                        alignItems: "flex-start",
                        textDecoration: "none",
                        color: "inherit",
                      }}
                    >
                      <Avatar
                        initials={initialsFor(r.studentName)}
                        tone={tonesByIndex(idx)}
                        size={36}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: 600, color: "var(--color-ink)" }}>
                          {r.studentName}
                        </div>
                        <div
                          style={{ fontSize: 12, color: "var(--color-ink-muted)", marginTop: 1 }}
                        >
                          {r.classroomName ?? "Classroom"} · {kindLabel(r.reportType)} report ·{" "}
                          {formatWhen(r, locale)} ·{" "}
                          {new Date(r.createdAt).toLocaleTimeString(locale, {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                        <div
                          style={{
                            marginTop: 8,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            fontSize: 11,
                            fontWeight: 500,
                            padding: "3px 9px",
                            background: tone.bg,
                            color: tone.fg,
                            borderRadius: 999,
                          }}
                        >
                          {tone.sparkle && <Sparkles size={11} strokeWidth={1.5} />}
                          {tone.sent && <HandCheck color={tone.fg} size={11} />}
                          {tone.label}
                        </div>
                      </div>
                    </Link>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 2,
                        marginTop: -2,
                        flexShrink: 0,
                      }}
                    >
                      <button
                        type="button"
                        aria-label={`Download PDF for ${r.studentName}`}
                        disabled={downloadingId === r.id}
                        onClick={(e) => {
                          e.preventDefault();
                          void handleRowDownloadPdf(r);
                        }}
                        style={{
                          border: "none",
                          background: "transparent",
                          cursor: "pointer",
                          padding: 6,
                          borderRadius: 8,
                          color: "var(--color-ink-muted)",
                          opacity: downloadingId === r.id ? 0.5 : 1,
                        }}
                      >
                        <Download size={18} strokeWidth={2} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete report for ${r.studentName}`}
                        onClick={(e) => {
                          e.preventDefault();
                          setPendingDelete(r);
                        }}
                        style={{
                          border: "none",
                          background: "transparent",
                          cursor: "pointer",
                          padding: 6,
                          borderRadius: 8,
                          color: "var(--color-ink-muted)",
                        }}
                      >
                        <Trash2 size={18} strokeWidth={2} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : null}

      <Dialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <DialogContent className="border-ink/10 bg-canvas">
          <DialogHeader>
            <DialogTitle>Delete this report?</DialogTitle>
            <DialogDescription>
              {pendingDelete ? (
                <>
                  This removes the report for{" "}
                  <span className="font-medium text-ink">{pendingDelete.studentName}</span> from the
                  database. This cannot be undone.
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="rounded-lg border border-ink/15 bg-canvas px-3 py-1.5 text-sm font-medium text-ink hover:bg-canvas-muted"
              disabled={deleteBusy}
              onClick={() => setPendingDelete(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="rounded-lg border px-3 py-1.5 text-sm font-medium"
              style={{
                borderColor: "rgba(232, 116, 116, 0.45)",
                color: "var(--status-error, #e87474)",
              }}
              disabled={deleteBusy}
              onClick={() => void confirmListDelete()}
            >
              {deleteBusy ? "Deleting…" : "Delete report"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
