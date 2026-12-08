import { averageScore, overallLetterGrade, type GradingScale } from "@/lib/grades/grading-scale";
import { getSchoolGradingScale } from "@/lib/queries/grading-scale";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  getCurrentUserContext,
  isElementaryClassroomCode,
  listTeacherClassroomsForCurrentUser,
} from "@/lib/app/active-classroom";
import { listSchoolTerms, type SchoolTerm } from "@/lib/queries/school-terms";

export type ElementaryGradeStudent = {
  id: string;
  classroomId: string;
  name: string;
};

export type ElementaryExamGrade = {
  id: string;
  classroomId: string;
  studentId: string;
  termId: string;
  subject: string;
  assessmentName: string;
  percentage: number;
  caScore?: number | null;
  classParticipationScore?: number | null;
  aflScore?: number | null;
  gradeLabel: string;
  comments: string | null;
  updatedAt: string;
};

export type ElementaryTermGradeComment = {
  classroomId: string;
  studentId: string;
  termId: string;
  comment: string;
  overallGradeLabel?: string | null;
};

export type ElementaryGradesPageData = {
  classrooms: Array<{ id: string; name: string }>;
  terms: SchoolTerm[];
  students: ElementaryGradeStudent[];
  grades: ElementaryExamGrade[];
  termComments: ElementaryTermGradeComment[];
  subjects: Array<{ classroomId: string; name: string }>;
  gradingScale: GradingScale | null;
};

async function listSchoolElementaryClassrooms(
  admin: ReturnType<typeof createAdminClient>,
  schoolId: string
): Promise<Array<{ id: string; name: string }>> {
  const { data, error } = await admin
    .from("classrooms")
    .select("id, name, code")
    .eq("school_id", schoolId)
    .eq("status", "active")
    .order("name");
  if (error) throw new Error(error.message);
  return (data ?? [])
    .filter((room) => isElementaryClassroomCode(room.code as string | null))
    .map((room) => ({ id: room.id as string, name: room.name as string }));
}

function isMissingTermCommentsTable(error: { code?: string; message?: string } | null): boolean {
  return (
    error?.code === "PGRST205" ||
    error?.message?.includes("public.elementary_term_grade_comments") === true
  );
}

/**
 * Teachers get their own elementary classrooms. Admins get every active elementary classroom in
 * their school, read-only, so leadership can see what teachers have entered per class or team.
 */
export async function getElementaryGradesPageData(): Promise<ElementaryGradesPageData | null> {
  const ctx = await getCurrentUserContext();
  if (!ctx || (ctx.role !== "teacher" && ctx.role !== "admin")) return null;

  const admin = createAdminClient();
  const classrooms =
    ctx.role === "admin"
      ? await listSchoolElementaryClassrooms(admin, ctx.schoolId)
      : (await listTeacherClassroomsForCurrentUser()).filter((classroom) =>
          isElementaryClassroomCode(classroom.code)
        );
  if (classrooms.length === 0) return null;

  const classroomIds = classrooms.map((classroom) => classroom.id);
  const [terms, enrollmentResp, gradesResp, termCommentsResp, gradingScale, classroomResp] =
    await Promise.all([
      listSchoolTerms(admin, ctx.schoolId),
      admin
        .from("student_classroom_enrollments")
        .select(
          "classroom_id, students!inner(id, first_name, last_name, preferred_name, school_id)"
        )
        .in("classroom_id", classroomIds)
        .is("end_date", null)
        .eq("students.school_id", ctx.schoolId),
      admin
        .from("elementary_exam_grades")
        .select(
          "id, classroom_id, student_id, term_id, subject, assessment_name, percentage, grade_label, ca_score, class_participation_score, afl_score, comments, updated_at"
        )
        .eq("school_id", ctx.schoolId)
        .in("classroom_id", classroomIds)
        .order("subject"),
      admin
        .from("elementary_term_grade_comments")
        .select("classroom_id, student_id, term_id, comment, overall_grade_label")
        .eq("school_id", ctx.schoolId)
        .in("classroom_id", classroomIds),
      getSchoolGradingScale(admin, ctx.schoolId),
      admin
        .from("classrooms")
        .select("id, curriculum_id")
        .eq("school_id", ctx.schoolId)
        .in("id", classroomIds),
    ]);

  if (enrollmentResp.error) throw new Error(enrollmentResp.error.message);
  if (gradesResp.error) throw new Error(gradesResp.error.message);
  if (termCommentsResp.error && !isMissingTermCommentsTable(termCommentsResp.error)) {
    throw new Error(termCommentsResp.error.message);
  }

  if (classroomResp.error) throw new Error(classroomResp.error.message);
  const curriculumIds = [
    ...new Set(
      (classroomResp.data ?? []).flatMap((room) =>
        room.curriculum_id ? [room.curriculum_id as string] : []
      )
    ),
  ];
  const subjectResp = curriculumIds.length
    ? await admin
        .from("curriculum_subjects")
        .select("curriculum_id, name, sort_order")
        .in("curriculum_id", curriculumIds)
        .eq("is_active", true)
        .order("sort_order")
    : { data: [], error: null };
  if (subjectResp.error) throw new Error(subjectResp.error.message);
  const subjects = (classroomResp.data ?? []).flatMap((room) =>
    (subjectResp.data ?? [])
      .filter((subject) => subject.curriculum_id === room.curriculum_id)
      .map((subject) => ({ classroomId: room.id as string, name: subject.name as string }))
  );

  const students = (enrollmentResp.data ?? []).flatMap((raw) => {
    const row = raw as unknown as {
      classroom_id: string;
      students:
        | {
            id: string;
            first_name: string | null;
            last_name: string | null;
            preferred_name: string | null;
          }
        | Array<{
            id: string;
            first_name: string | null;
            last_name: string | null;
            preferred_name: string | null;
          }>;
    };
    const student = Array.isArray(row.students) ? row.students[0] : row.students;
    if (!student) return [];
    const first = student.preferred_name || student.first_name || "Student";
    return [
      {
        id: student.id,
        classroomId: row.classroom_id,
        name: `${first} ${student.last_name ?? ""}`.trim(),
      },
    ];
  });

  return {
    classrooms: classrooms.map(({ id, name }) => ({ id, name })),
    terms,
    subjects,
    gradingScale,
    students: students.sort((a, b) => a.name.localeCompare(b.name)),
    grades: (gradesResp.data ?? []).map((raw) => {
      const row = raw as Record<string, unknown>;
      return {
        id: row.id as string,
        classroomId: row.classroom_id as string,
        studentId: row.student_id as string,
        termId: row.term_id as string,
        subject: row.subject as string,
        assessmentName: row.assessment_name as string,
        percentage: Number(row.percentage),
        caScore: row.ca_score == null ? null : Number(row.ca_score),
        classParticipationScore:
          row.class_participation_score == null ? null : Number(row.class_participation_score),
        aflScore: row.afl_score == null ? null : Number(row.afl_score),
        gradeLabel: row.grade_label as string,
        comments: (row.comments as string | null) ?? null,
        updatedAt: row.updated_at as string,
      };
    }),
    termComments: (termCommentsResp.data ?? []).map((raw) => {
      const row = raw as Record<string, unknown>;
      return {
        classroomId: row.classroom_id as string,
        studentId: row.student_id as string,
        termId: row.term_id as string,
        comment: row.comment as string,
        overallGradeLabel: (row.overall_grade_label as string | null) ?? null,
      };
    }),
  };
}

export async function listStudentExamGradesForTerm(args: {
  schoolId: string;
  classroomId: string;
  studentId: string;
  termId: string;
}): Promise<ElementaryExamGrade[]> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("elementary_exam_grades")
    .select(
      "id, classroom_id, student_id, term_id, subject, assessment_name, percentage, grade_label, ca_score, class_participation_score, afl_score, comments, updated_at"
    )
    .eq("school_id", args.schoolId)
    .eq("classroom_id", args.classroomId)
    .eq("student_id", args.studentId)
    .eq("term_id", args.termId)
    .order("subject")
    .order("assessment_name");
  if (error) throw new Error(error.message);
  return (data ?? []).map((raw) => {
    const row = raw as Record<string, unknown>;
    return {
      id: row.id as string,
      classroomId: row.classroom_id as string,
      studentId: row.student_id as string,
      termId: row.term_id as string,
      subject: row.subject as string,
      assessmentName: row.assessment_name as string,
      percentage: Number(row.percentage),
      caScore: row.ca_score == null ? null : Number(row.ca_score),
      classParticipationScore:
        row.class_participation_score == null ? null : Number(row.class_participation_score),
      aflScore: row.afl_score == null ? null : Number(row.afl_score),
      gradeLabel: row.grade_label as string,
      comments: (row.comments as string | null) ?? null,
      updatedAt: row.updated_at as string,
    };
  });
}

export async function getStudentTermGradeFeedback(
  args: {
    schoolId: string;
    classroomId: string;
    studentId: string;
    termId: string;
  },
  savedGrades?: ElementaryExamGrade[]
): Promise<{ comment: string | null; overallGradeLabel: string | null }> {
  const admin = createAdminClient();
  const [feedback, grades, scale] = await Promise.all([
    admin
      .from("elementary_term_grade_comments")
      .select("comment")
      .eq("school_id", args.schoolId)
      .eq("classroom_id", args.classroomId)
      .eq("student_id", args.studentId)
      .eq("term_id", args.termId)
      .maybeSingle(),
    savedGrades ?? listStudentExamGradesForTerm(args),
    getSchoolGradingScale(admin, args.schoolId),
  ]);
  if (feedback.error && !isMissingTermCommentsTable(feedback.error))
    throw new Error(feedback.error.message);
  return {
    comment: (feedback.data?.comment as string | null | undefined) || null,
    overallGradeLabel: overallLetterGrade(averageScore(grades), scale),
  };
}

export async function getStudentTermGradeComment(
  args: Parameters<typeof getStudentTermGradeFeedback>[0]
) {
  return (await getStudentTermGradeFeedback(args)).comment;
}
