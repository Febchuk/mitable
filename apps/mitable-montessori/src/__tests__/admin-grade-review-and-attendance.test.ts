import { describe, expect, it } from "vitest";
import { ALL_SUBJECTS, buildAdminGradeReview } from "@/lib/grades/admin-grade-review";
import type { ElementaryGradesPageData } from "@/lib/queries/elementary-grades";
import { countTermAttendance } from "@/lib/queries/student-term-attendance";
import {
  decodeExamGrades,
  encodeExamGrades,
  examGradesToReadableText,
  formatDaysAttended,
  summarizeExamGrades,
} from "@/lib/reports/exam-grades-payload";

function grade(overrides: Partial<ElementaryGradesPageData["grades"][number]>) {
  return {
    id: "g1",
    classroomId: "red",
    studentId: "ada",
    termId: "t1",
    subject: "Mathematics",
    assessmentName: "End-of-term exam",
    percentage: 80,
    caScore: 32,
    classParticipationScore: 16,
    aflScore: 32,
    gradeLabel: "",
    comments: "Strong term",
    updatedAt: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}

const data: ElementaryGradesPageData = {
  classrooms: [
    { id: "red", name: "Lower Elementary 1a Red Team" },
    { id: "blue", name: "Lower Elementary 1b Blue Team" },
  ],
  terms: [],
  students: [
    { id: "ada", classroomId: "red", name: "Ada Obi" },
    { id: "ben", classroomId: "red", name: "Ben Eze" },
    { id: "cy", classroomId: "blue", name: "Cy Bello" },
  ],
  grades: [
    grade({}),
    grade({ id: "g2", subject: "English", percentage: 60, updatedAt: "2026-12-03T10:00:00Z" }),
    grade({ id: "g3", termId: "t0", percentage: 10 }),
    grade({ id: "g4", classroomId: "blue", studentId: "cy" }),
  ],
  termComments: [
    {
      classroomId: "red",
      studentId: "ada",
      termId: "t1",
      comment: " Well done ",
      overallGradeLabel: null,
    },
  ],
  subjects: [
    { classroomId: "red", name: "Mathematics" },
    { classroomId: "red", name: "Science" },
  ],
  gradingScale: { aMin: 75, bMin: 60, cMin: 50 },
};

describe("admin grade review", () => {
  it("shows one class and term, and flags students with nothing entered", () => {
    const review = buildAdminGradeReview(data, {
      classroomId: "red",
      termId: "t1",
      subject: ALL_SUBJECTS,
    });
    expect(review.rows.map((row) => row.studentName)).toEqual(["Ada Obi", "Ben Eze"]);
    expect(review.rows[0].grades.map((g) => g.id)).toEqual(["g2", "g1"]);
    expect(review.rows[1].grades).toEqual([]);
    expect(review.studentsWithScores).toBe(1);
    expect(review.rows[0].termComment).toBe("Well done");
    expect(review.lastUpdatedAt).toBe("2026-12-03T10:00:00Z");
    expect(review.subjects).toEqual(["Mathematics", "Science", "English"]);
  });

  it("narrows to one subject", () => {
    const review = buildAdminGradeReview(data, {
      classroomId: "red",
      termId: "t1",
      subject: "Mathematics",
    });
    expect(review.rows[0].grades.map((g) => g.id)).toEqual(["g1"]);
    expect(review.lastUpdatedAt).toBe("2026-12-01T10:00:00Z");
  });
});

describe("days attended on end-of-term reports", () => {
  it("counts present, absent and half days", () => {
    expect(
      countTermAttendance([
        { status: "present" },
        { status: "present", half_day: true },
        { status: "absent" },
        { status: "present", half_day: false },
      ])
    ).toEqual({ daysPresent: 3, daysAbsent: 1, halfDays: 1 });
  });

  it("formats the total, and hides it when nothing was marked", () => {
    expect(formatDaysAttended({ daysPresent: 42, daysAbsent: 3, halfDays: 0 })).toBe(
      "42 of 45 days"
    );
    expect(formatDaysAttended({ daysPresent: 42, daysAbsent: 3, halfDays: 1 })).toBe(
      "42 of 45 days (including 1 half day)"
    );
    expect(formatDaysAttended({ daysPresent: 0, daysAbsent: 0, halfDays: 0 })).toBeNull();
    expect(formatDaysAttended(undefined)).toBeNull();
  });

  it("survives the report snapshot round trip and appears in the readable text", () => {
    const summary = summarizeExamGrades([grade({})], null, {
      includeBreakdown: true,
      overallGradeLabel: "A",
      attendance: { daysPresent: 50, daysAbsent: 2, halfDays: 2 },
    });
    const encoded = encodeExamGrades(summary);
    expect(decodeExamGrades(encoded)?.attendance).toEqual({
      daysPresent: 50,
      daysAbsent: 2,
      halfDays: 2,
    });
    expect(examGradesToReadableText(encoded)).toContain(
      "Days attended: 50 of 52 days (including 2 half days)"
    );
  });

  it("still reads reports saved before attendance was added", () => {
    const old = encodeExamGrades(
      summarizeExamGrades([grade({})], null, { includeBreakdown: true, overallGradeLabel: null })
    );
    expect(decodeExamGrades(old)?.attendance).toBeUndefined();
    expect(decodeExamGrades(old)?.averagePercentage).toBe(80);
  });

  it("rejects a malformed attendance payload", () => {
    const bad = encodeExamGrades({
      averagePercentage: 80,
      comment: null,
      attendance: { daysPresent: -1, daysAbsent: 0, halfDays: 0 },
    });
    expect(decodeExamGrades(bad)).toBeNull();
  });
});
