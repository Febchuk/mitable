import { beforeEach, expect, it, vi } from "vitest";
import { reportMemoryDb } from "./helpers/report-memory-db";

const mocks = vi.hoisted(() => ({ db: null as any, role: "admin" }));
vi.mock("@/lib/api/auth", () => ({
  requireUser: async () => ({
    ok: true,
    user: {
      userId: mocks.role === "teacher" ? "teacher" : "admin",
      schoolId: "school",
      role: mocks.role,
    },
  }),
}));
vi.mock("@/utils/supabase/admin", () => ({ createAdminClient: () => mocks.db }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/admin/email-worker", () => ({
  drainPendingReports: vi.fn(async () => ({ failed: 0, needsReview: 0 })),
  StubEmailSender: class {},
}));
vi.mock("@/lib/email/resend", () => ({ ResendEmailSender: class {} }));
vi.mock("@/lib/reports/elementary-grade-snapshot", () => ({
  elementaryGradeSnapshot: async () => null,
}));
vi.mock("@/lib/reports/term-progress-snapshot", () => ({ termProgressSnapshot: async () => null }));
vi.mock("@/lib/queries/reports", () => ({ getReport: async () => null }));

import { GET as preview, POST as publish } from "@/app/api/v1/reports/publish-team/route";
import {
  PATCH as saveGrade,
  PUT as saveTermComment,
} from "@/app/api/admin/term-review/grades/route";
import { POST as refreshHeader } from "@/app/api/admin/term-review/refresh-header/route";
import { GET as loadChangelog } from "@/app/api/admin/term-review/changelog/route";
import { PATCH as saveReport } from "@/app/api/v1/reports/[id]/route";
import { drainPendingReports } from "@/lib/admin/email-worker";
import { pickLatestReportPerStudent } from "@/lib/reports/term-review";

const ROOM = "11111111-1111-4111-8111-111111111111";
const TERM = "22222222-2222-4222-8222-222222222222";
const DRAFT = "33333333-3333-4333-8333-333333333333";
const SENT = "55555555-5555-4555-8555-555555555555";
const GRADE = "66666666-6666-4666-8666-666666666666";
const STUDENT = "77777777-7777-4777-8777-777777777777";

let fixture: ReturnType<typeof reportMemoryDb>;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = "admin";
  fixture = reportMemoryDb({
    users: [{ id: "admin", role: "admin", status: "active", school_id: "school" }],
    classrooms: [{ id: ROOM, school_id: "school", name: "Red Team" }],
    students: [
      { id: STUDENT, school_id: "school", first_name: "Ada", last_name: "Obi" },
      { id: "other-child", school_id: "school", first_name: "Bo", last_name: "Ade" },
    ],
    school_terms: [
      {
        id: TERM,
        school_id: "school",
        name: "Term I",
        session: "2026/2027",
        school_days: 62,
        start_date: "2026-09-09",
        end_date: "2026-12-12",
      },
    ],
    reports: [
      {
        id: DRAFT,
        classroom_id: ROOM,
        student_id: STUDENT,
        term_id: TERM,
        report_type: "major",
        status: "draft",
        title: "Ada — Monday, Dec 7",
        sections: [
          { id: "s-1", heading: "Teacher's comment", paragraphs: [{ id: "p", html: "Kind." }] },
        ],
        section_meta: {},
        updated_at: "version-1",
        students: { school_id: "school", first_name: "Ada", last_name: "Obi" },
      },
      {
        id: SENT,
        classroom_id: ROOM,
        student_id: "other-child",
        term_id: TERM,
        report_type: "major",
        status: "sent",
        title: "Already published",
        sections: [],
        section_meta: {},
        updated_at: "version-9",
        students: { school_id: "school", first_name: "Bo", last_name: "Ade" },
      },
    ],
    attendance_records: Array.from({ length: 40 }, (_, i) => ({
      student_id: STUDENT,
      attendance_date: `2026-10-${String((i % 28) + 1).padStart(2, "0")}`,
      status: i < 39 ? "present" : "absent",
      half_day: false,
    })),
    student_guardians: [{ student_id: STUDENT, guardian_id: "guardian", receives_reports: true }],
    elementary_exam_grades: [
      {
        id: GRADE,
        school_id: "school",
        classroom_id: ROOM,
        student_id: STUDENT,
        term_id: TERM,
        subject: "Math",
        assessment_name: "End of term",
        ca_score: 30,
        afl_score: 30,
        class_participation_score: 15,
        percentage: 75,
        comments: null,
        updated_at: "grade-1",
      },
    ],
    elementary_term_grade_comments: [],
  });
  mocks.db = fixture.db;
});

const json = (body: unknown, method = "POST") =>
  new Request("http://localhost/api", { method, body: JSON.stringify(body) });

it("previews every unpublished report in the class, drafts included, with names and stages", async () => {
  const response = await preview(
    new Request(`http://localhost/api?classroomId=${ROOM}&termId=${TERM}`)
  );
  expect(response.status).toBe(200);
  expect((await response.json()).reports).toEqual([
    { id: DRAFT, updatedAt: "version-1", status: "draft", studentName: "Ada Obi" },
  ]);
});

it("publishes drafts from the review desk, approving them as the head of learning publishes", async () => {
  const response = await publish(
    json({ classroomId: ROOM, termId: TERM, reports: [{ id: DRAFT, updatedAt: "version-1" }] })
  );
  expect(await response.json()).toEqual({ outcomes: [{ id: DRAFT, ok: true }] });
  const report = fixture.tables.reports.find((row) => row.id === DRAFT)!;
  expect(report.status).toBe("sent");
  expect(report.approved_by_user_id).toBe("admin");
  expect(fixture.tables.report_review_actions).toEqual(
    expect.arrayContaining([expect.objectContaining({ report_id: DRAFT, action_type: "approved" })])
  );
  expect(fixture.tables.report_publications).toHaveLength(1);
  expect(drainPendingReports).toHaveBeenCalledOnce();
});

it("never offers an older draft behind the child's current published report", async () => {
  const older = "99999999-9999-4999-8999-999999999999";
  fixture.tables.reports.push({
    ...fixture.tables.reports[1],
    id: older,
    status: "draft",
    updated_at: "version-8",
  });
  const response = await preview(
    new Request(`http://localhost/api?classroomId=${ROOM}&termId=${TERM}`)
  );
  expect((await response.json()).reports.map((row: { id: string }) => row.id)).toEqual([DRAFT]);
  const rejected = await publish(
    json({ classroomId: ROOM, termId: TERM, reports: [{ id: older, updatedAt: "version-8" }] })
  );
  expect(rejected.status).toBe(409);
  expect(drainPendingReports).not.toHaveBeenCalled();
});

it("reads back a report save, a grade correction, and an overall comment from the audit trail", async () => {
  const edited = [
    {
      id: "s-1",
      heading: "Teacher's comment",
      paragraphs: [{ id: "p", html: "New confidential report content." }],
    },
  ];
  const patch = (sections: typeof edited) =>
    saveReport(json({ sections }, "PATCH"), { params: Promise.resolve({ id: DRAFT }) });
  expect((await patch(edited)).status).toBe(200);
  expect((await patch(edited)).status).toBe(200);
  expect(
    (
      await saveGrade(
        json(
          {
            gradeId: GRADE,
            expectedUpdatedAt: "grade-1",
            caScore: 34,
            aflScore: 32,
            classParticipationScore: 18,
            comments: null,
          },
          "PATCH"
        )
      )
    ).status
  ).toBe(200);
  expect(
    (
      await saveTermComment(
        json({ classroomId: ROOM, studentId: STUDENT, termId: TERM, comment: "Private." }, "PUT")
      )
    ).status
  ).toBe(200);
  const response = await loadChangelog(
    new Request(`http://localhost/api?reportId=${DRAFT}&studentId=${STUDENT}&termId=${TERM}`)
  );
  expect(response.status).toBe(200);
  const { entries } = await response.json();
  expect(entries.map((row: { summary: string }) => row.summary).sort()).toEqual([
    "Edited “Teacher's comment”",
    "Updated a subject grade",
    "Updated the overall comment",
  ]);
  expect(JSON.stringify(fixture.tables.audit_log)).not.toContain("confidential");
  expect(JSON.stringify(fixture.tables.audit_log)).not.toContain("Private.");
});

it("does not publish a draft edited after the preview", async () => {
  fixture.tables.reports[0].updated_at = "version-2";
  const response = await publish(
    json({ classroomId: ROOM, termId: TERM, reports: [{ id: DRAFT, updatedAt: "version-1" }] })
  );
  expect(response.status).toBe(409);
  expect(fixture.tables.reports[0].status).toBe("draft");
});

it("updates titles and attendance on unpublished reports only", async () => {
  const response = await refreshHeader(json({ classroomId: ROOM, termId: TERM }));
  expect(await response.json()).toEqual({ updated: 1, skipped: 0, keptEdited: 0 });
  const draft = fixture.tables.reports.find((row) => row.id === DRAFT)!;
  expect(draft.title).toBe("End of Term Report · Session 2026/2027 · Term I");
  const sections = draft.sections as Array<{ heading: string; paragraphs: { html: string }[] }>;
  expect(sections.map((s) => s.heading)).toEqual(["Attendance", "Teacher's comment"]);
  expect(sections[0].paragraphs[0].html).toContain("Present: 39 days");
  expect(sections[0].paragraphs[0].html).toContain("Absent: 23 days");
  expect(fixture.tables.reports.find((row) => row.id === SENT)!.title).toBe("Already published");
});

it("keeps attendance a teacher corrected by hand when refreshing the header", async () => {
  const draft = fixture.tables.reports.find((row) => row.id === DRAFT)!;
  draft.sections = [
    {
      id: "s-attendance",
      heading: "Attendance",
      paragraphs: [{ id: "p-attendance", html: "Present: 60 days<br>Absent: 2 days" }],
    },
    ...(draft.sections as unknown[]),
  ];
  draft.section_meta = {
    ...(draft.section_meta as object),
    Attendance: { type: "manual_text", autoHtml: "Present: 30 days<br>Absent: 2 days" },
  };
  const response = await refreshHeader(json({ classroomId: ROOM, termId: TERM }));
  expect(await response.json()).toEqual({ updated: 1, skipped: 0, keptEdited: 1 });
  expect(draft.title).toBe("End of Term Report · Session 2026/2027 · Term I");
  const sections = draft.sections as Array<{ heading: string; paragraphs: { html: string }[] }>;
  expect(sections[0].paragraphs[0].html).toBe("Present: 60 days<br>Absent: 2 days");
});

it("lets only an admin correct a grade, recomputes the total, and refuses stale edits", async () => {
  const body = {
    gradeId: GRADE,
    expectedUpdatedAt: "grade-1",
    caScore: 35,
    aflScore: 32,
    classParticipationScore: 18,
    comments: "Much improved.",
  };
  mocks.role = "teacher";
  expect((await saveGrade(json(body, "PATCH"))).status).toBe(403);
  mocks.role = "admin";
  const response = await saveGrade(json(body, "PATCH"));
  expect(response.status).toBe(200);
  expect(fixture.tables.elementary_exam_grades[0]).toMatchObject({
    ca_score: 35,
    afl_score: 32,
    class_participation_score: 18,
    percentage: 85,
    comments: "Much improved.",
  });
  expect((await saveGrade(json({ ...body, expectedUpdatedAt: "older" }, "PATCH"))).status).toBe(
    409
  );
  expect((await saveGrade(json({ ...body, caScore: 41 }, "PATCH"))).status).toBe(400);
});

it("saves and clears the overall term comment for a child", async () => {
  const scope = { classroomId: ROOM, studentId: STUDENT, termId: TERM };
  expect((await saveTermComment(json({ ...scope, comment: "A great term." }, "PUT"))).status).toBe(
    200
  );
  expect(fixture.tables.elementary_term_grade_comments).toEqual([
    expect.objectContaining({ student_id: STUDENT, comment: "A great term." }),
  ]);
  expect((await saveTermComment(json({ ...scope, comment: "" }, "PUT"))).status).toBe(200);
  expect(fixture.tables.elementary_term_grade_comments).toEqual([]);
});

it("shows the most recently edited report when a child has two for the term", () => {
  const picked = pickLatestReportPerStudent([
    { id: "old", student_id: "a", status: "draft", updated_at: "2026-12-01" },
    { id: "new", student_id: "a", status: "draft", updated_at: "2026-12-05" },
  ]);
  expect(picked.get("a")).toEqual({
    latest: expect.objectContaining({ id: "new" }),
    others: ["old"],
  });
});
