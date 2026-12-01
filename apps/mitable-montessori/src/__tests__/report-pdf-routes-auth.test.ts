import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { reportMemoryDb } from "./helpers/report-memory-db";

const mocks = vi.hoisted(() => ({
  requireGuardian: vi.fn(),
  requireUser: vi.fn(),
  requireTeacherForClassroom: vi.fn(),
  cookieDb: null as unknown,
  adminDb: null as unknown,
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({})),
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("@/lib/api/guardian-auth", () => ({
  requireGuardian: () => mocks.requireGuardian(),
}));

vi.mock("@/lib/api/auth", () => ({
  requireUser: () => mocks.requireUser(),
  requireTeacherForClassroom: (classroomId: string) =>
    mocks.requireTeacherForClassroom(classroomId),
}));

vi.mock("@/utils/supabase/server", () => ({
  createClient: () => mocks.cookieDb,
}));

vi.mock("@/utils/supabase/admin", () => ({
  createAdminClient: () => mocks.adminDb,
}));

vi.mock("@/lib/media/report-media", () => ({
  listToddlerReportMedia: vi.fn(async () => []),
}));

vi.mock("@/lib/reports/toddler-send-snapshot", () => ({
  toddlerSendSnapshot: vi.fn(async () => null),
}));

vi.mock("@/lib/reports/term-progress-snapshot", () => ({
  termProgressSnapshot: vi.fn(async () => null),
}));

vi.mock("@/lib/reports/elementary-grade-snapshot", () => ({
  elementaryGradeSnapshot: vi.fn(async () => null),
}));

import { GET as getParentReportPdf } from "@/app/api/parents/reports/[reportId]/pdf/route";
import { GET as getStaffReportPdf } from "@/app/api/v1/reports/[id]/pdf/route";

describe("PDF API route authorization and tenant isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("GET /api/parents/reports/[reportId]/pdf", () => {
    it("rejects unauthenticated requests with 401", async () => {
      mocks.requireGuardian.mockResolvedValue({
        ok: false,
        response: NextResponse.json({ error: "Unauthenticated" }, { status: 401 }),
      });

      const res = await getParentReportPdf(
        new Request("http://localhost/api/parents/reports/r1/pdf"),
        { params: Promise.resolve({ reportId: "r1" }) }
      );
      expect(res.status).toBe(401);
    });

    it("returns 404 when a report is still a draft and has not been published to parents", async () => {
      mocks.requireGuardian.mockResolvedValue({
        ok: true,
        guardian: { authUserId: "auth-g1", guardianId: "g1", email: "parent@example.com" },
      });
      const { db } = reportMemoryDb({
        guardians: [{ id: "g1", schools: { name: "The Learning Place" } }],
        student_guardians: [
          {
            guardian_id: "g1",
            student_id: "child-1",
            students: {
              id: "child-1",
              first_name: "Ada",
              last_name: "Okafor",
              preferred_name: null,
            },
          },
        ],
        reports: [
          { id: "draft-r1", student_id: "child-1", status: "draft", body: "Private draft" },
        ],
        report_publications: [],
      });
      mocks.cookieDb = db;
      mocks.adminDb = db;

      const res = await getParentReportPdf(
        new Request("http://localhost/api/parents/reports/draft-r1/pdf"),
        { params: Promise.resolve({ reportId: "draft-r1" }) }
      );
      expect(res.status).toBe(404);
    });

    it("returns 403 when a published report belongs to a student not linked to the guardian", async () => {
      mocks.requireGuardian.mockResolvedValue({
        ok: true,
        guardian: { authUserId: "auth-g1", guardianId: "g1", email: "parent@example.com" },
      });
      const { db } = reportMemoryDb({
        guardians: [{ id: "g1", schools: { name: "The Learning Place" } }],
        student_guardians: [
          {
            guardian_id: "g1",
            student_id: "child-1",
            students: {
              id: "child-1",
              first_name: "Ada",
              last_name: "Okafor",
              preferred_name: null,
            },
          },
        ],
        report_publications: [
          {
            report_id: "other-child-report",
            student_id: "child-2",
            published_at: "2026-11-30T12:00:00Z",
            snapshot: {
              report_type: "daily",
              period_start: "2026-11-30",
              period_end: "2026-11-30",
              title: "Other Child Report",
              body: "Confidential",
              sections: [],
              section_meta: {},
              toddler_daily_log_id: null,
            },
          },
        ],
      });
      mocks.cookieDb = db;
      mocks.adminDb = db;

      const res = await getParentReportPdf(
        new Request("http://localhost/api/parents/reports/other-child-report/pdf"),
        { params: Promise.resolve({ reportId: "other-child-report" }) }
      );
      expect(res.status).toBe(403);
    });

    it("streams a valid PDF with clean filename for a published report belonging to the guardian's linked child", async () => {
      mocks.requireGuardian.mockResolvedValue({
        ok: true,
        guardian: { authUserId: "auth-g1", guardianId: "g1", email: "parent@example.com" },
      });
      const { db } = reportMemoryDb({
        guardians: [{ id: "g1", schools: { name: "The Learning Place" } }],
        student_guardians: [
          {
            guardian_id: "g1",
            student_id: "child-1",
            students: {
              id: "child-1",
              first_name: "Ada",
              last_name: "Okafor",
              preferred_name: null,
            },
          },
        ],
        classrooms: [{ id: "cls-1", name: "Casa 1" }],
        report_publications: [
          {
            report_id: "pub-r1",
            student_id: "child-1",
            published_at: "2026-11-30T12:00:00Z",
            snapshot: {
              classroom_id: "cls-1",
              report_type: "daily",
              report_date: "2026-11-30",
              period_start: "2026-11-30",
              period_end: "2026-11-30",
              title: "Friday Reflection",
              body: null,
              sections: [
                {
                  heading: "Language",
                  paragraphs: [{ html: "Read phonetic Pink Series booklets." }],
                },
              ],
              section_meta: {},
              toddler_daily_log_id: null,
              school_name: "The Learning Place",
            },
          },
        ],
      });
      mocks.cookieDb = db;
      mocks.adminDb = db;

      const res = await getParentReportPdf(
        new Request("http://localhost/api/parents/reports/pub-r1/pdf?child=child-1"),
        { params: Promise.resolve({ reportId: "pub-r1" }) }
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("application/pdf");
      expect(res.headers.get("Content-Disposition")).toBe(
        'attachment; filename="Ada-Okafor-Friday-Reflection.pdf"'
      );
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      const bytes = Buffer.from(await res.arrayBuffer());
      expect(bytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    });
  });

  describe("GET /api/v1/reports/[id]/pdf", () => {
    const baseStaffReport = {
      id: "rep-staff-1",
      student_id: "stu-1",
      classroom_id: "cls-1",
      report_type: "daily",
      report_date: "2026-11-30",
      period_start: "2026-11-30",
      period_end: "2026-11-30",
      status: "approved",
      title: "Classroom Observation",
      body: null,
      sections: [
        {
          id: "s1",
          heading: "Sensorial",
          paragraphs: [{ id: "p1", html: "Built the Binomial Cube independently." }],
        },
      ],
      template_id: null,
      reporting_period: "daily",
      term_id: null,
      toddler_daily_log_id: null,
      section_meta: {},
      created_by_user_id: "teacher-owner",
      approved_by_user_id: "admin-1",
      approved_at: "2026-11-30T11:00:00Z",
      sent_at: null,
      created_at: "2026-11-30T09:00:00Z",
      updated_at: "2026-11-30T11:00:00Z",
      students: {
        id: "stu-1",
        first_name: "Ngozi",
        last_name: "Eze",
        preferred_name: null,
        school_id: "school-tlp",
        schools: { name: "The Learning Place" },
      },
      classrooms: { id: "cls-1", name: "Casa 1" },
      report_templates: null,
      users: { first_name: "Amaka", last_name: "Bello" },
    };

    it("rejects cross-school access with 403", async () => {
      mocks.requireUser.mockResolvedValue({
        ok: true,
        user: {
          userId: "admin-other",
          schoolId: "other-school",
          role: "admin",
          email: "admin@other.org",
        },
      });
      const { db } = reportMemoryDb({ reports: [baseStaffReport] });
      mocks.adminDb = db;

      const res = await getStaffReportPdf(
        new Request("http://localhost/api/v1/reports/rep-staff-1/pdf"),
        { params: Promise.resolve({ id: "rep-staff-1" }) }
      );
      expect(res.status).toBe(403);
    });

    it("rejects an unassigned teacher from another classroom with 403", async () => {
      mocks.requireUser.mockResolvedValue({
        ok: true,
        user: {
          userId: "teacher-unassigned",
          schoolId: "school-tlp",
          role: "teacher",
          email: "other@tlp.org",
        },
      });
      mocks.requireTeacherForClassroom.mockResolvedValue(false);
      const { db } = reportMemoryDb({
        reports: [baseStaffReport],
        report_reviewers: [],
      });
      mocks.adminDb = db;

      const res = await getStaffReportPdf(
        new Request("http://localhost/api/v1/reports/rep-staff-1/pdf"),
        { params: Promise.resolve({ id: "rep-staff-1" }) }
      );
      expect(res.status).toBe(403);
    });

    it("allows an assigned classroom teacher and school admin to download the PDF", async () => {
      mocks.requireTeacherForClassroom.mockResolvedValue(true);
      const { db } = reportMemoryDb({
        reports: [baseStaffReport],
        report_reviewers: [],
      });
      mocks.adminDb = db;

      // Teacher assigned to classroom
      mocks.requireUser.mockResolvedValue({
        ok: true,
        user: {
          userId: "teacher-colleague",
          schoolId: "school-tlp",
          role: "teacher",
          email: "guide@tlp.org",
        },
      });
      const teacherRes = await getStaffReportPdf(
        new Request("http://localhost/api/v1/reports/rep-staff-1/pdf"),
        { params: Promise.resolve({ id: "rep-staff-1" }) }
      );
      expect(teacherRes.status).toBe(200);
      expect(teacherRes.headers.get("Content-Disposition")).toBe(
        'attachment; filename="Ngozi-Eze-Classroom-Observation.pdf"'
      );

      // Admin in same school
      mocks.requireUser.mockResolvedValue({
        ok: true,
        user: {
          userId: "admin-1",
          schoolId: "school-tlp",
          role: "admin",
          email: "admin@tlp.org",
        },
      });
      const adminRes = await getStaffReportPdf(
        new Request("http://localhost/api/v1/reports/rep-staff-1/pdf"),
        { params: Promise.resolve({ id: "rep-staff-1" }) }
      );
      expect(adminRes.status).toBe(200);
      const pdfBytes = Buffer.from(await adminRes.arrayBuffer());
      expect(pdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    });
  });
});
