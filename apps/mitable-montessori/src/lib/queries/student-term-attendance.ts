import type { ExamGradeAttendance } from "@/lib/reports/exam-grades-payload";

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
