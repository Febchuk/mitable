"use client";

import * as React from "react";
import { Check, Loader2 } from "lucide-react";
import type { TermReviewGrade } from "@/lib/reports/term-review";
import { decodeExamGrades, formatDaysAttended } from "@/lib/reports/exam-grades-payload";
import { useDeskSaveRegistry } from "./save-registry";
import type { TermReviewService } from "./desk-service";

type Draft = { ca: string; afl: string; cp: string; comments: string };

const toDraft = (grade: TermReviewGrade): Draft => ({
  ca: grade.caScore == null ? "" : String(grade.caScore),
  afl: grade.aflScore == null ? "" : String(grade.aflScore),
  cp: grade.classParticipationScore == null ? "" : String(grade.classParticipationScore),
  comments: grade.comments ?? "",
});

const sameDraft = (a: Draft, b: Draft) =>
  a.ca === b.ca && a.afl === b.afl && a.cp === b.cp && a.comments === b.comments;

type RowState = "saved" | "saving" | "error";

/** Grades and the overall comment, edited on the report itself. */
export function InlineGrades({
  studentId,
  studentName,
  classroomId,
  termId,
  grades: initialGrades,
  termComment: initialComment,
  service,
  onSaved,
  snapshotHtml,
}: {
  studentId: string;
  studentName: string;
  classroomId: string;
  termId: string;
  grades: TermReviewGrade[];
  termComment: string | null;
  service: TermReviewService;
  onSaved: () => void;
  /** The report's saved results snapshot, for the average and days attended. */
  snapshotHtml?: string;
}) {
  const registry = useDeskSaveRegistry();
  const [grades, setGrades] = React.useState(initialGrades);
  const [drafts, setDrafts] = React.useState<Record<string, Draft>>(() =>
    Object.fromEntries(initialGrades.map((grade) => [grade.id, toDraft(grade)]))
  );
  const [rowState, setRowState] = React.useState<Record<string, RowState>>({});
  const [rowError, setRowError] = React.useState<Record<string, string>>({});
  const [comment, setComment] = React.useState(initialComment ?? "");
  const [commentState, setCommentState] = React.useState<"saved" | "pending" | "saving" | "error">(
    "saved"
  );
  const gradesRef = React.useRef(grades);
  gradesRef.current = grades;
  const draftsRef = React.useRef(drafts);
  draftsRef.current = drafts;
  const commentRef = React.useRef(comment);
  commentRef.current = comment;
  const savedCommentRef = React.useRef(initialComment ?? "");

  const saveRow = React.useCallback(
    async (grade: TermReviewGrade) => {
      const draft = draftsRef.current[grade.id];
      if (!draft) return true;
      if (sameDraft(draft, toDraft(grade))) return true;
      const values = [draft.ca, draft.afl, draft.cp].map((value) => Number(value));
      if (
        [draft.ca, draft.afl, draft.cp].some((value) => value.trim() === "") ||
        values.some(isNaN)
      ) {
        setRowState((all) => ({ ...all, [grade.id]: "error" }));
        setRowError((all) => ({
          ...all,
          [grade.id]: "Enter CA, AFL and class participation scores.",
        }));
        return false;
      }
      setRowState((all) => ({ ...all, [grade.id]: "saving" }));
      try {
        const saved = await service.saveGrade({
          grade,
          expectedUpdatedAt: grade.updatedAt,
          caScore: values[0],
          aflScore: values[1],
          classParticipationScore: values[2],
          comments: draft.comments.trim() || null,
        });
        setGrades((list) => list.map((row) => (row.id === saved.id ? saved : row)));
        setDrafts((all) => ({ ...all, [saved.id]: toDraft(saved) }));
        setRowState((all) => ({ ...all, [saved.id]: "saved" }));
        setRowError((all) => ({ ...all, [saved.id]: "" }));
        onSaved();
        return true;
      } catch (e) {
        setRowState((all) => ({ ...all, [grade.id]: "error" }));
        setRowError((all) => ({ ...all, [grade.id]: (e as Error).message }));
        return false;
      }
    },
    [onSaved, service]
  );

  const saveComment = React.useCallback(async () => {
    const next = commentRef.current.trim();
    if (next === (savedCommentRef.current ?? "").trim()) return true;
    setCommentState("saving");
    try {
      await service.saveTermComment({
        classroomId,
        studentId,
        termId,
        comment: next || null,
      });
      savedCommentRef.current = next;
      setCommentState("saved");
      onSaved();
      return true;
    } catch {
      setCommentState("error");
      return false;
    }
  }, [classroomId, onSaved, service, studentId, termId]);

  const commentTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCommentChange = (value: string) => {
    setComment(value);
    setCommentState("pending");
    if (commentTimer.current) clearTimeout(commentTimer.current);
    commentTimer.current = setTimeout(() => {
      commentTimer.current = null;
      void saveComment();
    }, 700);
  };

  React.useEffect(() => {
    const flush = async () => {
      if (commentTimer.current) {
        clearTimeout(commentTimer.current);
        commentTimer.current = null;
      }
      let ok = true;
      for (const grade of gradesRef.current) {
        const draft = draftsRef.current[grade.id];
        if (draft && !sameDraft(draft, toDraft(grade))) ok = (await saveRow(grade)) && ok;
      }
      ok = (await saveComment()) && ok;
      return ok;
    };
    return registry.register(`grades:${studentId}`, { name: studentName, flush });
  }, [registry, saveComment, saveRow, studentId, studentName]);

  const total = (draft: Draft) =>
    [draft.ca, draft.afl, draft.cp].every((value) => value.trim() !== "")
      ? Math.round((Number(draft.ca) + Number(draft.afl) + Number(draft.cp)) * 100) / 100
      : null;

  const summary = snapshotHtml ? decodeExamGrades(snapshotHtml) : null;
  const daysAttended = formatDaysAttended(summary?.attendance);

  return (
    <div className="trs-grades">
      {!grades.length ? (
        <p className="trs-grades-empty">No grades recorded for this term yet.</p>
      ) : (
        <>
          <table className="trs-grades-table">
            <thead>
              <tr>
                <th scope="col">Subject</th>
                <th scope="col">CA /40</th>
                <th scope="col">AFL /40</th>
                <th scope="col">Class part. /20</th>
                <th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              {grades.map((grade) => {
                const draft = drafts[grade.id] ?? toDraft(grade);
                const set =
                  (key: keyof Draft) =>
                  (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                    setDrafts((all) => ({
                      ...all,
                      [grade.id]: { ...draft, [key]: event.target.value },
                    }));
                const commit = () => void saveRow(grade);
                return (
                  <tr key={grade.id}>
                    <th scope="row">
                      <span className="trs-grade-subject">{grade.subject}</span>
                      <span className="trs-grade-assessment">{grade.assessmentName}</span>
                      <input
                        className="trs-grade-note"
                        aria-label={`${grade.subject} teacher comment`}
                        placeholder="Teacher comment"
                        value={draft.comments}
                        onChange={set("comments")}
                        onBlur={() => void saveRow(grade)}
                      />
                    </th>
                    {(["ca", "afl", "cp"] as const).map((key) => (
                      <td key={key}>
                        <input
                          className="trs-grade-score"
                          aria-label={`${grade.subject} ${key === "ca" ? "CA" : key === "afl" ? "AFL" : "class participation"}`}
                          inputMode="decimal"
                          value={draft[key]}
                          onChange={set(key)}
                          onBlur={commit}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") event.currentTarget.blur();
                          }}
                        />
                      </td>
                    ))}
                    <td className="trs-grade-total">{total(draft) ?? grade.percentage}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="trs-grade-state" role="status">
            {(() => {
              const errored = Object.entries(rowState).find(([, value]) => value === "error");
              if (errored) {
                return `${rowError[errored[0]] || "Could not save this score. Try again."}`;
              }
              if (Object.values(rowState).includes("saving")) return "Saving scores…";
              return "Scores save when you leave each box.";
            })()}
          </p>
        </>
      )}

      {summary || daysAttended ? (
        <p className="trs-grade-summary">
          {summary ? <span>Overall average: {summary.averagePercentage}%</span> : null}
          {daysAttended ? <span>Days attended: {daysAttended}</span> : null}
        </p>
      ) : null}

      <label className="trs-overall-comment">
        <span>Overall comment</span>
        <textarea
          rows={3}
          value={comment}
          placeholder="Shown with the results table"
          onChange={(event) => onCommentChange(event.target.value)}
          onBlur={() => void saveComment()}
        />
      </label>
      <p className="trs-grade-state" role="status">
        {commentState === "saving" || commentState === "pending" ? (
          <>
            <Loader2 size={12} className="trs-spin" /> Saving comment…
          </>
        ) : commentState === "error" ? (
          "Comment not saved. Try again."
        ) : comment.trim() ? (
          <>
            <Check size={12} /> Comment saved
          </>
        ) : null}
      </p>
    </div>
  );
}
