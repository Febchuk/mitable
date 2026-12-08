import { averageScore, overallLetterGrade } from "@/lib/grades/grading-scale";
import type {
  ElementaryExamGrade,
  ElementaryGradesPageData,
} from "@/lib/queries/elementary-grades";

export const ALL_SUBJECTS = "__all__";

export type AdminGradeReviewRow = {
  studentId: string;
  studentName: string;
  /** Empty when the teacher hasn't entered anything for this student and subject yet. */
  grades: ElementaryExamGrade[];
  termComment: string | null;
  overallGradeLabel: string | null;
};

export type AdminGradeReview = {
  subjects: string[];
  rows: AdminGradeReviewRow[];
  studentsWithScores: number;
  lastUpdatedAt: string | null;
};

/** What teachers have entered for one classroom (team) and term, optionally narrowed to a subject. */
export function buildAdminGradeReview(
  data: ElementaryGradesPageData,
  scope: { classroomId: string; termId: string; subject: string }
): AdminGradeReview {
  const termGrades = data.grades.filter(
    (grade) => grade.classroomId === scope.classroomId && grade.termId === scope.termId
  );
  const subjects = [
    ...new Set([
      ...data.subjects
        .filter((subject) => subject.classroomId === scope.classroomId)
        .map((subject) => subject.name),
      ...termGrades.map((grade) => grade.subject),
    ]),
  ];
  const visibleGrades =
    scope.subject === ALL_SUBJECTS
      ? termGrades
      : termGrades.filter((grade) => grade.subject === scope.subject);

  const rows = data.students
    .filter((student) => student.classroomId === scope.classroomId)
    .map((student) => {
      const studentTermGrades = termGrades.filter((grade) => grade.studentId === student.id);
      const termComment = data.termComments.find(
        (comment) =>
          comment.classroomId === scope.classroomId &&
          comment.studentId === student.id &&
          comment.termId === scope.termId
      );
      return {
        studentId: student.id,
        studentName: student.name,
        grades: visibleGrades
          .filter((grade) => grade.studentId === student.id)
          .sort(
            (a, b) =>
              a.subject.localeCompare(b.subject) || a.assessmentName.localeCompare(b.assessmentName)
          ),
        termComment: termComment?.comment?.trim() || null,
        overallGradeLabel:
          termComment?.overallGradeLabel ??
          overallLetterGrade(averageScore(studentTermGrades), data.gradingScale),
      };
    });

  const lastUpdatedAt = visibleGrades.reduce<string | null>(
    (latest, grade) => (!latest || grade.updatedAt > latest ? grade.updatedAt : latest),
    null
  );

  return {
    subjects,
    rows,
    studentsWithScores: rows.filter((row) => row.grades.length > 0).length,
    lastUpdatedAt,
  };
}
