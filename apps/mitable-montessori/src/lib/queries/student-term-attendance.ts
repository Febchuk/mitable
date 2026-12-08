import type { ExamGradeAttendance } from "@/lib/reports/exam-grades-payload";
import { getSchoolTerm } from "@/lib/queries/school-terms";
import { createAdminClient } from "@/utils/supabase/admin";

type AttendanceRow = { status: string; half_day?: boolean | null };

export function countTermAttendance(rows: AttendanceRow[]): ExamGradeAttendance {
  let daysPresent = 0;
  let daysAbsent = 0;
  let halfDays = 0;
  for (const row of rows) {
    if (row.status === "present") {
      daysPresent++;
      if (row.half_day) halfDays++;
    } else if (row.status === "absent") {
      daysAbsent++;
    }
  }
  return { daysPresent, daysAbsent, halfDays };
}

/**
 * Days a student was marked present or absent between the term's start and end dates. Attendance
 * is one record per student per day, so a classroom move mid-term is still counted once a day.
 * Uses the service client, like the exam grade lookup beside it: the caller has already loaded
 * the report, which scopes the student and term.
 */
export async function getStudentTermAttendance(args: {
  schoolId: string;
  studentId: string;
  termId: string;
}): Promise<ExamGradeAttendance | null> {
  const db = createAdminClient();
  const term = await getSchoolTerm(db, args.schoolId, args.termId);
  if (!term) return null;
  const { data, error } = await db
    .from("attendance_records")
    .select("status, half_day")
    .eq("student_id", args.studentId)
    .gte("attendance_date", term.startDate)
    .lte("attendance_date", term.endDate);
  if (error) throw new Error(error.message);
  return countTermAttendance((data ?? []) as AttendanceRow[]);
}
