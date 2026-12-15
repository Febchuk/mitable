"use client";

import * as React from "react";
import Link from "next/link";
import { FilterSelect, PageHeader, cardStyle } from "@/components/montessori/page-header";
import { ToastBus } from "@/components/montessori/primitives";
import { ReportPane } from "@/components/montessori/report-detail/report-pane";
import type { ReportDetail as PaneDetail } from "@/components/montessori/data";
import "@/components/montessori/report-detail/report-detail.css";
import { formatReportDate } from "@/lib/pdf/report-template";
import type { ReportDetail } from "@/lib/queries/reports";
import { defaultSchoolTermId, type SchoolTerm } from "@/lib/queries/school-terms";
import type { SectionMeta } from "@/lib/report-templates/sections";
import { fieldPayloadToReadableText } from "@/lib/reports/template-field-payload";
import type { TermReviewChild, TermReviewClass, TermReviewGrade } from "@/lib/reports/term-review";

const STATUS_TEXT: Record<string, string> = {
  draft: "Draft",
  changes_requested: "Sent back to teacher",
  submitted_for_review: "Submitted for review",
  in_review: "In review",
  approved: "Approved",
  sent: "Published",
};

const button: React.CSSProperties = {
  padding: "9px 14px",
  borderRadius: 8,
  border: "1px solid var(--color-border)",
  background: "var(--color-surface)",
  color: "var(--color-ink)",
  fontWeight: 600,
  fontSize: 13,
  cursor: "pointer",
  textDecoration: "none",
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
};
const primary: React.CSSProperties = {
  ...button,
  background: "var(--color-terracotta)",
  borderColor: "var(--color-terracotta)",
  color: "white",
};
const muted: React.CSSProperties = { color: "var(--color-ink-muted)" };

function sectionsToBody(sections: PaneDetail["sections"]): string {
  return sections
    .map((s) => {
      const body = s.paragraphs
        .map((p) => fieldPayloadToReadableText(p.html))
        .filter(Boolean)
        .join("\n\n");
      return `${s.heading ? `# ${s.heading}\n\n` : ""}${body}`;
    })
    .filter((block) => block.trim())
    .join("\n\n");
}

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

/* ------------------------------------------------------------------ */

export function TermReviewDesk({
  classrooms,
  terms,
  schoolName,
  initialClassroomId,
  initialTermId,
  previewOnly,
}: {
  classrooms: Array<{ id: string; name: string }>;
  terms: SchoolTerm[];
  schoolName: string | null;
  initialClassroomId: string;
  initialTermId: string;
  previewOnly: boolean;
}) {
  const [classroomId, setClassroomId] = React.useState(initialClassroomId);
  const [termId, setTermId] = React.useState(initialTermId || defaultSchoolTermId(terms) || "");
  const [data, setData] = React.useState<TermReviewClass | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const [version, setVersion] = React.useState(0);

  const load = React.useCallback(async () => {
    if (!classroomId || !termId) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(
        `/api/admin/term-review?${new URLSearchParams({ classroomId, termId })}`,
        { cache: "no-store" }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not load this class");
      setData(result);
      setVersion((v) => v + 1);
      const url = new URL(window.location.href);
      url.searchParams.set("classroomId", classroomId);
      url.searchParams.set("termId", termId);
      window.history.replaceState(null, "", url);
    } catch (e) {
      setData(null);
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [classroomId, termId]);

  React.useEffect(() => {
    if (initialClassroomId && (initialTermId || termId)) void load();
    // Only auto-load a class named in the link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const counts = React.useMemo(() => {
    const children = data?.children ?? [];
    return {
      total: children.length,
      missing: children.filter((c) => !c.report).length,
      published: children.filter((c) => c.report?.status === "sent").length,
      toPublish: children.filter((c) => c.report && c.report.status !== "sent").length,
    };
  }, [data]);

  const downloadHref = (publishedOnly: boolean) =>
    `/api/admin/term-review/download?${new URLSearchParams({
      classroomId,
      termId,
      ...(publishedOnly ? { published: "1" } : {}),
    })}`;

  return (
    <div>
      <PageHeader
        overline={<Link href="/admin/reports">← Reports</Link>}
        title="End-of-term review"
        subtitle="Pick a class and term to see every child's end-of-term report, one after another. Edit anything (titles, comments, specials, grades), then publish the whole class to parents at the bottom."
      />
      <div style={{ padding: 24, maxWidth: 980, margin: "0 auto" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "end" }}>
          <FilterSelect
            label="Class / team"
            value={classroomId}
            onChange={(value) => {
              setClassroomId(value);
              setData(null);
            }}
            options={[
              { value: "", label: "Choose a class" },
              ...classrooms.map((room) => ({ value: room.id, label: room.name })),
            ]}
          />
          <FilterSelect
            label="Term"
            value={termId}
            onChange={(value) => {
              setTermId(value);
              setData(null);
            }}
            options={terms.map((term) => ({
              value: term.id,
              label: term.session ? `${term.name} · ${term.session}` : term.name,
            }))}
          />
          <button
            type="button"
            style={primary}
            disabled={!classroomId || !termId || loading}
            onClick={() => void load()}
          >
            {loading ? "Loading…" : "Open class"}
          </button>
        </div>
        {terms.length === 0 ? (
          <p style={{ marginTop: 16 }}>
            No terms yet. <Link href="/admin/terms">Add a term</Link> first.
          </p>
        ) : null}
        {error ? (
          <p role="alert" style={{ marginTop: 16, color: "var(--color-terracotta)" }}>
            {error}
          </p>
        ) : null}

        {data ? (
          <ClassToolbar
            data={data}
            counts={counts}
            downloadHref={downloadHref}
            onRefreshed={() => void load()}
          />
        ) : null}
      </div>

      {data
        ? data.children.map((child) => (
            <ChildReview
              key={`${child.studentId}-${child.report?.id ?? "none"}-${version}`}
              child={child}
              data={data}
              schoolName={schoolName}
            />
          ))
        : null}

      {data ? (
        <PublishClass
          classroomId={data.classroom.id}
          termId={data.term.id}
          className={data.classroom.name}
          termTitle={data.term.reportTitle}
          previewOnly={previewOnly}
          onPublished={() => void load()}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function ClassToolbar({
  data,
  counts,
  downloadHref,
  onRefreshed,
}: {
  data: TermReviewClass;
  counts: { total: number; missing: number; published: number; toPublish: number };
  downloadHref: (publishedOnly: boolean) => string;
  onRefreshed: () => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const refresh = async () => {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/term-review/refresh-header", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ classroomId: data.classroom.id, termId: data.term.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not update the reports");
      ToastBus.push({
        message: `Updated ${result.updated} report${result.updated === 1 ? "" : "s"}${result.skipped ? `. ${result.skipped} changed while updating; try again.` : "."}`,
      });
      onRefreshed();
    } catch (e) {
      ToastBus.push({ message: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const missingSetup = !data.term.session || !data.term.schoolDays;
  return (
    <section style={{ ...cardStyle, marginTop: 20, padding: 18 }} aria-label="Class summary">
      <p style={{ margin: 0, fontSize: 13, ...muted }}>Report heading for this term</p>
      <p style={{ margin: "4px 0 12px", fontSize: 18, fontWeight: 600 }}>{data.term.reportTitle}</p>
      {missingSetup ? (
        <p style={{ margin: "0 0 12px", fontSize: 14 }}>
          {!data.term.session ? "The session (e.g. 2026/2027) isn't set for this term. " : ""}
          {!data.term.schoolDays
            ? "School days aren't set, so absent days only count days marked absent. "
            : ""}
          <Link href="/admin/terms">Set them under Terms</Link>, then click “Update titles and
          attendance”.
        </p>
      ) : null}
      <p style={{ margin: "0 0 14px", fontSize: 14 }}>
        <strong>{data.classroom.name}</strong>: {counts.total} children · {counts.toPublish} to
        review and publish · {counts.published} published · {counts.missing} without a report yet
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button type="button" style={button} disabled={busy} onClick={() => void refresh()}>
          {busy ? "Updating…" : "Update titles and attendance"}
        </button>
        <a style={button} href={downloadHref(false)}>
          Download all reports (zip of PDFs)
        </a>
        <a style={button} href={downloadHref(true)}>
          Download published only
        </a>
      </div>
      <p style={{ margin: "10px 0 0", fontSize: 12, ...muted }}>
        “Update titles and attendance” rewrites the heading and the Attendance section of every
        unpublished report in this class from the term settings and attendance marks.
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function ChildReview({
  child,
  data,
  schoolName,
}: {
  child: TermReviewChild;
  data: TermReviewClass;
  schoolName: string | null;
}) {
  const report = child.report;
  const [detail, setDetail] = React.useState<PaneDetail | null>(() =>
    report ? toPaneDetail(report) : null
  );
  const [saveState, setSaveState] = React.useState<"saved" | "pending" | "saving" | "error">(
    "saved"
  );
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = React.useRef(false);
  const latest = React.useRef<PaneDetail | null>(null);

  const save = React.useCallback(
    async (next: PaneDetail) => {
      if (!report) return;
      setSaveState("saving");
      try {
        const response = await fetch(`/api/v1/reports/${report.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            title: next.title,
            sections: next.sections.map(({ ghostEdit: _ghost, ...section }) => section),
            body: sectionsToBody(next.sections),
          }),
        });
        if (!response.ok) {
          const result = await response.json().catch(() => ({}));
          throw new Error(result.error || "Couldn't save");
        }
        setSaveState(latest.current === next ? "saved" : "pending");
      } catch (e) {
        setSaveState("error");
        ToastBus.push({ message: `${child.studentName}: ${(e as Error).message}` });
      }
    },
    [report, child.studentName]
  );

  const onChange = (next: PaneDetail) => {
    setDetail(next);
    latest.current = next;
    setSaveState("pending");
    pending.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      pending.current = false;
      void save(next);
    }, 800);
  };

  // Autosave is debounced, so leaving this pane mid-edit would drop the write.
  React.useEffect(() => {
    const flush = () => {
      const next = latest.current;
      if (!pending.current || !next) return;
      pending.current = false;
      const body = JSON.stringify({
        title: next.title,
        sections: next.sections.map(({ ghostEdit: _ghost, ...section }) => section),
        body: sectionsToBody(next.sections),
      });
      void fetch(`/api/v1/reports/${report?.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        ...(body.length < 60_000 ? { keepalive: true } : {}),
        body,
      }).catch(() => {});
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
      if (timer.current) clearTimeout(timer.current);
      flush();
    };
  }, [report?.id]);

  // After a grade changes, pull the report's refreshed results table into the editor
  // without touching anything else being edited.
  const refreshGrades = React.useCallback(async () => {
    if (!report) return;
    const response = await fetch(`/api/v1/reports/${report.id}`, { cache: "no-store" });
    if (!response.ok) return;
    const { report: fresh } = (await response.json()) as { report: ReportDetail };
    const meta = (fresh.templateSectionMeta ?? {}) as SectionMeta;
    const freshSections = (fresh.sections ?? []) as PaneDetail["sections"];
    setDetail((current) =>
      current
        ? {
            ...current,
            sections: current.sections.map((section) =>
              meta[section.heading]?.type === "exam_grades"
                ? (freshSections.find((s) => s.heading === section.heading) ?? section)
                : section
            ),
          }
        : current
    );
  }, [report]);

  return (
    <section
      aria-label={`${child.studentName} end-of-term report`}
      style={{ borderTop: "1px solid var(--color-border)", padding: "20px 0 8px" }}
    >
      <header
        style={{
          maxWidth: 980,
          margin: "0 auto",
          padding: "0 24px",
          display: "flex",
          flexWrap: "wrap",
          gap: 12,
          alignItems: "baseline",
          justifyContent: "space-between",
        }}
      >
        <h2 style={{ margin: 0, fontSize: 20 }}>{child.studentName}</h2>
        <span style={{ fontSize: 13, ...muted }}>
          {report ? (STATUS_TEXT[report.status] ?? report.status) : "No report yet"}
          {report && report.status !== "sent"
            ? ` · ${
                saveState === "saving"
                  ? "Saving…"
                  : saveState === "pending"
                    ? "Unsaved changes"
                    : saveState === "error"
                      ? "Not saved"
                      : "All changes saved"
              }`
            : ""}
          {report ? (
            <>
              {" · "}
              <a href={`/api/v1/reports/${report.id}/pdf`}>PDF</a>
              {" · "}
              <Link href={`/admin/reports/${report.id}`}>Open on its own</Link>
            </>
          ) : null}
        </span>
      </header>
      {child.otherReportIds.length ? (
        <p style={{ maxWidth: 980, margin: "6px auto 0", padding: "0 24px", fontSize: 13 }}>
          This child has {child.otherReportIds.length} older end-of-term report
          {child.otherReportIds.length === 1 ? "" : "s"} for this term. Only the most recently
          edited one is shown and published.
        </p>
      ) : null}

      {!report ? (
        <p style={{ maxWidth: 980, margin: "8px auto 16px", padding: "0 24px", fontSize: 14 }}>
          The teacher hasn&apos;t created this child&apos;s end-of-term report yet (Reports → New
          report → End of term).
        </p>
      ) : report.status === "sent" ? (
        <p style={{ maxWidth: 980, margin: "8px auto 16px", padding: "0 24px", fontSize: 14 }}>
          Published to parents
          {report.sentAt ? ` on ${new Date(report.sentAt).toLocaleDateString()}` : ""}. Published
          reports can&apos;t be edited here.
        </p>
      ) : detail ? (
        <>
          <div className="term-review-pane">
            <ReportPane
              detail={detail}
              onChange={onChange}
              studentName={report.studentName}
              reportType={report.reportType}
              periodLabel={periodLabel(report)}
              schoolName={schoolName}
              canEditDirectorComment
            />
          </div>
          {child.grades ? (
            <GradesEditor
              child={child}
              classroomId={data.classroom.id}
              termId={data.term.id}
              onSaved={refreshGrades}
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ */

type GradeDraft = { ca: string; afl: string; cp: string; comments: string };

const toDraft = (grade: TermReviewGrade): GradeDraft => ({
  ca: grade.caScore == null ? "" : String(grade.caScore),
  afl: grade.aflScore == null ? "" : String(grade.aflScore),
  cp: grade.classParticipationScore == null ? "" : String(grade.classParticipationScore),
  comments: grade.comments ?? "",
});

const cell: React.CSSProperties = {
  padding: "8px 10px",
  borderTop: "1px solid var(--color-border)",
  verticalAlign: "top",
  fontSize: 13,
};
const numberInput: React.CSSProperties = {
  width: 64,
  padding: "6px 8px",
  border: "1px solid var(--color-border)",
  borderRadius: 6,
  fontSize: 13,
};

function GradesEditor({
  child,
  classroomId,
  termId,
  onSaved,
}: {
  child: TermReviewChild;
  classroomId: string;
  termId: string;
  onSaved: () => void;
}) {
  const [grades, setGrades] = React.useState(child.grades ?? []);
  const [drafts, setDrafts] = React.useState<Record<string, GradeDraft>>(() =>
    Object.fromEntries((child.grades ?? []).map((grade) => [grade.id, toDraft(grade)]))
  );
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [comment, setComment] = React.useState(child.termComment ?? "");
  const [savedComment, setSavedComment] = React.useState(child.termComment ?? "");

  const saveGrade = async (grade: TermReviewGrade) => {
    const draft = drafts[grade.id];
    const values = [draft.ca, draft.afl, draft.cp].map((value) => Number(value));
    if (
      [draft.ca, draft.afl, draft.cp].some((value) => value.trim() === "") ||
      values.some(isNaN)
    ) {
      ToastBus.push({ message: "Enter CA, AFL and class participation scores." });
      return;
    }
    setBusyId(grade.id);
    try {
      const response = await fetch("/api/admin/term-review/grades", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          gradeId: grade.id,
          expectedUpdatedAt: grade.updatedAt,
          caScore: values[0],
          aflScore: values[1],
          classParticipationScore: values[2],
          comments: draft.comments.trim() || null,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save the grade");
      setGrades((list) => list.map((row) => (row.id === grade.id ? result.grade : row)));
      setDrafts((all) => ({ ...all, [grade.id]: toDraft(result.grade) }));
      ToastBus.push({ message: `${child.studentName}: ${grade.subject} saved` });
      onSaved();
    } catch (e) {
      ToastBus.push({ message: (e as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const saveComment = async () => {
    setBusyId("comment");
    try {
      const response = await fetch("/api/admin/term-review/grades", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          classroomId,
          studentId: child.studentId,
          termId,
          comment: comment.trim() || null,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save the comment");
      setSavedComment(comment);
      ToastBus.push({ message: `${child.studentName}: overall comment saved` });
      onSaved();
    } catch (e) {
      ToastBus.push({ message: (e as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ maxWidth: 760, margin: "0 auto 24px", padding: "0 24px" }}>
      <h3 style={{ fontSize: 15, margin: "8px 0" }}>Grades</h3>
      <p style={{ fontSize: 13, margin: "0 0 8px", ...muted }}>
        Changes here update the results table in this report and the Grades page.
      </p>
      {grades.length === 0 ? (
        <p style={{ fontSize: 14 }}>No grades entered for this term yet.</p>
      ) : (
        <div style={{ ...cardStyle, overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 640, borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ fontSize: 12, textAlign: "left" }}>
                <th style={{ padding: "8px 10px" }}>Subject</th>
                <th style={{ padding: "8px 10px" }}>CA /40</th>
                <th style={{ padding: "8px 10px" }}>AFL /40</th>
                <th style={{ padding: "8px 10px" }}>Class part. /20</th>
                <th style={{ padding: "8px 10px" }}>Total</th>
                <th style={{ padding: "8px 10px" }}>Teacher comment</th>
                <th style={{ padding: "8px 10px" }} />
              </tr>
            </thead>
            <tbody>
              {grades.map((grade) => {
                const draft = drafts[grade.id] ?? toDraft(grade);
                const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(grade));
                const total = [draft.ca, draft.afl, draft.cp].every((v) => v.trim() !== "")
                  ? Math.round((Number(draft.ca) + Number(draft.afl) + Number(draft.cp)) * 100) /
                    100
                  : grade.percentage;
                const set =
                  (key: keyof GradeDraft) =>
                  (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                    setDrafts((all) => ({
                      ...all,
                      [grade.id]: { ...draft, [key]: e.target.value },
                    }));
                return (
                  <tr key={grade.id}>
                    <td style={cell}>
                      {grade.subject}
                      <span style={{ display: "block", fontSize: 12, ...muted }}>
                        {grade.assessmentName}
                      </span>
                    </td>
                    <td style={cell}>
                      <input
                        aria-label={`${grade.subject} CA`}
                        style={numberInput}
                        inputMode="decimal"
                        value={draft.ca}
                        onChange={set("ca")}
                      />
                    </td>
                    <td style={cell}>
                      <input
                        aria-label={`${grade.subject} AFL`}
                        style={numberInput}
                        inputMode="decimal"
                        value={draft.afl}
                        onChange={set("afl")}
                      />
                    </td>
                    <td style={cell}>
                      <input
                        aria-label={`${grade.subject} class participation`}
                        style={numberInput}
                        inputMode="decimal"
                        value={draft.cp}
                        onChange={set("cp")}
                      />
                    </td>
                    <td style={{ ...cell, fontWeight: 600 }}>{total}</td>
                    <td style={cell}>
                      <textarea
                        aria-label={`${grade.subject} teacher comment`}
                        rows={2}
                        value={draft.comments}
                        onChange={set("comments")}
                        style={{
                          width: "100%",
                          minWidth: 160,
                          border: "1px solid var(--color-border)",
                          borderRadius: 6,
                          padding: 6,
                          fontSize: 13,
                        }}
                      />
                    </td>
                    <td style={cell}>
                      <button
                        type="button"
                        style={dirty ? primary : button}
                        disabled={!dirty || busyId === grade.id}
                        onClick={() => void saveGrade(grade)}
                      >
                        {busyId === grade.id ? "Saving…" : "Save"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <label style={{ display: "block", marginTop: 12, fontSize: 13, fontWeight: 600 }}>
        Overall term comment (results table)
        <textarea
          rows={3}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          style={{
            display: "block",
            width: "100%",
            marginTop: 6,
            border: "1px solid var(--color-border)",
            borderRadius: 6,
            padding: 8,
            fontSize: 14,
            fontWeight: 400,
          }}
        />
      </label>
      <button
        type="button"
        style={{ ...(comment !== savedComment ? primary : button), marginTop: 8 }}
        disabled={comment === savedComment || busyId === "comment"}
        onClick={() => void saveComment()}
      >
        {busyId === "comment" ? "Saving…" : "Save comment"}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */

type Preview = {
  classroom: string;
  term: string;
  reports: Array<{ id: string; updatedAt: string; status: string; studentName: string }>;
};

function PublishClass({
  classroomId,
  termId,
  className,
  termTitle,
  previewOnly,
  onPublished,
}: {
  classroomId: string;
  termId: string;
  className: string;
  termTitle: string;
  previewOnly: boolean;
  onPublished: () => void;
}) {
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const [failures, setFailures] = React.useState<Array<{ name: string; error: string }>>([]);

  const review = async () => {
    setBusy(true);
    setMessage("");
    setFailures([]);
    try {
      // Give any edit still waiting to autosave time to land first.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const response = await fetch(
        `/api/v1/reports/publish-team?${new URLSearchParams({ classroomId, termId })}`,
        { cache: "no-store" }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not prepare publishing");
      setPreview(result);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const publish = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const response = await fetch("/api/v1/reports/publish-team", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          classroomId,
          termId,
          reports: preview.reports.map(({ id, updatedAt }) => ({ id, updatedAt })),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not publish");
      const outcomes = result.outcomes as Array<{ id: string; ok: boolean; error?: string }>;
      const names = new Map(preview.reports.map((row) => [row.id, row.studentName]));
      const failed = outcomes.filter((row) => !row.ok);
      setFailures(
        failed.map((row) => ({ name: names.get(row.id) ?? "A child", error: row.error ?? "" }))
      );
      setMessage(
        `${outcomes.length - failed.length} report${outcomes.length - failed.length === 1 ? "" : "s"} published to parents.${failed.length ? ` ${failed.length} need attention:` : ""}`
      );
      setPreview(null);
      onPublished();
    } catch (e) {
      setMessage((e as Error).message);
      setPreview(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Publish this class"
      style={{
        ...cardStyle,
        maxWidth: 980,
        margin: "24px auto 48px",
        padding: 20,
        position: "sticky",
        bottom: 12,
        boxShadow: "0 8px 24px rgba(31, 27, 22, 0.12)",
      }}
    >
      <h2 style={{ margin: 0, fontSize: 18 }}>Publish {className}</h2>
      <p style={{ margin: "6px 0 12px", fontSize: 14 }}>
        Publishing sends every unpublished report above ({termTitle}) to the children&apos;s parents
        and emails them. Drafts are approved as you publish; you don&apos;t need to approve them one
        by one first.
      </p>
      {!preview ? (
        <button type="button" style={primary} disabled={busy} onClick={() => void review()}>
          {busy ? "Checking…" : "Publish class…"}
        </button>
      ) : (
        <div role="region" aria-label="Confirm publication">
          <p style={{ margin: "0 0 8px", fontSize: 14 }}>
            <strong>{preview.reports.length}</strong> report
            {preview.reports.length === 1 ? "" : "s"} will be published:{" "}
            {preview.reports
              .map((row) => `${row.studentName} (${STATUS_TEXT[row.status] ?? row.status})`)
              .join(", ") || "none"}
            .
          </p>
          <p style={{ margin: "0 0 12px", fontSize: 13 }}>
            Parents see the reports right away. This can&apos;t be undone here.
          </p>
          {previewOnly ? (
            <p style={{ fontSize: 13 }}>
              Local preview: publishing is turned off. Nothing will be sent.
            </p>
          ) : null}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              style={primary}
              disabled={
                busy || previewOnly || !preview.reports.length || preview.reports.length > 100
              }
              onClick={() => void publish()}
            >
              {busy ? "Publishing…" : `Publish ${preview.reports.length} and notify parents`}
            </button>
            <button type="button" style={button} disabled={busy} onClick={() => setPreview(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <p role="status" style={{ margin: "10px 0 0", fontSize: 14 }}>
        {message}
      </p>
      {failures.length ? (
        <ul style={{ margin: "4px 0 0", fontSize: 14 }}>
          {failures.map((row) => (
            <li key={row.name}>
              {row.name}: {row.error}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
