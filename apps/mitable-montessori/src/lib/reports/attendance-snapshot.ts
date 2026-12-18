import type { SupabaseClient } from "@supabase/supabase-js";
import type { SectionMeta } from "@/lib/report-templates/sections";
import {
  ATTENDANCE_HEADING,
  attendanceAutoHtml,
  attendanceEditedByPerson,
  attendanceHtml,
  withAttendanceSection,
} from "./end-of-term-header";
import { endOfTermHeader } from "./end-of-term-header-server";
import { plainTextToReportParagraphHtml } from "./template-field-payload";

type Section = { id: string; heading: string; paragraphs: { id: string; html: string }[] };

type ReportForAttendance = {
  report_type: string;
  term_id?: string | null;
  student_id: string;
  classroom_id: string;
  sections: Section[] | null;
  section_meta: SectionMeta | null;
};

/** The attendance text the app would write for this report today, or null. */
async function currentAttendanceText(
  db: SupabaseClient,
  report: ReportForAttendance
): Promise<string | null> {
  if (report.report_type !== "major" || !report.term_id) return null;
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
  return header ? header.attendanceText : null;
}

/**
 * Bring an unsent end-of-term report's Attendance section up to date with the attendance
 * marked so far, but only while it still reads exactly what the app last wrote. Once a
 * teacher or admin changes the text (for example to correct days that were never marked),
 * it is theirs and is never refreshed. Also does nothing when the section was removed.
 */
export async function attendanceSnapshot(
  db: SupabaseClient,
  report: ReportForAttendance
): Promise<{ sections: Section[]; section_meta: SectionMeta } | null> {
  if (report.report_type !== "major" || !report.term_id) return null;
  if (attendanceHtml(report.sections) === null) return null;
  if (attendanceEditedByPerson(report.sections, report.section_meta)) return null;
  const text = await currentAttendanceText(db, report);
  if (text === null || plainTextToReportParagraphHtml(text) === attendanceHtml(report.sections))
    return null;
  const next = withAttendanceSection(
    report.sections ?? [],
    report.section_meta ?? {},
    report.term_id,
    text
  );
  return { sections: next.sections, section_meta: next.sectionMeta };
}

/**
 * When an editor saves a report, decide what the app should remember about its Attendance
 * section. The editor shows the refreshed attendance, so a save can carry the app's own
 * up-to-date text back: that is still the app's, so its record moves with it. Any other
 * change is a person's edit, and the record is left behind so the app stops refreshing.
 * Returns new section_meta to save, or null when nothing needs to change.
 */
export async function attendanceMetaAfterSave(
  db: SupabaseClient,
  report: ReportForAttendance,
  incomingSections: Section[]
): Promise<SectionMeta | null> {
  const before = attendanceHtml(report.sections);
  const after = attendanceHtml(incomingSections);
  const auto = attendanceAutoHtml(report.section_meta);
  if (after === null || after === before || auto === null || auto === after) return null;
  // Only a section the app still owned can carry the app's refreshed text.
  if (before !== auto) return null;
  const text = await currentAttendanceText(db, report);
  const html = text === null ? null : plainTextToReportParagraphHtml(text);
  if (html === null || html !== after) return null;
  return {
    ...(report.section_meta ?? {}),
    [ATTENDANCE_HEADING]: { type: "manual_text", autoHtml: html },
  };
}
