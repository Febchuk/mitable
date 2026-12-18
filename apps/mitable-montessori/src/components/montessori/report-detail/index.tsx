"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { ReportDetail as ReportDetailRow } from "@/lib/queries/reports";
import { ToastBus } from "../primitives";
import { ReportPane } from "./report-pane";
import { ReportTopBar } from "./top-bar";
import { ViewModeToggle, type ViewMode } from "./view-mode-toggle";
import { PdfPreviewPane } from "./pdf-preview-pane";
import { localDetailToPdfData } from "@/lib/pdf/local-detail-to-pdf-data";
import { downloadReportPdfFromUrl } from "@/lib/pdf/download-client";
import { formatReportDate } from "@/lib/pdf/report-template";
import "./report-detail.css";
import {
  clearStoredDraftCapture,
  readStoredDraftCapture,
} from "@/lib/capture/draft-capture-storage";
import { useUiLocale } from "@/lib/hooks/use-ui-locale";
import { startNavigationFeedback } from "@/lib/navigation-feedback";
import { ClassChildSwitcher } from "./class-child-switcher";
import type { SectionMeta } from "@/lib/report-templates/sections";
import {
  fieldPayloadToReadableText,
  paragraphCountsTowardDraftReadiness,
} from "@/lib/reports/template-field-payload";
import { firstOpenParagraphIndex } from "@/lib/reports/section-paragraph-slots";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SendToParentsDialog } from "@/app/app/reports/report-modals";
import { usePublishActiveReport } from "../active-report-context";
import { ChatPane, type ChatPaneHandle, type ChatPaneSection } from "./chat-pane";
import { ReportChatLauncher } from "./report-chat-drawer";
import type { ReportMediaItem } from "@/lib/media/report-media";

const DIRTY_LABEL = "Unsaved changes";
const NOT_SAVED_LABEL = "Not saved — retry from Save draft";
const SAVING_LABEL = "Saving…";

type LocalSection = {
  id: string;
  heading: string;
  paragraphs: { id: string; html: string }[];
  /** Phase 4: chat-driven ghost suggestion attached to this section.
   *  `messageId` ties this slot back to the originating chat row so
   *  Accept/Reject can record `applied`/`dismissed` server-side. */
  ghostEdit?: { id: string; html: string; sourceLabel: string; messageId?: string };
};

type LocalDetail = {
  title: string;
  observer: string;
  classroom: string;
  dayLabel: string;
  savedMeta: string;
  sources: { voiceNotes: number; photos: number; worksheets: number };
  visibleTo: string[];
  sections: LocalSection[];
  templateLogoUrl?: string | null;
  templateSectionMeta: SectionMeta;
  media?: ReportMediaItem[];
};

/** Calendar line for the report — uses `locale` via `useUiLocale` for hydration-safe Intl. */
function fmtDay(d: string | null | undefined, locale: string): string {
  if (!d) return "";
  const trimmed = d.trim();
  const dt = new Date(/^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T12:00:00` : trimmed);
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString(locale, { weekday: "long", month: "short", day: "numeric" });
}

/** Relative saved-at label using the user's UI locale. */
/**
 * "Saved 23 min ago" — the largest elapsed unit, floored, always derived from
 * the last write the server acknowledged, never from when the page opened.
 */
function savedAgoLabel(updatedAt: string | undefined): string | null {
  if (!updatedAt) return null;
  const savedAt = new Date(updatedAt);
  if (Number.isNaN(savedAt.getTime())) return null;
  const now = new Date();
  const diffMs = Math.max(0, now.getTime() - savedAt.getTime());
  if (diffMs < 60_000) return "Saved less than a minute ago";

  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `Saved ${unit(mins, "min")} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Saved ${unit(hours, "hour")} ago`;

  const months = wholeMonths(savedAt, now);
  if (months >= 12) return `Saved ${unit(Math.floor(months / 12), "year")} ago`;
  if (months >= 1) return `Saved ${unit(months, "month")} ago`;
  return `Saved ${unit(Math.floor(diffMs / 86_400_000), "day")} ago`;
}

/** "1 hour" / "3 hours"; minutes stay abbreviated. */
function unit(count: number, name: "min" | "hour" | "day" | "month" | "year") {
  if (name === "min") return `${count} min`;
  return `${count} ${name}${count === 1 ? "" : "s"}`;
}

/** Completed calendar months, so "1 month" never means 28 days. */
function wholeMonths(from: Date, to: Date) {
  let months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
  if (to.getDate() < from.getDate()) months -= 1;
  return Math.max(0, months);
}

function relSavedAt(updatedAt: string, locale: string): string {
  const dt = new Date(updatedAt);
  if (Number.isNaN(dt.getTime())) {
    return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(0, "second");
  }
  const diffMs = Date.now() - dt.getTime();
  const mins = Math.floor(diffMs / 60000);
  const hours = Math.floor(diffMs / 3600000);
  const days = Math.floor(diffMs / 86400000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (mins < 1) return rtf.format(0, "second");
  if (mins < 60) return rtf.format(-mins, "minute");
  if (hours < 24) return rtf.format(-hours, "hour");
  if (days < 7) return rtf.format(-days, "day");
  return dt.toLocaleDateString(locale, { month: "short", day: "numeric" });
}

function bodyToSections(body: string): LocalSection[] {
  if (!body.trim()) return [];
  return [
    {
      id: "s-body",
      heading: "Draft",
      paragraphs: body
        .split(/\n{2,}/)
        .filter((p) => p.trim().length > 0)
        .map((p, i) => ({ id: `p-body-${i}`, html: p })),
    },
  ];
}

/**
 * Rebuild a drafted report while preserving work the teacher did while the
 * drafting agent was running. `start` is the editor state captured when
 * drafting began, so a section (or the title) that differs from it was edited
 * during the request and wins over the agent's older copy.
 *
 * Sections match by heading, not id: the agent rebuilds section ids, and a
 * teacher's rating payload must land on the drafted section with that heading.
 */
function mergeDraftWithLocalEdits(
  drafted: LocalDetail,
  local: LocalDetail,
  start: LocalDetail | null
): LocalDetail {
  if (!start) return drafted;
  const headingOf = (section: LocalSection) => section.heading.trim().toLowerCase();
  const editedHeadings = new Set(
    local.sections
      .filter((section) => {
        const before = start.sections.find((s) => headingOf(s) === headingOf(section));
        return !before || JSON.stringify(before) !== JSON.stringify(section);
      })
      .map(headingOf)
  );
  const titleEdited = local.title !== start.title;
  if (editedHeadings.size === 0 && !titleEdited) return drafted;
  const sections = drafted.sections.map((section) => {
    if (!editedHeadings.has(headingOf(section))) return section;
    const localSection = local.sections.find((s) => headingOf(s) === headingOf(section));
    return localSection ? { ...section, paragraphs: localSection.paragraphs } : section;
  });
  return {
    ...drafted,
    title: titleEdited ? local.title : drafted.title,
    sections,
  };
}

/** Strip ephemeral ghost slots before PATCH — ghosts live in chat + local UI until Accept. */
function sectionsForPersist(sections: LocalSection[]): Omit<LocalSection, "ghostEdit">[] {
  return sections.map(({ ghostEdit: _ghost, ...s }) => s);
}

/** Map agent target ids to report section ids (handles rare heading-only mismatches). */
function resolveSectionId(sections: LocalSection[], rawId: string): string | null {
  if (!rawId.trim()) return null;
  if (sections.some((s) => s.id === rawId)) return rawId;
  const norm = rawId.trim().toLowerCase();
  const byHeading = sections.find(
    (s) =>
      s.heading.toLowerCase() === norm ||
      s.heading
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") === norm
  );
  if (byHeading) return byHeading.id;
  const bySlug = sections.find(
    (s) => s.id.toLowerCase().endsWith(`-${norm}`) || s.id.toLowerCase() === norm
  );
  return bySlug?.id ?? null;
}

function sectionsToBody(sections: LocalSection[]): string {
  return sections
    .map((s) => {
      const heading = s.heading ? `# ${s.heading}\n\n` : "";
      const body = s.paragraphs
        .map((p) => fieldPayloadToReadableText(p.html))
        .filter((p) => p.length > 0)
        .join("\n\n");
      return heading + body;
    })
    .filter((block) => block.trim().length > 0)
    .join("\n\n");
}

function buildLocalDetail(report: ReportDetailRow, locale: string): LocalDetail {
  const templateSections = report.sections as LocalSection[] | null | undefined;
  const hasBody = !!report.body?.trim();

  // Sections JSON is the source of truth — the agent now fills per-section
  // content directly. Body is only the fallback for legacy rows that pre-date
  // section-aware drafting.
  const sections: LocalSection[] = templateSections?.length
    ? (templateSections as LocalSection[])
    : hasBody
      ? bodyToSections(report.body!)
      : [];
  return {
    title: report.title || `${report.studentName} — ${fmtDay(report.reportDate, locale)}`,
    observer: report.authorName?.trim() || "Teacher",
    classroom: report.classroomName?.trim() || "Classroom",
    dayLabel: fmtDay(report.reportDate, locale),
    savedMeta: relSavedAt(report.updatedAt, locale),
    sources: { voiceNotes: 0, photos: 0, worksheets: 0 },
    visibleTo: [`${report.studentName.split(" ")[0]}'s parents`, "Lead teacher"],
    sections,
    templateLogoUrl: report.templateLogoUrl ?? null,
    templateSectionMeta: report.templateSectionMeta ?? {},
    media: report.media ?? [],
  };
}

export function ReportDetail({
  report,
  backToReportsHref = "/app/reports",
  isAdmin: isAdminProp = false,
  canEditDirectorComment: canEditDirectorCommentProp,
  hideBackLink = false,
  hideTopBarActions = false,
  hideTopBar = false,
  viewMode: viewModeProp,
  onViewModeChange,
  variant,
  schoolName,
  onReportChanged,
  /**
   * `dock`       — floating "Ask Mitable" ChatDock on desktop; on mobile a
   *                bottom pill launches the `fullscreen` chat route.
   * `fullscreen` — chat owns the screen with a back link (the mobile `/chat` route).
   */
  chatMode = "dock",
  showClassSwitcher = false,
}: {
  report: ReportDetailRow;
  /** Where "All reports" and post-delete navigation go (`/admin/reports` for admin). */
  backToReportsHref?: string;
  isAdmin?: boolean;
  /**
   * Whether the viewer may author the director's comment. Defaults to the
   * admin layout; pass it explicitly when the role and the layout differ —
   * teachers author it themselves on end-of-term reports.
   */
  canEditDirectorComment?: boolean;
  /** When true (embedded in the rail view), suppresses the back-link and post-delete nav. */
  hideBackLink?: boolean;
  /** When true, suppresses the top-bar inline action buttons. The rail-view owns these via its action rail + modals — without this we get two Submit / Delete buttons stacked next to each other. */
  hideTopBarActions?: boolean;
  /** When true, removes the entire ReportTopBar (back link, avatar, title, status pill, meta row, view-mode toggle). The rail-view passes this so the list rail's selected row already communicates which report is open. PDF preview swaps in-place via the action-rail toggle in this mode. */
  hideTopBar?: boolean;
  /** Controlled view mode. When provided, the parent owns the editor/preview
   *  state (the rail-view does this so its action-rail toggle button drives
   *  what's rendered here). When omitted, ReportDetail manages it itself
   *  via the in-bar segmented toggle. */
  viewMode?: ViewMode;
  /** Paired with `viewMode` for controlled mode. */
  onViewModeChange?: (next: ViewMode) => void;
  /** String alias for isAdmin — "admin" ⇒ isAdmin. Existing callers can keep using isAdmin directly. */
  variant?: "teacher" | "admin";
  schoolName?: string | null;
  /** Called after server-side mutations so the parent can refresh without a full page reload. */
  onReportChanged?: () => void;
  chatMode?: "dock" | "fullscreen";
  /** Full-page editor only: dropdown of the class for Daily / End-of-term reports. */
  showClassSwitcher?: boolean;
}) {
  const isAdmin = isAdminProp || variant === "admin";
  const router = useRouter();
  const locale = useUiLocale();
  const chatPaneRef = React.useRef<ChatPaneHandle | null>(null);
  const [detail, setDetail] = React.useState<LocalDetail>(() => buildLocalDetail(report, locale));
  const [isDirty, setIsDirty] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  /** Set when a write is rejected or unreachable, cleared by the next success. */
  const [saveFailed, setSaveFailed] = React.useState(false);
  /** Server timestamp of the last acknowledged write — never a render time. */
  const [lastSavedAt, setLastSavedAt] = React.useState<string | undefined>(report.updatedAt);
  const [, setClockTick] = React.useState(0);
  const [isDrafting, setIsDrafting] = React.useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false);
  const [deleteBusy, setDeleteBusy] = React.useState(false);
  const [leaveDialogOpen, setLeaveDialogOpen] = React.useState(false);
  /** href captured when the user attempted to navigate while dirty; consumed by the leave dialog. */
  const pendingNavRef = React.useRef<string | null>(null);
  const [leaveBusy, setLeaveBusy] = React.useState(false);
  const draftKickedRef = React.useRef(false);
  /** Editor state when the current /draft request started, used to tell apart
   *  teacher edits made while the agent was running from the agent's output. */
  const draftStartRef = React.useRef<LocalDetail | null>(null);
  /** This report instance's root, so focus helpers stay inside it. */
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  /** Revision this editor last saw; a write against a newer one is a conflict. */
  const baseUpdatedAtRef = React.useRef<string | undefined>(report.updatedAt);
  /** Set while a /draft request is in flight so the overlay can abort it. */
  const draftAbortRef = React.useRef<AbortController | null>(null);
  const saveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Latest LocalDetail queued for save. Lets `flushPendingSave` find it. */
  const pendingSaveRef = React.useRef<LocalDetail | null>(null);
  /** When a save is in flight, this resolves once it completes — so flush() can await it. */
  const inFlightSaveRef = React.useRef<Promise<void> | null>(null);
  // Latest detail snapshot for chat-driven mutations and async callbacks.
  const detailRef = React.useRef(detail);
  detailRef.current = detail;
  /** Assigned once `queueSave` exists, so the autofill callback can use it. */
  const queueSaveRef = React.useRef<((next: LocalDetail) => void) | null>(null);

  const empty =
    !report.body?.trim() &&
    (!report.sections?.length ||
      !report.sections.some((s) => {
        const fieldMeta = report.templateSectionMeta?.[s.heading];
        return s.paragraphs.some((p, idx) =>
          paragraphCountsTowardDraftReadiness(p.html, idx === 0 ? fieldMeta : undefined)
        );
      }));

  const runAutofill = React.useCallback(async () => {
    if (isDrafting || report.status !== "draft") return;

    setIsDrafting(true);
    const ac = new AbortController();
    draftAbortRef.current = ac;
    draftStartRef.current = detailRef.current;
    const stash = readStoredDraftCapture(report.id);

    try {
      const res = await fetch(`/api/v1/reports/${report.id}/draft`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          transcripts: stash?.transcripts ?? [],
          notes: stash?.notes ?? [],
          tokenMap: stash?.tokenMap ?? [],
          captureOnly: stash?.captureOnly === true,
        }),
        signal: ac.signal,
      });
      if (ac.signal.aborted) return;
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        ToastBus.push({
          message: j.error || "Couldn't draft the report. You can edit it manually.",
        });
        return;
      }
      const json = (await res.json().catch(() => ({}))) as {
        report?: ReportDetailRow;
      };
      clearStoredDraftCapture(report.id);
      if (json.report) {
        // The agent wrote the report from the snapshot it read when the request
        // started. Sections the teacher changed while it was running are newer
        // than that response, so keep them instead of showing (and later
        // persisting) the agent's older copy.
        const drafted = buildLocalDetail(json.report, locale);
        const merged = mergeDraftWithLocalEdits(drafted, detailRef.current, draftStartRef.current);
        const keptLocalEdits = merged !== drafted;
        setDetail(merged);
        setIsDirty(keptLocalEdits);
        if (keptLocalEdits) queueSaveRef.current?.(merged);
      }
      router.refresh();
    } catch (err: unknown) {
      const name =
        err instanceof DOMException
          ? err.name
          : err && typeof err === "object" && "name" in err
            ? String((err as { name: unknown }).name)
            : "";
      if (name === "AbortError") return;
      console.warn("[report-detail] draft fetch failed:", err);
    } finally {
      if (draftAbortRef.current === ac) draftAbortRef.current = null;
      setIsDrafting(false);
    }
  }, [isDrafting, report.id, report.status, router, locale]);

  // Auto-trigger for fresh empty drafts. The new-report flow creates a row
  // with status='draft' and empty body; the editor opens here and immediately
  // fires /draft to fill it.
  //
  // We deliberately do NOT use a `cancelled` flag tied to effect cleanup. In
  // dev with React Strict Mode the cleanup runs synchronously after the first
  // mount, which would set the flag true and silently swallow the response
  // when it arrives 20+ seconds later — leaving the spinner stuck and the
  // editor blank. `draftKickedRef` already prevents a duplicate fetch from
  // strict mode's second invocation, which is the only reason a flag was
  // needed in the first place.
  React.useEffect(() => {
    // Daily reports use recorded progress, and project letters are written by
    // the teacher; neither should start an automatic AI draft.
    if (
      report.reportType === "project" ||
      report.reportType === "daily" ||
      !empty ||
      draftKickedRef.current ||
      report.status !== "draft"
    )
      return;
    draftKickedRef.current = true;
    void runAutofill();
  }, [empty, report.reportType, report.status, runAutofill]);

  const cancelDraftGeneration = React.useCallback(() => {
    draftAbortRef.current?.abort();
    setIsDrafting(false);
    setIsDirty(false);
    setDetail(buildLocalDetail(report, locale));
    ToastBus.push({ message: "Drafting stopped. You can edit the report yourself." });
  }, [report, locale]);

  const confirmDeleteReport = React.useCallback(async () => {
    setDeleteBusy(true);
    try {
      draftAbortRef.current?.abort();
      const res = await fetch(`/api/v1/reports/${report.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        ToastBus.push({ message: data.error || "Couldn't delete this report." });
        return;
      }
      setDeleteDialogOpen(false);
      router.push(backToReportsHref);
      router.refresh();
    } finally {
      setDeleteBusy(false);
    }
  }, [report.id, router, backToReportsHref]);

  /**
   * Inner save: actually fires the PATCH. Returns whether it persisted, so the
   * caller can decide to retry the queued snapshot.
   *
   * Saves are serialized: a PATCH that lands while another is in flight would
   * race the optimistic `updated_at` guard server-side, so the second request
   * gets a 409 and its edits are dropped even though they were newer. Instead
   * a concurrent request re-queues the snapshot and the in-flight promise
   * loops until the newest state is written.
   */
  const saveInFlightRef = React.useRef(false);
  const runSave = React.useCallback(
    async (next: LocalDetail): Promise<boolean> => {
      try {
        const res = await fetch(`/api/v1/reports/${report.id}`, {
          method: "PATCH",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            title: next.title,
            sections: sectionsForPersist(next.sections),
            body: sectionsToBody(next.sections),
            baseUpdatedAt: baseUpdatedAtRef.current,
          }),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          // Keep the snapshot queued so "Save draft" retries it instead of
          // reporting "No changes to save" after a failed autosave.
          if (!pendingSaveRef.current) pendingSaveRef.current = next;
          setSaveFailed(true);
          ToastBus.push({ message: data.error || "Couldn't save changes. Try again." });
          return false;
        }
        // Only clear the dirty flag for the state we actually persisted; a
        // newer edit may have landed while this request was in flight.
        const data = (await res.json().catch(() => ({}))) as { updatedAt?: string };
        if (data.updatedAt) {
          baseUpdatedAtRef.current = data.updatedAt;
          setLastSavedAt(data.updatedAt);
        }
        if (!pendingSaveRef.current) setIsDirty(false);
        setSaveFailed(false);
        return true;
      } catch {
        if (!pendingSaveRef.current) pendingSaveRef.current = next;
        setSaveFailed(true);
        ToastBus.push({ message: "Couldn't reach the server. Your changes are unsaved." });
        return false;
      }
    },
    [report.id]
  );

  const performSave = React.useCallback(
    (next: LocalDetail): Promise<void> => {
      // A save already looping owns the queue: hand it the newest snapshot
      // instead of racing a second PATCH against the same `updated_at`.
      if (saveInFlightRef.current) {
        pendingSaveRef.current = next;
        return inFlightSaveRef.current ?? Promise.resolve();
      }
      const promise = (async () => {
        setIsSaving(true);
        saveInFlightRef.current = true;
        try {
          let current: LocalDetail = next;
          for (;;) {
            // Another edit may have queued a newer snapshot while the last
            // request was in flight; write that one too before settling.
            if (pendingSaveRef.current) current = pendingSaveRef.current;
            pendingSaveRef.current = null;
            const saved = await runSave(current);
            if (!saved || !pendingSaveRef.current) break;
          }
        } finally {
          saveInFlightRef.current = false;
          setIsSaving(false);
        }
      })();
      inFlightSaveRef.current = promise;
      void promise.finally(() => {
        if (inFlightSaveRef.current === promise) inFlightSaveRef.current = null;
      });
      return promise;
    },
    [runSave]
  );

  // Debounced PATCH on edit. Short enough that a pause between fields feels
  // saved, long enough that typing does not send one request per keystroke.
  const AUTOSAVE_DELAY_MS = 400;
  const queueSave = React.useCallback(
    (next: LocalDetail) => {
      pendingSaveRef.current = next;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        saveTimer.current = null;
        const pending = pendingSaveRef.current;
        if (pending && !saveInFlightRef.current) void performSave(pending);
      }, AUTOSAVE_DELAY_MS);
    },
    [performSave]
  );

  /**
   * Flush any pending debounced PATCH and await the in-flight save (if any).
   * The chat agent calls this before each turn so its `read_report_sections`
   * sees the latest persisted state. Plan §7 calls this out as the single
   * most important integration concern.
   */
  const flushPendingSave = React.useCallback(async () => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (saveInFlightRef.current && inFlightSaveRef.current) {
      await inFlightSaveRef.current;
    }
    const pending = pendingSaveRef.current;
    if (pending) await performSave(pending);
  }, [performSave]);

  /**
   * Send the queued snapshot without waiting, for the moments the editor is
   * about to stop existing — leaving the page, closing it, or a navigation the
   * unsaved-changes dialog never sees. Autosave is debounced, so without this
   * the newest ratings die with the component.
   */
  const flushQueuedSaveOnExit = React.useCallback(() => {
    const pending = pendingSaveRef.current;
    if (!pending || saveInFlightRef.current) return;
    pendingSaveRef.current = null;
    const body = JSON.stringify({
      title: pending.title,
      sections: sectionsForPersist(pending.sections),
      body: sectionsToBody(pending.sections),
      baseUpdatedAt: baseUpdatedAtRef.current,
    });
    void fetch(`/api/v1/reports/${report.id}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      // keepalive survives the unmount; the browser caps such bodies at 64 KiB.
      ...(body.length < 60_000 ? { keepalive: true } : {}),
      body,
    }).catch(() => {});
  }, [report.id]);

  React.useEffect(() => {
    return () => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      flushQueuedSaveOnExit();
    };
  }, [flushQueuedSaveOnExit]);

  // Keep "Saved 5 minutes ago" honest while the page sits open.
  React.useEffect(() => {
    const id = setInterval(() => setClockTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  // A tab that is closed or backgrounded can skip React teardown entirely.
  React.useEffect(() => {
    const onPageHide = () => flushQueuedSaveOnExit();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushQueuedSaveOnExit();
    };
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [flushQueuedSaveOnExit]);

  const onChange = React.useCallback(
    (next: LocalDetail) => {
      setDetail(next);
      setIsDirty(true);
      queueSave(next);
    },
    [queueSave]
  );

  /** Local-only detail update (no autosave). Used for pending ghost slots. */
  const setDetailLocal = React.useCallback((next: LocalDetail) => {
    setDetail(next);
  }, []);

  queueSaveRef.current = queueSave;

  const applyProposalToDetail = React.useCallback(
    (args: { sectionId: string; paragraphId: string; newText: string }) => {
      const current = detailRef.current;
      const nextSections = current.sections.map((s) => {
        if (s.id !== args.sectionId) return s;
        return {
          ...s,
          paragraphs: s.paragraphs.map((p) =>
            p.id === args.paragraphId ? { ...p, html: args.newText } : p
          ),
        };
      });
      onChange({ ...current, sections: nextSections });
    },
    [onChange]
  );

  const applyGhostEditsToDetail = React.useCallback(
    (
      edits: Array<{
        sectionId: string;
        ghostEdit: { id: string; html: string; sourceLabel: string };
        messageId?: string;
      }>
    ) => {
      if (edits.length === 0) return;
      const current = detailRef.current;
      const bySectionId = new Map<
        string,
        { id: string; html: string; sourceLabel: string; messageId?: string }
      >();
      for (const e of edits) {
        const resolved = resolveSectionId(current.sections, e.sectionId);
        if (!resolved) continue;
        bySectionId.set(resolved, { ...e.ghostEdit, messageId: e.messageId });
      }
      if (bySectionId.size === 0) return;
      const nextSections = current.sections.map((s) => {
        const ghostEdit = bySectionId.get(s.id);
        return ghostEdit ? { ...s, ghostEdit } : s;
      });
      // Do not autosave — PATCH schema drops ghostEdit and a resync would wipe the pane.
      setDetailLocal({ ...current, sections: nextSections });
    },
    [setDetailLocal]
  );

  /** Append the ghost's html as a new paragraph in the section, clear the
   *  ghost slot, and record `applied` on the originating chat message. */
  const acceptGhostEditOnSection = React.useCallback(
    (sectionId: string) => {
      const current = detailRef.current;
      const section = current.sections.find((s) => s.id === sectionId);
      const ghost = section?.ghostEdit;
      if (!section || !ghost) return;
      const fieldMeta = current.templateSectionMeta?.[section.heading];
      const openIdx = firstOpenParagraphIndex(section.paragraphs, fieldMeta);
      let appliedParagraphId = "";
      const nextSections = current.sections.map((s) => {
        if (s.id !== sectionId) return s;
        if (openIdx !== null) {
          const target = s.paragraphs[openIdx];
          appliedParagraphId = target.id;
          return {
            ...s,
            paragraphs: s.paragraphs.map((p, i) =>
              i === openIdx ? { ...p, html: ghost.html } : p
            ),
            ghostEdit: undefined,
          };
        }
        appliedParagraphId = `p-ghost-${Math.random().toString(36).slice(2, 9)}`;
        return {
          ...s,
          paragraphs: [...s.paragraphs, { id: appliedParagraphId, html: ghost.html }],
          ghostEdit: undefined,
        };
      });
      onChange({ ...current, sections: nextSections });
      if (ghost.messageId) {
        chatPaneRef.current?.resolveGhostMessage(ghost.messageId, "applied");
        void fetch(`/api/v1/reports/${report.id}/chat/messages/${ghost.messageId}/applied`, {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "applied",
            appliedTo: {
              sectionId,
              paragraphId: appliedParagraphId,
              before: "",
              after: ghost.html,
            },
          }),
        }).catch(() => {
          // Editorial audit is best-effort; the local mutation is what the user sees.
        });
      }
    },
    [onChange, report.id]
  );

  /** Clear the ghost slot without appending; record `dismissed`. */
  const dismissGhostEditOnSection = React.useCallback(
    (sectionId: string) => {
      const current = detailRef.current;
      const section = current.sections.find((s) => s.id === sectionId);
      const ghost = section?.ghostEdit;
      if (!section || !ghost) return;
      const nextSections = current.sections.map((s) =>
        s.id === sectionId ? { ...s, ghostEdit: undefined } : s
      );
      onChange({ ...current, sections: nextSections });
      if (ghost.messageId) {
        chatPaneRef.current?.resolveGhostMessage(ghost.messageId, "dismissed");
        void fetch(`/api/v1/reports/${report.id}/chat/messages/${ghost.messageId}/applied`, {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "dismissed" }),
        }).catch(() => {
          // Best-effort.
        });
      }
    },
    [onChange, report.id]
  );

  const applyNewSectionToDetail = React.useCallback(
    (args: {
      sectionId: string;
      heading: string;
      paragraphs: { id: string; html: string }[];
      afterSectionId?: string;
    }) => {
      const current = detailRef.current;
      const newSection: LocalSection = {
        id: args.sectionId,
        heading: args.heading,
        paragraphs: args.paragraphs,
      };
      let nextSections: LocalSection[];
      if (args.afterSectionId) {
        const idx = current.sections.findIndex((s) => s.id === args.afterSectionId);
        if (idx === -1) {
          nextSections = [...current.sections, newSection];
        } else {
          nextSections = [
            ...current.sections.slice(0, idx + 1),
            newSection,
            ...current.sections.slice(idx + 1),
          ];
        }
      } else {
        nextSections = [...current.sections, newSection];
      }
      onChange({ ...current, sections: nextSections });
    },
    [onChange]
  );

  // Snapshot for the floating ChatDock. Sections must rebuild on each edit
  // so the chat agent's read_report_sections sees fresh content, but the
  // handler identities stay stable across keystrokes.
  const chatPaneSections: ChatPaneSection[] = React.useMemo(
    () =>
      detail.sections.map((s) => ({
        id: s.id,
        heading: s.heading,
        paragraphs: s.paragraphs.map((p) => ({ id: p.id, html: p.html })),
        ...(s.ghostEdit ? { ghostEdit: s.ghostEdit } : {}),
      })),
    [detail.sections]
  );

  const activeReportSnapshot = React.useMemo(
    () => ({
      reportId: report.id,
      title: detail.title,
      sections: chatPaneSections,
      handlers: {
        onApplyProposal: applyProposalToDetail,
        onApplyGhostEdits: (
          edits: Array<{
            sectionId: string;
            ghostEdit: { id: string; html: string; sourceLabel: string };
            messageId: string;
          }>
        ) => applyGhostEditsToDetail(edits),
        onApplyNewSection: ({
          sectionId,
          heading,
          paragraphs,
          afterSectionId,
        }: {
          sectionId: string;
          heading: string;
          paragraphs: { id: string; html: string }[];
          afterSectionId?: string;
          messageId: string;
        }) => applyNewSectionToDetail({ sectionId, heading, paragraphs, afterSectionId }),
        flushPendingSave,
      },
    }),
    [
      report.id,
      detail.title,
      chatPaneSections,
      applyProposalToDetail,
      applyGhostEditsToDetail,
      applyNewSectionToDetail,
      flushPendingSave,
    ]
  );

  usePublishActiveReport(chatMode === "dock" ? activeReportSnapshot : null);

  // beforeunload guard: warn the user if they try to close the tab, refresh,
  // or browser-back to a non-Next URL while there are pending edits the
  // 800ms autosave hasn't drained yet.
  React.useEffect(() => {
    if (!isDirty && !isSaving) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Modern browsers ignore the returned string but require the assignment.
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty, isSaving]);

  // After draft (router.refresh) or navigation, merge server report into local editor
  // state when the user isn't mid-edit.
  //
  // IMPORTANT: `isDirty` is intentionally NOT in the dep list. When a save
  // completes (`setIsDirty(false)`), the effect would otherwise re-run with
  // a stale parent `report` prop and clobber the freshly-applied chat edit.
  // We only want this resync to fire when the server-side `report` actually
  // changes (route refresh, navigation). The early `isDirty` guard handles
  // the mid-edit case for renders where `report.*` does change.
  const isDirtyRef = React.useRef(isDirty);
  isDirtyRef.current = isDirty;
  React.useEffect(() => {
    baseUpdatedAtRef.current = report.updatedAt;
    setLastSavedAt(report.updatedAt);
    if (isDirtyRef.current) return;
    // Keep pending ghost suggestions when the parent refetches after unrelated saves.
    if (detailRef.current.sections.some((s) => s.ghostEdit)) return;
    setDetail(buildLocalDetail(report, locale));
  }, [
    report.id,
    report.body,
    report.title,
    report.updatedAt,
    report.reportDate,
    report.studentName,
    report.sections,
    report.status,
    report.templateLogoUrl,
    JSON.stringify(report.templateSectionMeta ?? {}),
    locale,
  ]);

  const [actionBusy, setActionBusy] = React.useState(false);
  const [downloadBusy, setDownloadBusy] = React.useState(false);
  const [sendDialogOpen, setSendDialogOpen] = React.useState(false);
  const [internalViewMode, setInternalViewMode] = React.useState<ViewMode>("editor");
  const viewMode = viewModeProp ?? internalViewMode;
  const setViewMode = React.useCallback(
    (next: ViewMode) => {
      if (onViewModeChange) onViewModeChange(next);
      if (viewModeProp === undefined) setInternalViewMode(next);
    },
    [onViewModeChange, viewModeProp]
  );

  const periodLabel = React.useMemo(() => {
    if (report.periodStart && report.periodEnd && report.periodStart !== report.periodEnd) {
      return `${formatReportDate(report.periodStart)} – ${formatReportDate(report.periodEnd)}`;
    }
    return null;
  }, [report.periodStart, report.periodEnd]);

  const pdfData = React.useMemo(
    () =>
      localDetailToPdfData({ title: detail.title, sections: detail.sections }, report, schoolName),
    [detail.title, detail.sections, report, schoolName]
  );

  const handlePrint = React.useCallback(() => {
    window.print();
  }, []);

  /** Switch to the editor pane and focus the title so staff land in the form. */
  const handleEdit = React.useCallback(() => {
    setViewMode("editor");
    requestAnimationFrame(() => {
      const title = rootRef.current?.querySelector<HTMLInputElement>(".rd-report-title-input");
      title?.focus();
      title?.select();
    });
  }, [setViewMode]);

  const handleDownloadPdf = React.useCallback(async () => {
    if (downloadBusy) return;
    setDownloadBusy(true);
    try {
      if ((isDirty || isSaving) && report.status !== "sent") {
        await flushPendingSave();
      }
      const fallbackName = `${report.studentName.replace(/[^a-zA-Z0-9]+/g, "-")}-${report.reportType}-report.pdf`;
      await downloadReportPdfFromUrl(
        `/api/v1/reports/${encodeURIComponent(report.id)}/pdf`,
        fallbackName
      );
    } catch (err) {
      ToastBus.push({
        message:
          err instanceof Error
            ? err.message
            : "Couldn't download the PDF report. Please try again.",
      });
    } finally {
      setDownloadBusy(false);
    }
  }, [
    downloadBusy,
    isDirty,
    isSaving,
    report.status,
    report.studentName,
    report.reportType,
    report.id,
    flushPendingSave,
  ]);

  const savedMeta = isSaving
    ? SAVING_LABEL
    : isDrafting
      ? "Drafting with assistant…"
      : saveFailed
        ? NOT_SAVED_LABEL
        : isDirty
          ? DIRTY_LABEL
          : (savedAgoLabel(lastSavedAt) ?? detail.savedMeta);

  /** End-of-term ("major") reports carry the report the customer edits after saving. */
  const isEndOfTerm = report.reportType === "major";

  const topbarStatus =
    report.status === "sent"
      ? "sent"
      : report.status === "approved"
        ? "approved"
        : report.status === "draft" || report.status === "changes_requested"
          ? "draft"
          : "review";

  const topbarKind =
    report.reportType === "sen"
      ? "SEN"
      : report.reportType === "daily"
        ? "Daily"
        : report.reportType === "major"
          ? "End-of-term"
          : "Incident";

  const handleApprove = React.useCallback(async () => {
    setActionBusy(true);
    try {
      const res = await fetch("/api/v1/reports/approve", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reportId: report.id }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        ToastBus.push({ message: data.error || "Couldn't approve this report." });
        return;
      }
      ToastBus.push({ message: "Report approved." });
      if (onReportChanged) onReportChanged();
      else router.refresh();
    } finally {
      setActionBusy(false);
    }
  }, [report.id, router, onReportChanged]);

  const handleSendToParents = React.useCallback(() => {
    setSendDialogOpen(true);
  }, []);

  // Unsaved-changes guard for in-app navigation. When the user clicks the
  // back-to-reports link with dirty/in-flight edits, capture the intended
  // href and open the leave dialog. Clean nav (no dirty state) goes through
  // immediately.
  const guardedNavigate = React.useCallback(
    (href: string) => {
      if (isDirty || isSaving) {
        pendingNavRef.current = href;
        setLeaveDialogOpen(true);
      } else {
        startNavigationFeedback();
        router.push(href);
      }
    },
    [isDirty, isSaving, router]
  );

  /** Before the class dropdown opens another child: write any queued edits. */
  const saveBeforeLeaving = React.useCallback(async () => {
    await flushPendingSave();
    return !pendingSaveRef.current;
  }, [flushPendingSave]);

  const handleBackClick = React.useCallback(
    () => guardedNavigate(backToReportsHref),
    [guardedNavigate, backToReportsHref]
  );

  if (chatMode === "fullscreen") {
    return (
      <div className="rd-root rd-root--chat-fullscreen">
        <header className="rd-chat-fullscreen-head">
          <button
            type="button"
            className="rd-chat-fullscreen-back tap"
            onClick={() => guardedNavigate(`/app/reports/${report.id}`)}
            aria-label="Back to report"
          >
            <span aria-hidden>←</span>
            <span>Report</span>
          </button>
          <div className="rd-chat-fullscreen-title">
            <span className="rd-chat-fullscreen-title-name">{report.studentName}</span>
            <span className="rd-chat-fullscreen-title-sub">Edit with Mitable</span>
          </div>
        </header>
        <div className="rd-chat-fullscreen-body">
          <ChatPane
            ref={chatPaneRef}
            layout="drawer"
            messagesVisible
            reportId={report.id}
            sections={chatPaneSections}
            onApplyProposal={applyProposalToDetail}
            onApplyGhostEdits={applyGhostEditsToDetail}
            onApplyNewSection={applyNewSectionToDetail}
            flushPendingSave={flushPendingSave}
          />
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="rd-root" data-no-topbar={hideTopBar ? "true" : "false"} ref={rootRef}>
        {hideTopBar ? null : (
          <ReportTopBar
            child={{ name: report.studentName, tone: "clay" }}
            status={topbarStatus}
            kind={topbarKind}
            dayLabel={periodLabel || detail.dayLabel}
            classroom={detail.classroom}
            savedMeta={savedMeta}
            savedMetaDirty={isDirty || isDrafting || isSaving || saveFailed}
            reportsListHref={hideBackLink ? undefined : backToReportsHref}
            isAdmin={isAdmin}
            actionBusy={actionBusy}
            downloadBusy={downloadBusy}
            viewModeSlot={<ViewModeToggle value={viewMode} onChange={setViewMode} />}
            childSwitcherSlot={
              showClassSwitcher &&
              (report.reportType === "daily" || report.reportType === "major") ? (
                <ClassChildSwitcher
                  reportId={report.id}
                  studentId={report.studentId}
                  reportHref={(id) => `${backToReportsHref}/${id}`}
                  saveBeforeLeaving={saveBeforeLeaving}
                />
              ) : undefined
            }
            hideActions={hideTopBarActions}
            onPrint={handlePrint}
            onDownloadPdf={() => void handleDownloadPdf()}
            onBackClick={hideBackLink ? undefined : handleBackClick}
            onEdit={
              // End-of-term reports stay editable by staff who can open them
              // until they are sent. Visible even in the editor so a report
              // opened from the list never looks locked; clicking it puts the
              // cursor in the form, and from Preview it switches back.
              isEndOfTerm && report.status !== "sent" ? handleEdit : undefined
            }
            onSaveDraft={
              topbarStatus === "draft"
                ? () => {
                    // Save the state on screen, not just whatever the debounce
                    // happens to hold: a failed autosave leaves edits queued,
                    // and a slow one leaves them pending.
                    const next = pendingSaveRef.current ?? detailRef.current;
                    if (!isDirty && !pendingSaveRef.current) {
                      ToastBus.push({ message: "No changes to save." });
                      return;
                    }
                    void performSave(next);
                  }
                : undefined
            }
            onApprove={
              (topbarStatus === "draft" || topbarStatus === "review") && isAdmin
                ? () => void handleApprove()
                : undefined
            }
            onSendToParents={
              ((topbarStatus === "approved" && isAdmin) ||
                (topbarStatus === "draft" && !isAdmin)) &&
              (report.reportType !== "major" || isAdmin)
                ? handleSendToParents
                : undefined
            }
            onDeleteClick={() => setDeleteDialogOpen(true)}
          />
        )}
        {saveFailed ? (
          <div className="rd-save-banner" role="alert">
            <span>Your latest changes are not saved.</span>
            <div className="rd-save-banner-actions">
              <button
                type="button"
                className="rd-btn rd-btn-secondary"
                onClick={() => void performSave(pendingSaveRef.current ?? detailRef.current)}
              >
                Try again
              </button>
              <button
                type="button"
                className="rd-btn rd-btn-primary"
                onClick={() => window.location.reload()}
              >
                Reload
              </button>
            </div>
          </div>
        ) : null}
        <div className="rd-workspace">
          <div className="rd-split">
            <div className={viewMode === "editor" ? "rd-pane-wrap" : "rd-pane-wrap rd-pane-hidden"}>
              <ReportPane
                plainTextEditing={report.reportType === "project"}
                canEditDirectorComment={
                  (canEditDirectorCommentProp ?? isAdmin) && report.status !== "sent"
                }
                studentName={report.studentName}
                reportType={report.reportType}
                periodLabel={periodLabel}
                schoolName={schoolName}
                detail={detail}
                onChange={onChange}
                isDrafting={isDrafting}
                onCancelDrafting={cancelDraftGeneration}
                onAcceptGhostEdit={acceptGhostEditOnSection}
                onDismissGhostEdit={dismissGhostEditOnSection}
              />
            </div>
            {viewMode === "preview" && <PdfPreviewPane data={pdfData} />}
          </div>
        </div>

        {chatMode === "dock" ? <ReportChatLauncher reportId={report.id} /> : null}
      </div>

      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="border-ink/10 bg-canvas">
          <DialogHeader>
            <DialogTitle>Delete this report?</DialogTitle>
            <DialogDescription>
              This removes the report for{" "}
              <span className="font-medium text-ink">{report.studentName}</span> from the database.
              This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="rd-btn rd-btn-secondary"
              disabled={deleteBusy}
              onClick={() => setDeleteDialogOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="rd-btn rd-btn-danger-ghost"
              disabled={deleteBusy}
              onClick={() => void confirmDeleteReport()}
            >
              {deleteBusy ? "Deleting…" : "Delete report"}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={leaveDialogOpen}
        onOpenChange={(open) => {
          setLeaveDialogOpen(open);
          if (!open) pendingNavRef.current = null;
        }}
      >
        <DialogContent className="border-ink/10 bg-canvas">
          <DialogHeader>
            <DialogTitle>You have unsaved changes</DialogTitle>
            <DialogDescription>
              Save your edits before leaving so the next person sees the latest version.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="rd-btn rd-btn-secondary"
              disabled={leaveBusy}
              onClick={() => {
                pendingNavRef.current = null;
                setLeaveDialogOpen(false);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="rd-btn rd-btn-danger-ghost"
              disabled={leaveBusy}
              onClick={() => {
                const href = pendingNavRef.current;
                pendingNavRef.current = null;
                setLeaveDialogOpen(false);
                if (href) router.push(href);
              }}
            >
              Leave anyway
            </button>
            <button
              type="button"
              className="rd-btn rd-btn-primary"
              disabled={leaveBusy}
              onClick={async () => {
                setLeaveBusy(true);
                try {
                  await flushPendingSave();
                } finally {
                  setLeaveBusy(false);
                }
                const href = pendingNavRef.current;
                pendingNavRef.current = null;
                setLeaveDialogOpen(false);
                if (href) router.push(href);
              }}
            >
              {leaveBusy ? "Saving…" : "Save and leave"}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <SendToParentsDialog
        reportId={report.id}
        studentId={report.studentId}
        studentName={report.studentName}
        open={sendDialogOpen}
        onOpenChange={setSendDialogOpen}
        onSent={() => {
          setSendDialogOpen(false);
          if (onReportChanged) onReportChanged();
          else router.refresh();
        }}
      />
    </>
  );
}
