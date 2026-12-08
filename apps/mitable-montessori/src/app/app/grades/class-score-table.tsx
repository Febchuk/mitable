"use client";

import * as React from "react";
import { FilterSelect, cardStyle } from "@/components/montessori/page-header";
import type {
  ElementaryExamGrade,
  ElementaryGradesPageData,
} from "@/lib/queries/elementary-grades";
import { defaultSchoolTermId } from "@/lib/queries/school-terms";
import {
  parseScores,
  scoreColumns,
  scoreDraft,
  type ScoreDraft,
} from "@/lib/grades/class-score-entry";

export function ClassScoreTable({
  initialData,
  grades,
  onSaved,
  onDirtyChange,
  onSavingChange,
}: {
  initialData: ElementaryGradesPageData;
  grades: ElementaryExamGrade[];
  onSaved: (grade: ElementaryExamGrade) => void;
  onDirtyChange: (dirty: boolean) => void;
  onSavingChange?: (saving: boolean) => void;
}) {
  const [classroomId, setClassroomId] = React.useState(initialData.classrooms[0]?.id ?? "");
  const [termId, setTermId] = React.useState(defaultSchoolTermId(initialData.terms) ?? "");
  const [subject, setSubject] = React.useState("");
  const [assessmentName, setAssessmentName] = React.useState("End-of-term exam");
  const [drafts, setDrafts] = React.useState<Record<string, ScoreDraft>>({});
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const dirty = Object.keys(drafts).length > 0;
  const students = initialData.students.filter((student) => student.classroomId === classroomId);
  const subjects = [
    ...new Set([
      ...initialData.subjects
        .filter((item) => item.classroomId === classroomId)
        .map((item) => item.name),
      ...grades
        .filter((item) => item.classroomId === classroomId && item.termId === termId)
        .map((item) => item.subject),
    ]),
  ];
  const assessments = [
    ...new Set([
      "End-of-term exam",
      ...grades
        .filter(
          (item) =>
            item.classroomId === classroomId && item.termId === termId && item.subject === subject
        )
        .map((item) => item.assessmentName),
    ]),
  ];
  const currentGrade = (studentId: string) =>
    grades.find(
      (item) =>
        item.classroomId === classroomId &&
        item.termId === termId &&
        item.subject === subject &&
        item.assessmentName === assessmentName &&
        item.studentId === studentId
    );

  React.useEffect(() => {
    onDirtyChange(dirty || saving);
  }, [dirty, saving, onDirtyChange]);
  React.useEffect(() => {
    onSavingChange?.(saving);
  }, [saving, onSavingChange]);
  React.useEffect(() => {
    if (!dirty && !saving) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const navigate = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest("a[href]")) return;
      if (saving || !window.confirm("Discard unsaved scores?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", navigate, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", navigate, true);
    };
  }, [dirty, saving]);

  function changeScope(change: () => void) {
    if (saving || (dirty && !window.confirm("Discard unsaved scores?"))) return;
    setDrafts({});
    setErrors({});
    setMessage("");
    change();
  }

  async function save() {
    if (saving) return;
    const validationErrors: Record<string, string> = {};
    for (const [id, draft] of Object.entries(drafts)) {
      try {
        parseScores(draft);
      } catch (error) {
        validationErrors[id] = (error as Error).message;
      }
    }
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length) {
      setMessage("Complete all three scores for each edited student. Blank is not zero.");
      return;
    }
    setSaving(true);
    setMessage("");
    let saved = 0;
    const failed: Record<string, string> = {};
    for (const [studentId, draft] of Object.entries(drafts)) {
      try {
        const existing = currentGrade(studentId);
        const response = await fetch("/api/v1/elementary-grades", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: existing?.id,
            expectedUpdatedAt: existing?.updatedAt,
            createOnly: !existing,
            classroomId,
            termId,
            studentId,
            subject,
            assessmentName,
            ...parseScores(draft),
          }),
        });
        const payload = await response.json();
        if (!response.ok || !payload.grade)
          throw new Error(payload.error || "Could not save scores");
        onSaved(payload.grade);
        setDrafts((current) => {
          const next = { ...current };
          delete next[studentId];
          return next;
        });
        saved++;
      } catch (error) {
        failed[studentId] = error instanceof Error ? error.message : "Could not save scores";
      }
    }
    setErrors(failed);
    setMessage(
      `${saved} student(s) saved.${Object.keys(failed).length ? " Unsaved rows are marked below; retry Save scores." : " No reports were published."}`
    );
    setSaving(false);
  }

  return (
    <section style={{ ...cardStyle, padding: 20 }}>
      <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>Class scores</h2>
      <p style={{ margin: "0 0 18px" }}>
        Choose a class and subject to enter scores for every student. Saving scores does not send
        results to parents.
      </p>
      <fieldset disabled={saving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 18 }}>
          <FilterSelect
            label="Classroom"
            value={classroomId}
            onChange={(value) =>
              changeScope(() => {
                setClassroomId(value);
                setSubject("");
              })
            }
            options={initialData.classrooms.map((item) => ({ value: item.id, label: item.name }))}
          />
          <FilterSelect
            label="Term"
            value={termId}
            onChange={(value) => changeScope(() => setTermId(value))}
            options={initialData.terms.map((item) => ({ value: item.id, label: item.name }))}
          />
          <FilterSelect
            label="Subject"
            value={subject}
            onChange={(value) =>
              changeScope(() => {
                setSubject(value);
                setAssessmentName("End-of-term exam");
              })
            }
            options={[
              { value: "", label: "Select a subject" },
              ...subjects.map((value) => ({ value, label: value })),
            ]}
          />
          <FilterSelect
            label="Assessment"
            value={assessmentName}
            onChange={(value) => changeScope(() => setAssessmentName(value))}
            options={assessments.map((value) => ({ value, label: value }))}
          />
        </div>
        {!termId ? (
          <p>Add a school term before recording grades.</p>
        ) : !subject ? (
          <p>Select a subject to begin.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr>
                  <th style={{ padding: 10 }}>Student</th>
                  {scoreColumns.map((column) => (
                    <th key={column.key} style={{ padding: 10 }}>
                      {column.label} / {column.max}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {students.map((student, row) => {
                  const grade = currentGrade(student.id);
                  const draft = drafts[student.id] ?? scoreDraft(grade);
                  return (
                    <tr key={student.id}>
                      <th scope="row" style={{ padding: 10, minWidth: 180 }}>
                        {student.name}
                        {grade && grade.caScore == null && !drafts[student.id] && (
                          <small style={{ display: "block" }}>
                            Saved total: {grade.percentage}%. Enter all components to replace.
                          </small>
                        )}
                        {errors[student.id] && (
                          <small
                            role="alert"
                            style={{ display: "block", color: "var(--color-terracotta)" }}
                          >
                            {errors[student.id]}
                          </small>
                        )}
                      </th>
                      {scoreColumns.map((column, col) => (
                        <td key={column.key} style={{ padding: 10 }}>
                          <input
                            type="number"
                            min={0}
                            max={column.max}
                            step="0.01"
                            aria-label={`${student.name} ${column.label}`}
                            aria-invalid={!!errors[student.id]}
                            data-score-cell={`${row}-${col}`}
                            value={draft[column.key]}
                            onChange={(event) => {
                              const next = { ...draft, [column.key]: event.target.value };
                              setDrafts((current) => {
                                const result = { ...current, [student.id]: next };
                                if (JSON.stringify(next) === JSON.stringify(scoreDraft(grade)))
                                  delete result[student.id];
                                return result;
                              });
                              setMessage("");
                            }}
                            onKeyDown={(event) => {
                              if (!["Enter", "ArrowDown", "ArrowUp"].includes(event.key)) return;
                              event.preventDefault();
                              const next =
                                row +
                                (event.key === "ArrowUp" ||
                                (event.key === "Enter" && event.shiftKey)
                                  ? -1
                                  : 1);
                              const input = event.currentTarget
                                .closest("table")
                                ?.querySelector<HTMLInputElement>(
                                  `[data-score-cell="${next}-${col}"]`
                                );
                              input?.focus();
                              input?.select();
                            }}
                            style={{
                              width: "100%",
                              minWidth: 85,
                              padding: 10,
                              border: "1px solid var(--color-border)",
                              borderRadius: 8,
                              background: "var(--color-surface)",
                              color: "var(--color-ink)",
                            }}
                          />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!students.length && <p>No students are enrolled in this class.</p>}
          </div>
        )}
      </fieldset>
      <p style={{ fontSize: 13 }}>
        Tab moves across scores. Enter and ↑/↓ move between students. Blank means not entered; use 0
        for zero.
      </p>
      <button
        type="button"
        disabled={!dirty || saving || !subject || !termId}
        onClick={() => void save()}
        style={{
          padding: "10px 16px",
          borderRadius: 8,
          border: 0,
          background: "var(--color-terracotta)",
          color: "white",
        }}
      >
        {saving
          ? "Saving…"
          : `Save scores${dirty ? ` (${Object.keys(drafts).length} students)` : ""}`}
      </button>
      <p role="status">{message || (dirty ? "Unsaved changes" : "")}</p>
    </section>
  );
}
