"use client";

import * as React from "react";
import { FilterSelect, PageHeader, cardStyle } from "@/components/montessori/page-header";
import { ALL_SUBJECTS, buildAdminGradeReview } from "@/lib/grades/admin-grade-review";
import type { ElementaryGradesPageData } from "@/lib/queries/elementary-grades";
import { defaultSchoolTermId } from "@/lib/queries/school-terms";

const cell: React.CSSProperties = {
  padding: "10px 12px",
  borderTop: "1px solid var(--color-border)",
  verticalAlign: "top",
  fontSize: 14,
};
const headCell: React.CSSProperties = {
  padding: "10px 12px",
  textAlign: "left",
  fontSize: 12,
  fontWeight: 600,
  color: "var(--color-ink-secondary)",
  background: "var(--color-muted)",
  whiteSpace: "nowrap",
};
const muted: React.CSSProperties = { color: "var(--color-ink-muted)" };

function formatUpdated(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function AdminGradesClient({
  initialData,
}: {
  initialData: ElementaryGradesPageData | null;
}) {
  const [classroomId, setClassroomId] = React.useState(initialData?.classrooms[0]?.id ?? "");
  const [termId, setTermId] = React.useState(
    () => (initialData && defaultSchoolTermId(initialData.terms)) ?? ""
  );
  const [subject, setSubject] = React.useState(ALL_SUBJECTS);

  const header = (
    <PageHeader
      overline="Elementary"
      title="Grades"
      subtitle="See what teachers have entered for each class or team: CA, AFL, class participation, totals and comments. This view is read-only."
    />
  );

  if (!initialData) {
    return (
      <div>
        {header}
        <div style={{ padding: 24, maxWidth: 1120, margin: "0 auto", ...muted }}>
          There are no active Lower or Upper Elementary classrooms in this school yet.
        </div>
      </div>
    );
  }

  const review = buildAdminGradeReview(initialData, { classroomId, termId, subject });
  const showSubjectColumn = subject === ALL_SUBJECTS;
  const subjectLabel = showSubjectColumn ? "any subject" : subject;

  return (
    <div>
      {header}
      <div style={{ padding: 24, maxWidth: 1120, margin: "0 auto" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 18 }}>
          <FilterSelect
            label="Class / team"
            value={classroomId}
            onChange={(value) => {
              setClassroomId(value);
              setSubject(ALL_SUBJECTS);
            }}
            options={initialData.classrooms.map((room) => ({ value: room.id, label: room.name }))}
          />
          <FilterSelect
            label="Term"
            value={termId}
            onChange={setTermId}
            options={initialData.terms.map((term) => ({ value: term.id, label: term.name }))}
          />
          <FilterSelect
            label="Subject"
            value={subject}
            onChange={setSubject}
            options={[
              { value: ALL_SUBJECTS, label: "All subjects" },
              ...review.subjects.map((name) => ({ value: name, label: name })),
            ]}
          />
        </div>

        <p style={{ margin: "0 0 12px", fontSize: 14 }} aria-live="polite">
          <strong>
            {review.studentsWithScores} of {review.rows.length}
          </strong>{" "}
          students have scores entered for {subjectLabel}.
          {review.lastUpdatedAt ? (
            <span style={muted}> Last change {formatUpdated(review.lastUpdatedAt)}.</span>
          ) : null}
        </p>

        <div style={{ ...cardStyle, overflowX: "auto" }} role="region" aria-label="Entered grades">
          <table style={{ width: "100%", minWidth: 760, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={headCell}>Student</th>
                {showSubjectColumn ? <th style={headCell}>Subject</th> : null}
                <th style={headCell}>CA /40</th>
                <th style={headCell}>AFL /40</th>
                <th style={headCell}>Class participation /20</th>
                <th style={headCell}>Total /100</th>
                <th style={headCell}>Teacher comment</th>
              </tr>
            </thead>
            <tbody>
              {review.rows.length === 0 ? (
                <tr>
                  <td style={{ ...cell, ...muted }} colSpan={showSubjectColumn ? 7 : 6}>
                    No students are enrolled in this class.
                  </td>
                </tr>
              ) : null}
              {review.rows.flatMap((row) =>
                row.grades.length === 0
                  ? [
                      <tr key={row.studentId}>
                        <th scope="row" style={{ ...cell, textAlign: "left", fontWeight: 500 }}>
                          {row.studentName}
                        </th>
                        <td style={{ ...cell, ...muted }} colSpan={showSubjectColumn ? 6 : 5}>
                          Not entered yet
                        </td>
                      </tr>,
                    ]
                  : row.grades.map((grade, index) => (
                      <tr key={grade.id}>
                        {index === 0 ? (
                          <th
                            scope="row"
                            rowSpan={row.grades.length}
                            style={{ ...cell, textAlign: "left", fontWeight: 500 }}
                          >
                            {row.studentName}
                          </th>
                        ) : null}
                        {showSubjectColumn ? (
                          <td style={cell}>
                            {grade.subject}
                            <span style={{ display: "block", fontSize: 12, ...muted }}>
                              {grade.assessmentName}
                            </span>
                          </td>
                        ) : null}
                        <td style={cell}>{grade.caScore ?? "—"}</td>
                        <td style={cell}>{grade.aflScore ?? "—"}</td>
                        <td style={cell}>{grade.classParticipationScore ?? "—"}</td>
                        <td style={{ ...cell, fontWeight: 600 }}>{grade.percentage}</td>
                        <td style={{ ...cell, whiteSpace: "pre-wrap" }}>
                          {grade.comments?.trim() || <span style={muted}>—</span>}
                        </td>
                      </tr>
                    ))
              )}
            </tbody>
          </table>
        </div>

        <h2 style={{ fontSize: 16, fontWeight: 600, margin: "28px 0 12px" }}>
          End-of-term comments and overall grade
        </h2>
        <div style={{ ...cardStyle, overflowX: "auto" }} role="region" aria-label="Term comments">
          <table style={{ width: "100%", minWidth: 560, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={headCell}>Student</th>
                <th style={headCell}>Overall grade</th>
                <th style={headCell}>Overall term comment</th>
              </tr>
            </thead>
            <tbody>
              {review.rows.map((row) => (
                <tr key={row.studentId}>
                  <th scope="row" style={{ ...cell, textAlign: "left", fontWeight: 500 }}>
                    {row.studentName}
                  </th>
                  <td style={cell}>{row.overallGradeLabel ?? <span style={muted}>—</span>}</td>
                  <td style={{ ...cell, whiteSpace: "pre-wrap" }}>
                    {row.termComment ?? <span style={muted}>Not written yet</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
