import type { SupabaseClient } from "@supabase/supabase-js";
import { ATTENDANCE_HEADING, isGeneratedAttendanceHtml } from "./end-of-term-header";
import { endOfTermHeader } from "./end-of-term-header-server";
import { plainTextToReportParagraphHtml } from "./template-field-payload";

type Section = { id: string; heading: string; paragraphs: { id: string; html: string }[] };

/**
 * Bring an unsent end-of-term report's Attendance section up to date with the attendance
 * marked so far. The section is written when the report is created, so without this it froze
 * at that day's counts while teachers kept marking attendance for the rest of the term.
 * Leaves the section alone when someone rewrote it, and does nothing when the report has no
 * Attendance section (for example, a teacher removed it).
 */
export async function attendanceSnapshot(
  db: SupabaseClient,
  report: {
    report_type: string;
    term_id?: string | null;
    student_id: string;
    classroom_id: string;
    sections: Section[] | null;
  }
): Promise<{ sections: Section[] } | null> {
  if (report.report_type !== "major" || !report.term_id) return null;
  const sections = report.sections ?? [];
  const index = sections.findIndex((section) => section.heading === ATTENDANCE_HEADING);
  if (index < 0) return null;
  const current = sections[index];
  const currentHtml = current.paragraphs.map((p) => p.html).join("<br>");
  if (!isGeneratedAttendanceHtml(currentHtml)) return null;

  const { data: room, error } = await db
    .from("classrooms")
    .select("school_id")
    .eq("id", report.classroom_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!room?.school_id) return null;
  const header = await endOfTermHeader(db, {
    schoolId: room.school_id as string,
    studentId: report.student_id,
    termId: report.term_id,
  });
  if (!header) return null;
  const html = plainTextToReportParagraphHtml(header.attendanceText);
  if (html === currentHtml) return null;
  return {
    sections: sections.map((section, i) =>
      i === index
        ? {
            ...section,
            paragraphs: [{ id: section.paragraphs[0]?.id ?? `${section.id}-value`, html }],
          }
        : section
    ),
  };
}
