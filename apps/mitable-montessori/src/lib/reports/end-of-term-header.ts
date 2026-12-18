import type { SectionMeta } from "@/lib/report-templates/sections";
import type { ExamGradeAttendance } from "./exam-grades-payload";
import { plainTextToReportParagraphHtml } from "./template-field-payload";

type Section = { id: string; heading: string; paragraphs: { id: string; html: string }[] };

export const ATTENDANCE_HEADING = "Attendance";

/**
 * Title for an end-of-term report, e.g.
 * "End of Term Report · Session 2026/2027 · Term I".
 * The session is left out until an admin sets it under Admin → Terms.
 */
export function endOfTermReportTitle(term: { name: string; session?: string | null }): string {
  const parts = ["End of Term Report"];
  const session = term.session?.trim();
  if (session) parts.push(`Session ${session}`);
  const name = term.name.trim();
  if (name) parts.push(name);
  return parts.join(" · ");
}

/**
 * Present and absent days for a term. When the school has set the number of school days,
 * absent days are the school days the child was not marked present, so the two always add up
 * to the school days. Without it, both come from the attendance marks alone.
 */
export function termAttendanceTotals(
  marked: ExamGradeAttendance,
  schoolDays: number | null | undefined
): { present: number; absent: number; schoolDays: number | null; halfDays: number } {
  if (schoolDays && schoolDays > 0) {
    const present = Math.min(marked.daysPresent, schoolDays);
    return { present, absent: schoolDays - present, schoolDays, halfDays: marked.halfDays };
  }
  return {
    present: marked.daysPresent,
    absent: marked.daysAbsent,
    schoolDays: null,
    halfDays: marked.halfDays,
  };
}

const days = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

export function attendanceSectionText(totals: ReturnType<typeof termAttendanceTotals>): string {
  const lines = [`Present: ${days(totals.present)}`, `Absent: ${days(totals.absent)}`];
  if (totals.schoolDays) lines.push(`School days this term: ${totals.schoolDays}`);
  if (totals.halfDays > 0) lines.push(`Half days (counted as present): ${totals.halfDays}`);
  return lines.join("\n");
}

/** The attendance text the app last wrote into this report, if it wrote one. */
export function attendanceAutoHtml(sectionMeta: SectionMeta | null | undefined): string | null {
  const meta = sectionMeta?.[ATTENDANCE_HEADING];
  return meta?.type === "manual_text" && typeof meta.autoHtml === "string" ? meta.autoHtml : null;
}

/** The Attendance section's text as one string, for comparing with `autoHtml`. */
export function attendanceHtml(sections: Section[] | null | undefined): string | null {
  const section = (sections ?? []).find((s) => s.heading === ATTENDANCE_HEADING);
  return section ? section.paragraphs.map((p) => p.html).join("<br>") : null;
}

/**
 * True when a person has changed the Attendance section since the app wrote it, or the
 * app never recorded what it wrote (reports made before this was tracked). Those are left
 * alone: a teacher's corrected numbers win over the attendance marks.
 */
export function attendanceEditedByPerson(
  sections: Section[] | null | undefined,
  sectionMeta: SectionMeta | null | undefined
): boolean {
  const current = attendanceHtml(sections);
  if (current === null) return false;
  return attendanceAutoHtml(sectionMeta) !== current;
}

/**
 * Put (or replace) the Attendance section at the top of an end-of-term report, and
 * remember the text so later refreshes can tell it apart from a person's edit.
 * With `keepEdits`, a section a person has changed is returned untouched (`kept: true`).
 */
export function withAttendanceSection<S extends Section>(
  sections: S[],
  sectionMeta: SectionMeta,
  termId: string,
  text: string,
  options: { keepEdits?: boolean } = {}
): { sections: S[]; sectionMeta: SectionMeta; kept: boolean } {
  if (options.keepEdits && attendanceEditedByPerson(sections, sectionMeta)) {
    return { sections, sectionMeta, kept: true };
  }
  const html = plainTextToReportParagraphHtml(text);
  const section = {
    id: `s-attendance-${termId}`,
    heading: ATTENDANCE_HEADING,
    paragraphs: [{ id: `p-attendance-${termId}`, html }],
  } as S;
  const existing = sections.findIndex((s) => s.heading === ATTENDANCE_HEADING);
  const next =
    existing >= 0
      ? sections.map((s, i) =>
          i === existing
            ? { ...s, paragraphs: [{ id: s.paragraphs[0]?.id ?? section.paragraphs[0].id, html }] }
            : s
        )
      : [section, ...sections];
  // Written text the head of learning can correct before publishing; the writing
  // assistant leaves manual_text sections alone when it redrafts a report.
  return {
    sections: next,
    sectionMeta: { ...sectionMeta, [ATTENDANCE_HEADING]: { type: "manual_text", autoHtml: html } },
    kept: false,
  };
}
