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

/** Put (or replace) the Attendance section at the top of an end-of-term report. */
export function withAttendanceSection<S extends Section>(
  sections: S[],
  sectionMeta: SectionMeta,
  termId: string,
  text: string
): { sections: S[]; sectionMeta: SectionMeta } {
  const section = {
    id: `s-attendance-${termId}`,
    heading: ATTENDANCE_HEADING,
    paragraphs: [{ id: `p-attendance-${termId}`, html: plainTextToReportParagraphHtml(text) }],
  } as S;
  const existing = sections.findIndex((s) => s.heading === ATTENDANCE_HEADING);
  const next =
    existing >= 0
      ? sections.map((s, i) => (i === existing ? { ...s, paragraphs: section.paragraphs } : s))
      : [section, ...sections];
  // Written text the head of learning can correct before publishing; the writing
  // assistant leaves manual_text sections alone when it redrafts a report.
  return {
    sections: next,
    sectionMeta: { ...sectionMeta, [ATTENDANCE_HEADING]: { type: "manual_text" } },
  };
}

const GENERATED_ATTENDANCE_LINE =
  /^(?:(?:Present|Absent): \d+ days?|School days this term: \d+|Half days \(counted as present\): \d+)$/;

/**
 * True when an Attendance section still holds the text the app wrote (only the standard
 * Present / Absent / School days / Half days lines). Text a person rewrote is left alone.
 */
export function isGeneratedAttendanceHtml(html: string): boolean {
  const lines = html
    .split(/<br\s*\/?>|<\/p>|\n/i)
    .map((line) =>
      line
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/g, " ")
        .trim()
    )
    .filter(Boolean);
  return lines.length > 0 && lines.every((line) => GENERATED_ATTENDANCE_LINE.test(line));
}
