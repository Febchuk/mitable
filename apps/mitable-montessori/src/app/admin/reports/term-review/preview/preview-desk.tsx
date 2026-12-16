"use client";

import * as React from "react";
import type { ReportDetail } from "@/lib/queries/reports";
import type { SectionMeta } from "@/lib/report-templates/sections";
import type { TermReviewChild, TermReviewClass, TermReviewGrade } from "@/lib/reports/term-review";
import type { SchoolTerm } from "@/lib/queries/school-terms";
import type { DeskChangelogEntry, TermReviewService } from "../desk-service";
import { sectionsToBody } from "../desk-service";
import { encodeExamGrades, summarizeExamGrades } from "@/lib/reports/exam-grades-payload";
import { describeReportChanges, summarizeReportChanges } from "@/lib/audit/report-changes";
import { TermReviewDesk } from "../term-review-desk";

/* Synthetic class used only to look at and click the desk without a database. */

const CLASSROOM = "preview-red-team";
const TERMS: SchoolTerm[] = [
  {
    id: "preview-term-1",
    name: "Term I",
    session: "2026/2027",
    schoolDays: 62,
    startDate: "2026-09-09",
    endDate: "2026-12-16",
    sortOrder: 1,
  },
  {
    id: "preview-term-2",
    name: "Term II",
    session: "2026/2027",
    schoolDays: 60,
    startDate: "2027-01-12",
    endDate: "2027-04-02",
    sortOrder: 2,
  },
];

const META: SectionMeta = {
  "School overview": { type: "hardcoded" },
  Attendance: { type: "hardcoded" },
  "Teacher's comment": { type: "manual_text" },
  "Exam grades": { type: "exam_grades", termId: "preview-term-1" },
  "Director's comment": { type: "director_comment" },
};

const CHILD_NAMES = [
  "Ada Obi",
  "Bo Ade",
  "Chidi Eze",
  "Dara Kim",
  "Emeka Nwosu",
  "Fola Bello",
  "Ife Yusuf",
  "Kemi Balogun",
];

const SUBJECTS: Array<[string, number, number, number]> = [
  ["Mathematics", 33, 31, 16],
  ["English Language", 29, 34, 17],
  ["Cultural Studies", 35, 30, 18],
];

function section(id: string, heading: string, paragraphs: string[]) {
  return {
    id,
    heading,
    paragraphs: paragraphs.map((html, index) => ({ id: `${id}-p${index}`, html })),
  };
}

function reportFor(index: number, name: string, status: ReportDetail["status"]): ReportDetail {
  const stamp = `2026-12-1${index}T10:0${index}:00.000Z`;
  return {
    id: `preview-report-${index}`,
    studentId: `preview-student-${index}`,
    studentName: name,
    classroomId: CLASSROOM,
    classroomName: "Red Team",
    reportType: "major",
    reportDate: "2026-12-16",
    periodStart: "2026-09-09",
    periodEnd: "2026-12-16",
    status,
    title: `End of Term Report · Session 2026/2027 · Term I`,
    body: null,
    sections: [
      section(`sec-${index}-0`, "School overview", [
        "Lower Elementary Red Team · Session 2026/2027 · Term I.<br>Period: September 9, 2026 – December 16, 2026.<br>Observed by: Nadia Bello.",
      ]),
      section(`sec-${index}-1`, "Attendance", [
        "Present: 58 days<br>Absent: 4 days<br>Late: 1 day",
      ]),
      section(`sec-${index}-2`, "Teacher's comment", [
        `${name.split(" ")[0]} settled into the work cycle quickly this term and now chooses follow-up work without prompting. Reading comprehension is the area to watch next term.`,
      ]),
      section(`sec-${index}-3`, "Exam grades", [examSnapshot(index)]),
      section(`sec-${index}-4`, "Director's comment", [
        index === 0
          ? "A calm, thoughtful term. We are proud of the progress in practical life."
          : "",
      ]),
    ],
    templateId: null,
    termId: "preview-term-1",
    templateSectionMeta: META,
    templateLogoUrl: null,
    authorName: "Nadia Bello",
    createdByUserId: "preview-teacher",
    approvedByUserId: null,
    approvedAt: null,
    sentAt: status === "sent" ? "2026-12-12T09:15:00.000Z" : null,
    hasBeenSubmitted: status !== "draft",
    createdAt: stamp,
    updatedAt: stamp,
    aiScore: null,
    aiFlags: null,
    aiReasoning: null,
    aiScoredAt: null,
  };
}

function gradesFor(index: number): TermReviewGrade[] {
  return SUBJECTS.map(([subject, ca, afl, cp], position) => ({
    id: `preview-grade-${index}-${position}`,
    subject,
    assessmentName: "End of term assessment",
    caScore: ca,
    aflScore: afl,
    classParticipationScore: cp,
    percentage: Math.round((ca + afl + cp) * 100) / 100,
    comments: position === 0 ? "Steady work with the decimal materials." : null,
    updatedAt: `2026-12-0${position + 1}T09:00:00.000Z`,
  }));
}

function examSnapshot(index: number) {
  const rows = gradesFor(index).map((grade) => ({
    subject: grade.subject,
    assessmentName: grade.assessmentName,
    percentage: grade.percentage,
    gradeLabel: "",
    comments: grade.comments,
    caScore: grade.caScore,
    classParticipationScore: grade.classParticipationScore,
    aflScore: grade.aflScore,
  }));
  return encodeExamGrades(
    summarizeExamGrades(rows, "A steady term with clear growth in independence.", {
      includeBreakdown: true,
      overallGradeLabel: null,
      attendance: { daysPresent: 58, daysAbsent: 4, halfDays: 0 },
    })
  );
}

const STATUSES: Array<ReportDetail["status"] | null> = [
  "draft",
  "sent",
  "draft",
  "changes_requested",
  null,
  "approved",
  "submitted_for_review",
  "draft",
];

function initialClass(): TermReviewClass {
  const children: TermReviewChild[] = CHILD_NAMES.map((name, index) => {
    const status = STATUSES[index];
    const elementary = index !== 2;
    return {
      studentId: `preview-student-${index}`,
      studentName: name,
      report: status ? reportFor(index, name, status) : null,
      otherReportIds: index === 6 ? ["preview-report-6-old"] : [],
      grades: elementary ? gradesFor(index) : null,
      termComment: elementary ? "A steady term with clear growth in independence." : null,
    };
  });
  return {
    classroom: { id: CLASSROOM, name: "Red Team", elementary: true },
    term: { ...TERMS[0], reportTitle: "End of Term Report · Session 2026/2027 · Term I" },
    children,
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** In-memory desk: real UI, real save feedback, nothing written anywhere. */
function createPreviewService(): TermReviewService {
  let data = initialClass();
  // Only what is changed in this preview session; there is no made-up history.
  const log = new Map<string, DeskChangelogEntry[]>();
  const record = (studentId: string, summary: string | null) => {
    if (!summary) return;
    log.set(studentId, [
      { at: new Date().toISOString(), actor: "You", summary },
      ...(log.get(studentId) ?? []),
    ]);
  };

  return {
    async loadClass(classroomId) {
      await wait(700);
      if (classroomId && classroomId !== CLASSROOM) {
        return {
          ...initialClass(),
          children: [],
          classroom: { ...data.classroom, name: "Blue Team" },
        };
      }
      return structuredClone(data);
    },
    async saveReport(reportId, patch) {
      await wait(450);
      const child = data.children.find((row) => row.report?.id === reportId);
      if (child?.report) {
        record(
          child.studentId,
          describeReportChanges(
            summarizeReportChanges(
              child.report.sections ?? [],
              patch.sections,
              patch.title !== child.report.title
            )
          )
        );
        child.report = {
          ...child.report,
          title: patch.title,
          sections: patch.sections,
          body: sectionsToBody(patch.sections),
          updatedAt: new Date().toISOString(),
        };
      }
      return { updatedAt: new Date().toISOString() };
    },
    async loadReport(reportId) {
      await wait(200);
      const report = data.children.find((row) => row.report?.id === reportId)?.report;
      if (!report) throw new Error("Report not found");
      return structuredClone(report);
    },
    async saveGrade(input) {
      await wait(400);
      const child = data.children.find((row) =>
        row.grades?.some((grade) => grade.id === input.grade.id)
      );
      const saved: TermReviewGrade = {
        ...input.grade,
        caScore: input.caScore,
        aflScore: input.aflScore,
        classParticipationScore: input.classParticipationScore,
        percentage:
          Math.round((input.caScore + input.aflScore + input.classParticipationScore) * 100) / 100,
        comments: input.comments,
        updatedAt: new Date().toISOString(),
      };
      if (child) record(child.studentId, `Corrected the ${saved.subject} scores`);
      if (child?.grades)
        child.grades = child.grades.map((grade) => (grade.id === saved.id ? saved : grade));
      return saved;
    },
    async saveTermComment(input) {
      await wait(300);
      const child = data.children.find((row) => row.studentId === input.studentId);
      if (child) {
        child.termComment = input.comment;
        record(child.studentId, "Updated the overall comment");
      }
    },
    async refreshHeader() {
      await wait(600);
      return { updated: 4, skipped: 0 };
    },
    async loadChangelog(input) {
      await wait(300);
      const entries = log.get(input.studentId) ?? [];
      // Autosave writes every pause in typing; show one line per sitting, as the real log does.
      return entries.filter(
        (entry, index) =>
          index === 0 ||
          entry.summary !== entries[index - 1].summary ||
          entry.actor !== entries[index - 1].actor
      );
    },
    async preparePublish() {
      await wait(700);
      const reports = data.children
        .filter((child) => child.report && child.report.status !== "sent")
        .map((child) => ({
          id: child.report!.id,
          updatedAt: child.report!.updatedAt,
          status: child.report!.status,
          studentName: child.studentName,
        }));
      return { classroom: data.classroom.name, term: data.term.name, reports };
    },
    async publish(input) {
      await wait(900);
      for (const child of data.children)
        if (child.report && input.reports.some((row) => row.id === child.report!.id))
          record(child.studentId, "Published to parents");
      data = {
        ...data,
        children: data.children.map((child) =>
          child.report && input.reports.some((row) => row.id === child.report!.id)
            ? {
                ...child,
                report: {
                  ...child.report,
                  status: "sent",
                  sentAt: new Date().toISOString(),
                },
              }
            : child
        ),
      };
      return { outcomes: input.reports.map((row) => ({ id: row.id, ok: true })) };
    },
    downloadUrl() {
      // An empty zip, so the button's flush-then-download path runs end to end.
      return "data:application/zip;base64,UEsFBgAAAAAAAAAAAAAAAAAAAAAAAA==";
    },
  };
}

export function TermReviewPreview() {
  const service = React.useMemo(createPreviewService, []);
  return (
    <>
      <p className="trs-preview-banner">
        Synthetic preview. Nothing here is saved, published or emailed.
      </p>
      <TermReviewDesk
        classrooms={[
          { id: CLASSROOM, name: "Red Team" },
          { id: "preview-blue-team", name: "Blue Team" },
        ]}
        terms={TERMS}
        schoolName="The Learning Place"
        initialClassroomId={CLASSROOM}
        initialTermId="preview-term-1"
        previewOnly={false}
        service={service}
      />
    </>
  );
}
