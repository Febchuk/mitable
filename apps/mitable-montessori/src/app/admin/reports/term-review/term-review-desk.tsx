"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Loader2 } from "lucide-react";
import { FilterSelect, PageHeader } from "@/components/montessori/page-header";
import { ToastBus } from "@/components/montessori/primitives";
import { ReportPane } from "@/components/montessori/report-detail/report-pane";
import type { ReportDetail as PaneDetail } from "@/components/montessori/data";
import "@/components/montessori/report-detail/report-detail.css";
import "./term-review.css";
import { formatReportDate } from "@/lib/pdf/report-template";
import type { ReportDetail } from "@/lib/queries/reports";
import { defaultSchoolTermId, type SchoolTerm } from "@/lib/queries/school-terms";
import type { SectionMeta } from "@/lib/report-templates/sections";
import type { TermReviewChild, TermReviewClass } from "@/lib/reports/term-review";
import { ChangelogButton } from "./changelog-button";
import {
  httpTermReviewService,
  sectionsToBody,
  type DeskReportPatch,
  type TermReviewService,
} from "./desk-service";
import { InlineGrades } from "./inline-grades";
import { PublishDialog } from "./publish-dialog";
import { DeskSaveRegistryContext, useCreateSaveRegistry } from "./save-registry";
import { SectionRail } from "./section-rail";
import { useReportAutosave } from "./use-report-autosave";

function toPaneDetail(report: ReportDetail): PaneDetail {
  return {
    title: report.title || "End of Term Report",
    observer: report.authorName?.trim() || "Teacher",
    classroom: report.classroomName?.trim() || "Classroom",
    dayLabel: "",
    savedMeta: "",
    sources: { voiceNotes: 0, photos: 0, worksheets: 0 },
    visibleTo: [],
    sections: (report.sections ?? []) as PaneDetail["sections"],
    templateLogoUrl: report.templateLogoUrl ?? null,
    templateSectionMeta: (report.templateSectionMeta ?? {}) as SectionMeta,
    media: report.media ?? [],
  };
}

function periodLabel(report: ReportDetail): string | null {
  if (report.periodStart && report.periodEnd && report.periodStart !== report.periodEnd)
    return `${formatReportDate(report.periodStart)} – ${formatReportDate(report.periodEnd)}`;
  return null;
}

const anchorId = (studentId: string) => `trs-child-${studentId}`;

function shortDate(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/* ------------------------------------------------------------------ */

export function TermReviewDesk({
  classrooms,
  terms,
  schoolName,
  initialClassroomId,
  initialTermId,
  previewOnly,
  service = httpTermReviewService,
}: {
  classrooms: Array<{ id: string; name: string }>;
  terms: SchoolTerm[];
  schoolName: string | null;
  initialClassroomId: string;
  initialTermId: string;
  previewOnly: boolean;
  service?: TermReviewService;
}) {
  const [classroomId, setClassroomId] = React.useState(initialClassroomId);
  const [termId, setTermId] = React.useState(initialTermId || defaultSchoolTermId(terms) || "");
  const [data, setData] = React.useState<TermReviewClass | null>(null);
  const [status, setStatus] = React.useState<"idle" | "loading" | "ready" | "error">("idle");
  const [error, setError] = React.useState("");
  const [version, setVersion] = React.useState(0);
  const [activeChild, setActiveChild] = React.useState<string | null>(null);
  const [railPinned, setRailPinned] = React.useState(false);
  const [publishing, setPublishing] = React.useState<string[] | null>(null);
  const [busy, setBusy] = React.useState<"download" | "refresh" | null>(null);
  const registry = useCreateSaveRegistry();
  const showResults =
    status === "ready" && data?.classroom.id === classroomId && data.term.id === termId;
  const controlsLocked = status === "loading" || busy !== null || publishing !== null;

  const load = React.useCallback(
    async (room: string, term: string) => {
      if (!room || !term) {
        setStatus("idle");
        return;
      }
      setStatus("loading");
      setError("");
      try {
        const loaded = await service.loadClass(room, term);
        setData(loaded);
        setVersion((value) => value + 1);
        setStatus("ready");
        const url = new URL(window.location.href);
        url.searchParams.set("classroomId", room);
        url.searchParams.set("termId", term);
        window.history.replaceState(null, "", url);
      } catch (e) {
        setData(null);
        setError((e as Error).message);
        setStatus("error");
      }
    },
    [service]
  );

  React.useEffect(() => {
    if (initialClassroomId && (initialTermId || termId)) void load(initialClassroomId, termId);
    // Only auto-load a class named in the link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectScope = (room: string, term: string) => {
    setClassroomId(room);
    setTermId(term);
    setStatus(data?.classroom.id === room && data.term.id === term ? "ready" : "idle");
    setError("");
  };

  const search = async () => {
    if (!classroomId || !termId || controlsLocked) return;
    setStatus("loading");
    const flushed = await registry.flushAll();
    if (!flushed.ok && data) {
      selectScope(data.classroom.id, data.term.id);
      ToastBus.push({ message: "Save your changes before searching again." });
      return;
    }
    await load(classroomId, termId);
  };

  const counts = React.useMemo(() => {
    const children = data?.children ?? [];
    return {
      total: children.length,
      needReview: children.filter((child) => child.report && child.report.status !== "sent").length,
      published: children.filter((child) => child.report?.status === "sent").length,
      missing: children.filter((child) => !child.report).length,
    };
  }, [data]);

  const reportIds = React.useMemo(
    () =>
      (data?.children ?? []).flatMap(({ report }) =>
        report && report.status !== "sent" ? [report.id] : []
      ),
    [data]
  );

  const railItems = React.useMemo(
    () =>
      (data?.children ?? []).map((child) => ({
        id: anchorId(child.studentId),
        name: child.studentName || "Child",
      })),
    [data]
  );

  React.useEffect(() => {
    if (!showResults || !data?.children.length) return;
    const ids = data.children.map((child) => anchorId(child.studentId));
    // The current child is the last one whose name has scrolled past the upper third.
    let frame = 0;
    const track = () => {
      frame = 0;
      const line = window.innerHeight / 3;
      let current = ids[0];
      for (const id of ids) {
        const top = document.getElementById(id)?.getBoundingClientRect().top;
        if (top !== undefined && top <= line) current = id;
      }
      setActiveChild(current);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(track);
    };
    track();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [showResults, data]);

  const jumpTo = (id: string) => {
    const node = document.getElementById(id);
    if (!node) return;
    setActiveChild(id);
    node.scrollIntoView({ behavior: "smooth", block: "start" });
    const heading = node.querySelector<HTMLElement>("h2");
    heading?.focus({ preventScroll: true });
  };

  const download = async () => {
    if (!data) return;
    setBusy("download");
    const flushed = await registry.flushAll();
    if (!flushed.ok) {
      ToastBus.push({
        message: `Not downloaded: ${flushed.failed.join(", ")} still has unsaved edits.`,
      });
      setBusy(null);
      return;
    }
    try {
      const response = await fetch(service.downloadUrl(data.classroom.id, data.term.id), {
        cache: "no-store",
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error((result as { error?: string }).error || "Could not prepare the download.");
      }
      const name =
        /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ??
        "reports.zip";
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (e) {
      ToastBus.push({ message: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const refreshHeader = async () => {
    if (!data) return;
    setBusy("refresh");
    const flushed = await registry.flushAll();
    try {
      if (!flushed.ok) throw new Error("Save the open report before refreshing it.");
      const result = await service.refreshHeader(data.classroom.id, data.term.id);
      ToastBus.push({
        message: `Updated ${result.updated} report${result.updated === 1 ? "" : "s"}${
          result.skipped ? `. ${result.skipped} changed meanwhile; try again.` : "."
        }${
          result.keptEdited
            ? ` Kept hand-written attendance on ${result.keptEdited} report${result.keptEdited === 1 ? "" : "s"}.`
            : ""
        }`,
      });
      await load(data.classroom.id, data.term.id);
    } catch (e) {
      ToastBus.push({ message: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={railPinned ? "trs-page trs-page-pinned" : "trs-page"}>
      <PageHeader
        overline={<Link href="/admin/reports">← Reports</Link>}
        title="End-of-term review"
        subtitle="Edit each child's report here, then publish the class to parents."
      />

      <div className="trs-body">
        <div className="trs-toolbar">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void search();
            }}
          >
            <fieldset className="trs-toolbar-fields" disabled={controlsLocked}>
              <FilterSelect
                label="Class / team"
                value={classroomId}
                onChange={(value) => selectScope(value, termId)}
                options={[
                  { value: "", label: "Choose a class" },
                  ...classrooms.map((room) => ({ value: room.id, label: room.name })),
                ]}
              />
              <FilterSelect
                label="Term"
                value={termId}
                onChange={(value) => selectScope(classroomId, value)}
                options={terms.map((term) => ({
                  value: term.id,
                  label: term.session ? `${term.name} · ${term.session}` : term.name,
                }))}
              />
              <button
                type="submit"
                className="trs-btn trs-btn-search"
                disabled={!classroomId || !termId}
              >
                {status === "loading" ? "Searching…" : "Search"}
              </button>
              {showResults && railItems.length > 1 ? (
                <label className="trs-jump">
                  <span>Jump to</span>
                  <select
                    value={activeChild ?? ""}
                    aria-label="Jump to a child"
                    onChange={(event) => jumpTo(event.target.value)}
                  >
                    {railItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </fieldset>
          </form>
          <div className="trs-toolbar-actions">
            {showResults ? (
              <button
                type="button"
                className="trs-strip-link trs-refresh"
                disabled={busy !== null}
                onClick={() => void refreshHeader()}
              >
                {busy === "refresh" ? "Refreshing…" : "Refresh titles and attendance"}
              </button>
            ) : null}
            <button
              type="button"
              className="trs-btn"
              disabled={!showResults || controlsLocked}
              onClick={() => void download()}
            >
              {busy === "download" ? "Preparing…" : "Download reports"}
            </button>
            <button
              type="button"
              className="trs-btn trs-btn-publish"
              disabled={!showResults || controlsLocked || counts.needReview === 0}
              title={counts.needReview === 0 && showResults ? "Nothing left to publish" : undefined}
              onClick={() => setPublishing(reportIds)}
            >
              Publish
            </button>
          </div>
        </div>

        {terms.length === 0 ? (
          <p className="trs-note">
            No terms yet. <Link href="/admin/terms">Add a term</Link> first.
          </p>
        ) : null}

        {showResults ? (
          <div className="trs-counts-row">
            <p
              className="trs-counts"
              aria-label={`${data.classroom.name}, ${data.term.reportTitle}`}
            >
              <span className="trs-count">
                <strong>{counts.total}</strong> {counts.total === 1 ? "student" : "students"}
              </span>
              <span className="trs-count trs-count-needs">
                <strong>{counts.needReview}</strong> need review
              </span>
              <span className="trs-count">
                <strong>{counts.published}</strong> published
              </span>
              <span className="trs-count">
                <strong>{counts.missing}</strong> no report
              </span>
            </p>
          </div>
        ) : null}

        {status === "idle" && terms.length > 0 ? (
          <p className="trs-empty">Choose a class and term, then search for reports.</p>
        ) : null}

        {status === "loading" ? (
          <div className="trs-loading" role="status">
            <span className="trs-spinner" aria-hidden="true" />
            <p>Loading class reports. This can take up to a minute.</p>
          </div>
        ) : null}

        {status === "error" ? (
          <div className="trs-failed" role="alert">
            <p>{error || "Could not load this class."}</p>
            <button type="button" className="trs-btn" onClick={() => void search()}>
              Try again
            </button>
          </div>
        ) : null}

        {showResults && data.children.length === 0 ? (
          <p className="trs-empty">This class has no children enrolled.</p>
        ) : null}
      </div>

      {data ? (
        <DeskSaveRegistryContext.Provider value={registry}>
          <div className="trs-reports" hidden={!showResults}>
            {data.children.map((child) => (
              <ChildReview
                key={`${child.studentId}-${child.report?.id ?? "none"}-${version}`}
                child={child}
                data={data}
                schoolName={schoolName}
                service={service}
              />
            ))}
          </div>
        </DeskSaveRegistryContext.Provider>
      ) : null}

      {showResults ? (
        <SectionRail
          items={railItems}
          activeId={activeChild}
          onJump={jumpTo}
          pinned={railPinned}
          onTogglePinned={() => setRailPinned((value) => !value)}
        />
      ) : null}

      {data && publishing ? (
        <PublishDialog
          open
          onClose={() => setPublishing(null)}
          classroomId={data.classroom.id}
          termId={data.term.id}
          className={data.classroom.name}
          missingReports={counts.missing}
          reportIds={publishing}
          previewOnly={previewOnly}
          service={service}
          flushAll={registry.flushAll}
          onPublished={() => void load(data.classroom.id, data.term.id)}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */

const SAVE_TEXT: Record<string, string> = {
  pending: "Unsaved changes",
  saving: "Saving…",
  error: "Not saved",
  conflict: "Changed elsewhere",
};

function ChildReview({
  child,
  data,
  schoolName,
  service,
}: {
  child: TermReviewChild;
  data: TermReviewClass;
  schoolName: string | null;
  service: TermReviewService;
}) {
  const report = child.report;
  const editable = Boolean(report) && report!.status !== "sent";
  const [detail, setDetail] = React.useState<PaneDetail | null>(() =>
    report ? toPaneDetail(report) : null
  );
  const [saveVersion, recordSave] = React.useReducer((value: number) => value + 1, 0);
  const autosave = useReportAutosave({
    reportId: report?.id ?? "",
    updatedAt: report?.updatedAt,
    save: service.saveReport,
    onSaved: recordSave,
    enabled: editable,
  });
  const registry = React.useContext(DeskSaveRegistryContext);

  const buildPatch = (next: PaneDetail): DeskReportPatch => {
    const sections = next.sections.map(({ ghostEdit: _ghost, ...section }) => section);
    return { title: next.title, sections, body: sectionsToBody(sections) };
  };

  const onChange = (next: PaneDetail) => {
    if (!editable) return;
    setDetail(next);
    autosave.change(buildPatch(next));
  };

  React.useEffect(() => {
    if (!registry || !editable) return;
    return registry.register(`report:${child.studentId}`, {
      name: child.studentName || "This child",
      flush: autosave.flush,
    });
  }, [autosave.flush, child.studentName, child.studentId, editable, registry]);

  // Grades are read from their own table when an unsent report is opened, so pull
  // the refreshed results snapshot in after a scores edit lands.
  const refreshGrades = React.useCallback(async () => {
    if (!report) return;
    recordSave();
    try {
      const fresh = await service.loadReport(report.id);
      const meta = (fresh.templateSectionMeta ?? {}) as SectionMeta;
      const freshSections = (fresh.sections ?? []) as PaneDetail["sections"];
      setDetail((current) =>
        current
          ? {
              ...current,
              sections: current.sections.map((section) =>
                meta[section.heading]?.type === "exam_grades"
                  ? (freshSections.find((row) => row.heading === section.heading) ?? section)
                  : section
              ),
            }
          : current
      );
    } catch {
      // The scores saved either way; the report keeps the previous snapshot.
    }
  }, [report, service]);

  const statusBadge = !report
    ? { label: "No report", tone: "muted" as const }
    : report.status === "sent"
      ? { label: "Published", tone: "done" as const }
      : { label: "Needs review", tone: "open" as const };

  const renderGrades = child.grades
    ? ({ html }: { html: string }) => (
        <InlineGrades
          studentId={child.studentId}
          studentName={child.studentName || "This child"}
          classroomId={data.classroom.id}
          termId={data.term.id}
          grades={child.grades ?? []}
          termComment={child.termComment}
          service={service}
          onSaved={() => void refreshGrades()}
          snapshotHtml={html}
        />
      )
    : undefined;

  return (
    <section
      className="trs-child"
      id={anchorId(child.studentId)}
      aria-label={`${child.studentName} end-of-term report`}
    >
      <header className="trs-child-strip">
        <h2 className="trs-child-name" tabIndex={-1}>
          {child.studentName}
        </h2>
        <div className="trs-child-meta">
          <span className={`trs-badge trs-badge-${statusBadge.tone}`}>
            {statusBadge.label}
            {report?.status === "sent" && report.sentAt ? ` ${shortDate(report.sentAt)}` : ""}
          </span>
          {editable ? (
            <span className={`trs-save trs-save-${autosave.state}`} role="status">
              {autosave.state === "saved" ? (
                <>
                  <Check size={12} /> Saved
                </>
              ) : autosave.state === "saving" ? (
                <>
                  <Loader2 size={12} className="trs-spin" /> Saving…
                </>
              ) : (
                SAVE_TEXT[autosave.state]
              )}
            </span>
          ) : null}
          {autosave.state === "error" && editable ? (
            <button type="button" className="trs-strip-link" onClick={() => void autosave.retry()}>
              Try again
            </button>
          ) : null}
          {autosave.state === "conflict" && editable ? (
            <button
              type="button"
              className="trs-strip-link"
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
          ) : null}
          {report ? (
            <a className="trs-strip-link" href={`/api/v1/reports/${report.id}/pdf`}>
              PDF
            </a>
          ) : null}
          {report ? (
            <ChangelogButton
              reportId={report.id}
              studentId={child.studentId}
              termId={data.term.id}
              service={service}
              saveVersion={saveVersion}
            />
          ) : null}
        </div>
      </header>

      <div className="trs-child-body">
        {child.otherReportIds.length ? (
          <p className="trs-note">
            {child.otherReportIds.length} earlier cop
            {child.otherReportIds.length === 1 ? "y" : "ies"} of this report exist for the term.
            This is the one that publishes.
          </p>
        ) : null}

        {!report ? (
          <p className="trs-child-empty">
            The teacher hasn&apos;t created this child&apos;s end-of-term report yet.
          </p>
        ) : detail ? (
          <div className="term-review-pane trs-report">
            <ReportPane
              detail={detail}
              onChange={onChange}
              studentName={report.studentName}
              reportType={report.reportType}
              periodLabel={periodLabel(report)}
              schoolName={schoolName}
              readOnly={!editable}
              canEditDirectorComment={editable}
              renderExamGrades={editable ? renderGrades : undefined}
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}
