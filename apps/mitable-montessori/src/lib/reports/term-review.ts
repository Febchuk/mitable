import type { SupabaseClient } from "@supabase/supabase-js";
import { isElementaryClassroomCode } from "@/lib/app/active-classroom";
import { getReport, type ReportDetail } from "@/lib/queries/reports";
import { getSchoolTerm, type SchoolTerm } from "@/lib/queries/school-terms";
import { endOfTermReportTitle } from "./end-of-term-header";

/**
 * The head of learning's end-of-term review desk: one class and term, child after child,
 * every unsent report editable, then publish the class together.
 */

export { termReviewScopeSchema, UNSENT_STATUSES } from "./term-review-shared";

export type TermReviewGrade = {
  id: string;
  subject: string;
  assessmentName: string;
  caScore: number | null;
  aflScore: number | null;
  classParticipationScore: number | null;
  percentage: number;
  comments: string | null;
  updatedAt: string;
};

export type TermReviewChild = {
  studentId: string;
  studentName: string;
  report: ReportDetail | null;
  /** Other end-of-term reports for this child and term, oldest first (rare duplicates). */
  otherReportIds: string[];
  grades: TermReviewGrade[] | null;
  termComment: string | null;
};

export type TermReviewClass = {
  classroom: { id: string; name: string; elementary: boolean };
  term: SchoolTerm & { reportTitle: string };
  children: TermReviewChild[];
};

type Scope = { userId: string; schoolId: string };

/** Admin check plus class and term in the admin's school. Null when any check fails. */
export async function loadTermReviewScope(
  db: SupabaseClient,
  user: Scope,
  classroomId: string,
  termId: string
) {
  const [actor, classroom, term] = await Promise.all([
    db.from("users").select("role, status, school_id").eq("id", user.userId).maybeSingle(),
    db
      .from("classrooms")
      .select("id, name, code")
      .eq("id", classroomId)
      .eq("school_id", user.schoolId)
      .maybeSingle(),
    getSchoolTerm(db, user.schoolId, termId),
  ]);
  if (
    actor.error ||
    actor.data?.role !== "admin" ||
    actor.data?.status !== "active" ||
    actor.data.school_id !== user.schoolId ||
    classroom.error ||
    !classroom.data ||
    !term
  )
    return null;
  return {
    classroom: {
      id: classroom.data.id as string,
      name: (classroom.data.name as string) ?? "Classroom",
      elementary: isElementaryClassroomCode(classroom.data.code as string | null),
    },
    term,
  };
}

type ReportRow = { id: string; student_id: string; status: string; updated_at: string };

/** Latest end-of-term report per child in this class and term. */
export function pickLatestReportPerStudent(rows: ReportRow[]) {
  const byStudent = new Map<string, ReportRow[]>();
  for (const row of rows) {
    byStudent.set(row.student_id, [...(byStudent.get(row.student_id) ?? []), row]);
  }
  return new Map(
    [...byStudent].map(([studentId, list]) => {
      const sorted = [...list].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return [studentId, { latest: sorted[0], others: sorted.slice(1).map((row) => row.id) }];
    })
  );
}

export async function listClassTermReports(
  db: SupabaseClient,
  schoolId: string,
  classroomId: string,
  termId: string
): Promise<ReportRow[]> {
  const { data, error } = await db
    .from("reports")
    .select("id, student_id, status, updated_at, students!inner(school_id)")
    .eq("classroom_id", classroomId)
    .eq("term_id", termId)
    .eq("report_type", "major")
    .eq("students.school_id", schoolId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: row.id as string,
    student_id: row.student_id as string,
    status: row.status as string,
    updated_at: row.updated_at as string,
  }));
}

export async function loadTermReviewClass(
  db: SupabaseClient,
  user: Scope,
  classroomId: string,
  termId: string
): Promise<TermReviewClass | null> {
  const scope = await loadTermReviewScope(db, user, classroomId, termId);
  if (!scope) return null;
  const [enrollments, reportRows, grades, comments] = await Promise.all([
    db
      .from("student_classroom_enrollments")
      .select("students!inner(id, first_name, last_name, preferred_name, school_id)")
      .eq("classroom_id", classroomId)
      .is("end_date", null)
      .eq("students.school_id", user.schoolId),
    listClassTermReports(db, user.schoolId, classroomId, termId),
    scope.classroom.elementary
      ? db
          .from("elementary_exam_grades")
          .select(
            "id, student_id, subject, assessment_name, percentage, ca_score, class_participation_score, afl_score, comments, updated_at"
          )
          .eq("school_id", user.schoolId)
          .eq("classroom_id", classroomId)
          .eq("term_id", termId)
          .order("subject")
      : Promise.resolve({ data: [], error: null }),
    scope.classroom.elementary
      ? db
          .from("elementary_term_grade_comments")
          .select("student_id, comment")
          .eq("school_id", user.schoolId)
          .eq("classroom_id", classroomId)
          .eq("term_id", termId)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (enrollments.error) throw new Error(enrollments.error.message);
  if (grades.error) throw new Error(grades.error.message);

  type StudentRow = {
    id: string;
    first_name: string | null;
    last_name: string | null;
    preferred_name: string | null;
  };
  const students = new Map<string, string>();
  for (const raw of enrollments.data ?? []) {
    const value = (raw as unknown as { students: StudentRow | StudentRow[] }).students;
    const student = Array.isArray(value) ? value[0] : value;
    if (!student) continue;
    const first = student.preferred_name || student.first_name || "Student";
    students.set(student.id, `${first} ${student.last_name ?? ""}`.trim());
  }
  const latest = pickLatestReportPerStudent(reportRows);
  // Children who left the class but still have a report this term stay reviewable.
  for (const studentId of latest.keys()) if (!students.has(studentId)) students.set(studentId, "");

  const children = await Promise.all(
    [...students].map(async ([studentId, name]): Promise<TermReviewChild> => {
      const picked = latest.get(studentId);
      const report = picked ? await getReport(picked.latest.id) : null;
      const studentGrades = scope.classroom.elementary
        ? (grades.data ?? [])
            .filter((row) => row.student_id === studentId)
            .map((row) => ({
              id: row.id as string,
              subject: row.subject as string,
              assessmentName: row.assessment_name as string,
              caScore: row.ca_score == null ? null : Number(row.ca_score),
              aflScore: row.afl_score == null ? null : Number(row.afl_score),
              classParticipationScore:
                row.class_participation_score == null
                  ? null
                  : Number(row.class_participation_score),
              percentage: Number(row.percentage),
              comments: (row.comments as string | null) ?? null,
              updatedAt: row.updated_at as string,
            }))
        : null;
      const comment = comments.error
        ? null
        : ((comments.data ?? []).find((row) => row.student_id === studentId)?.comment as
            | string
            | undefined);
      return {
        studentId,
        studentName: name || report?.studentName || "Student",
        report,
        otherReportIds: picked?.others ?? [],
        grades: studentGrades,
        termComment: comment?.trim() || null,
      };
    })
  );
  children.sort((a, b) => a.studentName.localeCompare(b.studentName));
  return {
    classroom: scope.classroom,
    term: { ...scope.term, reportTitle: endOfTermReportTitle(scope.term) },
    children,
  };
}
