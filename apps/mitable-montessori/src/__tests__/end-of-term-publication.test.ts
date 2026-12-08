import { beforeEach, expect, it, vi } from "vitest";
import { reportMemoryDb } from "./helpers/report-memory-db";
import { canPublishEndOfTerm } from "@/lib/reports/publication-access";
import { sendReport } from "@/lib/reports/workflow";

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
vi.mock("@/lib/audit/log", () => ({ auditLog: vi.fn() }));
vi.mock("@/lib/admin/email-worker", () => ({
  drainPendingReports: vi.fn(async () => ({ failed: 0, needsReview: 0 })),
  StubEmailSender: class {},
}));
vi.mock("@/lib/email/resend", () => ({ ResendEmailSender: class {} }));
vi.mock("@/lib/reports/elementary-grade-snapshot", () => ({
  elementaryGradeSnapshot: async () => null,
}));
vi.mock("@/lib/reports/term-progress-snapshot", () => ({ termProgressSnapshot: async () => null }));
vi.mock("@/lib/queries/reports", () => ({
  getReport: async () => ({
    reportType: "major",
    classroomId: "11111111-1111-4111-8111-111111111111",
    studentId: "student",
  }),
}));
import { GET, POST } from "@/app/api/v1/reports/publish-team/route";
import { POST as sendIndividual } from "@/app/api/v1/reports/send/route";

const ROOM = "11111111-1111-4111-8111-111111111111";
const TERM = "22222222-2222-4222-8222-222222222222";
const REPORT = "33333333-3333-4333-8333-333333333333";
const GUARDIAN = "44444444-4444-4444-8444-444444444444";
let fixture: ReturnType<typeof reportMemoryDb>;
beforeEach(() => {
  mocks.role = "admin";
  fixture = reportMemoryDb({
    users: [
      { id: "admin", role: "admin", status: "active", school_id: "school" },
      { id: "teacher", role: "teacher", status: "active", school_id: "school" },
      { id: "foreign", role: "admin", status: "active", school_id: "other" },
    ],
    classrooms: [{ id: ROOM, school_id: "school", name: "Red Team" }],
    students: [{ id: "student", school_id: "school" }],
    school_terms: [{ id: TERM, school_id: "school", name: "Term I" }],
    reports: [
      {
        id: REPORT,
        classroom_id: ROOM,
        student_id: "student",
        term_id: TERM,
        report_type: "major",
        status: "approved",
        updated_at: "version-1",
        students: { school_id: "school" },
      },
    ],
    student_guardians: [{ student_id: "student", guardian_id: GUARDIAN, receives_reports: true }],
  });
  mocks.db = fixture.db;
});
const request = (patch = {}) =>
  new Request("http://localhost/api", {
    method: "POST",
    body: JSON.stringify({
      classroomId: ROOM,
      termId: TERM,
      reports: [{ id: REPORT, updatedAt: "version-1" }],
      ...patch,
    }),
  });
it("rejects teacher publishing before any publication, recipient, or report write", async () => {
  const before = JSON.stringify(fixture.tables);
  await expect(
    sendReport({ supabase: fixture.db, reportId: REPORT, actorUserId: "teacher" }, ["guardian"], {})
  ).rejects.toMatchObject({ code: "forbidden" });
  expect(JSON.stringify(fixture.tables)).toBe(before);
  mocks.role = "teacher";
  expect(
    (
      await sendIndividual(
        new Request("http://localhost/api", {
          method: "POST",
          body: JSON.stringify({ reportId: REPORT, guardianRefs: [GUARDIAN] }),
        })
      )
    ).status
  ).toBe(403);
  expect((await POST(request())).status).toBe(403);
  expect(
    (await GET(new Request(`http://localhost/api?classroomId=${ROOM}&termId=${TERM}`))).status
  ).toBe(403);
});
it("permits single-report admin publication using the same server guard", async () => {
  const response = await sendIndividual(
    new Request("http://localhost/api", {
      method: "POST",
      body: JSON.stringify({ reportId: REPORT, guardianRefs: [GUARDIAN] }),
    })
  );
  expect(response.status).toBe(200);
  expect(fixture.tables.reports[0].status).toBe("sent");
});
it("blocks local preview publication before any data or email writes", async () => {
  vi.stubEnv("NODE_ENV", "development");
  try {
    expect((await POST(request())).status).toBe(409);
    await expect(
      sendReport({ supabase: fixture.db, reportId: REPORT, actorUserId: "admin" }, [GUARDIAN], {})
    ).rejects.toMatchObject({ code: "invalid_transition" });
    expect(fixture.tables.reports[0].status).toBe("approved");
    expect(fixture.tables.report_publications).toBeUndefined();
  } finally {
    vi.unstubAllEnvs();
  }
});
it("permits an active same-school admin, but not a foreign or inactive admin", async () => {
  expect(await canPublishEndOfTerm(fixture.db, "admin", ROOM, "student")).toBe(true);
  expect(await canPublishEndOfTerm(fixture.db, "foreign", ROOM, "student")).toBe(false);
  fixture.tables.users[0].status = "inactive";
  expect(await canPublishEndOfTerm(fixture.db, "admin", ROOM, "student")).toBe(false);
});
it("publishes the approved team selection through the existing workflow", async () => {
  const response = await POST(request());
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ outcomes: [{ id: REPORT, ok: true }] });
  expect(fixture.tables.reports[0].status).toBe("sent");
  expect(fixture.tables.report_publications).toHaveLength(1);
});
it("rejects a report from another team or term before writing any selection", async () => {
  fixture.tables.reports[0].classroom_id = "another-team";
  expect((await POST(request())).status).toBe(409);
  expect(fixture.tables.reports[0].status).toBe("approved");
  fixture.tables.reports[0].classroom_id = ROOM;
  fixture.tables.reports[0].term_id = "another-term";
  expect((await POST(request())).status).toBe(409);
});
it("rejects stale previews and duplicate selections", async () => {
  fixture.tables.reports[0].updated_at = "version-2";
  expect((await POST(request())).status).toBe(409);
  expect(
    (
      await POST(
        request({
          reports: [
            { id: REPORT, updatedAt: "version-2" },
            { id: REPORT, updatedAt: "version-2" },
          ],
        })
      )
    ).status
  ).toBe(409);
});
it("rechecks team scope inside the publication workflow", async () => {
  await expect(
    sendReport(
      {
        supabase: fixture.db,
        reportId: REPORT,
        actorUserId: "admin",
        expectedTeamPublication: { classroomId: "wrong", termId: TERM, updatedAt: "version-1" },
      },
      ["guardian"],
      {}
    )
  ).rejects.toMatchObject({ code: "invalid_transition" });
  expect(fixture.tables.reports[0].status).toBe("approved");
});
