import type { SupabaseClient } from "@supabase/supabase-js";
import { getSchoolTerm } from "@/lib/queries/school-terms";
import { countTermAttendance } from "@/lib/queries/student-term-attendance";
import {
  attendanceSectionText,
  endOfTermReportTitle,
  termAttendanceTotals,
} from "./end-of-term-header";

/** Title and attendance text for one child's end-of-term report in a term. */
export async function endOfTermHeader(
  db: SupabaseClient,
  args: { schoolId: string; studentId: string; termId: string }
): Promise<{ title: string; attendanceText: string } | null> {
  const term = await getSchoolTerm(db, args.schoolId, args.termId);
  if (!term) return null;
  const { data, error } = await db
    .from("attendance_records")
    .select("status, half_day")
    .eq("student_id", args.studentId)
    .gte("attendance_date", term.startDate)
    .lte("attendance_date", term.endDate);
  if (error) throw new Error(error.message);
  const marked = countTermAttendance(
    (data ?? []) as Array<{ status: string; half_day?: boolean | null }>
  );
  return {
    title: endOfTermReportTitle(term),
    attendanceText: attendanceSectionText(termAttendanceTotals(marked, term.schoolDays)),
  };
}
