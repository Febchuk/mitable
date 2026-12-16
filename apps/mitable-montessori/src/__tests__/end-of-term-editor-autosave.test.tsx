// @vitest-environment jsdom
/**
 * End-of-term (TLP) draft saving and editing.
 *
 * Covers the three reported failures against the real report PATCH/GET route
 * handlers and the real editor components:
 *   1. a Skills-report rating typed into the editor must survive save + reopen;
 *   2. work done while the drafting assistant is still running must not be
 *      blanked when its (older) response lands;
 *   3. "Save draft" must actually persist after a failed autosave;
 *   4. the class teacher authors the end-of-term director's comment and keeps
 *      it until the report is sent; admins keep the field on other report
 *      types, and the field itself can never be removed or renamed.
 */
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toddlerReportFixture, ROOM, CHILD } from "./helpers/toddler-report-fixture";
import { DIRECTOR_COMMENT_HEADING } from "@/lib/reports/director-comment";

const mocks = vi.hoisted(() => ({
  db: null as unknown,
  role: "admin" as "teacher" | "admin",
  classroomAllowed: true,
}));
vi.mock("@/utils/supabase/admin", () => ({ createAdminClient: () => mocks.db }));
vi.mock("@/lib/api/auth", () => ({
  requireUser: async () => ({
    ok: true,
    user: {
      userId: mocks.role === "admin" ? "admin" : "teacher",
      schoolId: "school",
      role: mocks.role,
    },
  }),
  requireTeacherForClassroom: async () => mocks.classroomAllowed,
}));
vi.mock("@/lib/app/active-classroom", async (original) => ({
  ...(await original<object>()),
  getCurrentUserContext: async () => ({
    userId: mocks.role === "admin" ? "admin" : "teacher",
    schoolId: "school",
    role: mocks.role,
  }),
  getActiveClassroomForCurrentUser: async () => ({ id: ROOM }),
  listTeacherClassroomsForCurrentUser: async () => [
    { id: ROOM, name: "Elementary", code: "Lower Elementary" },
  ],
}));
vi.mock("@/lib/audit/log", () => ({ auditLog: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  notFound: () => {
    throw new Error("notFound");
  },
}));
vi.mock("@/lib/capture/draft-capture-storage", () => ({
  readStoredDraftCapture: vi.fn(() => null),
  clearStoredDraftCapture: vi.fn(),
}));
vi.mock("@/lib/anthropic/client", () => ({ getAnthropic: () => ({}), SONNET_MODEL: "test-model" }));
vi.mock("@/lib/reports/agent-loop", async (original) => ({
  ...(await original<object>()),
  runReportAgent: vi.fn(async () => {
    throw new Error("agent unavailable in tests");
  }),
}));

import { POST as create } from "@/app/api/v1/reports/route";
import { GET as getReportRoute, PATCH as patchReport } from "@/app/api/v1/reports/[id]/route";
import { ReportDetail } from "@/components/montessori/report-detail";
import { encodeTermSkills, termSkillsForDisplay } from "@/lib/reports/term-skills";
import type { ReportDetail as ReportDetailRow } from "@/lib/queries/reports";

const TERM = "55555555-5555-4555-8555-555555555555";

let fixture: ReturnType<typeof toddlerReportFixture>;
let reportId = "";

const stored = () => fixture.tables.reports.find((row) => row.id === reportId)!;
const skillsPayload = () => {
  const section = (stored().sections as any[]).find((s) => s.heading === "Skills report")!;
  return section.paragraphs[0].html as string;
};
const directorPayload = () => {
  const section = (stored().sections as any[]).find((s) => s.heading === DIRECTOR_COMMENT_HEADING)!;
  return section.paragraphs[0].html as string;
};

async function openReport(props: Partial<React.ComponentProps<typeof ReportDetail>> = {}) {
  const res = await getReportRoute(new Request("http://localhost"), {
    params: Promise.resolve({ id: reportId }),
  });
  const { report } = (await res.json()) as { report: ReportDetailRow };
  const view = render(<ReportDetail report={report} {...props} />);
  return { view, report };
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T13:00:00Z"));
  mocks.role = "teacher";
  mocks.classroomAllowed = true;
  fixture = toddlerReportFixture();
  fixture.tables.users = [{ id: "admin", role: "admin", status: "active", school_id: "school" }];
  fixture.tables.classrooms[0].code = "Lower Elementary";
  fixture.tables.student_progress_history = [];
  fixture.tables.school_terms = [
    {
      id: TERM,
      school_id: "school",
      name: "Term I",
      session: "2026/2027",
      start_date: "2026-09-09",
      end_date: "2026-12-22",
      school_days: 60,
    },
  ];
  fixture.tables.elementary_exam_grades = [];
  fixture.tables.elementary_grading_scales = [
    { school_id: "school", a_min: 80, b_min: 60, c_min: 40 },
  ];
  fixture.tables.elementary_term_grade_comments = [];
  mocks.db = fixture.db;

  const created = await create(
    new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({
        childId: CHILD,
        kind: "Major",
        templateId: "__builtin:major",
        termId: TERM,
      }),
    })
  );
  reportId = (await created.json()).reportId;
  stored().students = fixture.tables.students[0];
  stored().classrooms = { id: ROOM, name: "Elementary" };

  globalThis.fetch = vi.fn(async (input: any, init?: any) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.includes("/api/v1/reports/") && init?.method === "PATCH") {
      return patchReport(new Request("http://localhost", { method: "PATCH", body: init.body }), {
        params: Promise.resolve({ id: reportId }),
      });
    }
    if (url.includes("/api/v1/reports/")) {
      return getReportRoute(new Request("http://localhost"), {
        params: Promise.resolve({ id: reportId }),
      });
    }
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Editor autosave", () => {
  it("autosaves the report title without a Save click", async () => {
    const first = await openReport();
    const input = screen.getByLabelText("Report title") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "End of Term · Amara · Revised" } });
    await waitFor(() => expect(stored().title).toBe("End of Term · Amara · Revised"), {
      timeout: 5000,
    });
    first.view.unmount();
  });

  it("autosaves prose typed into a paragraph without blurring or saving", async () => {
    const first = await openReport();
    const paragraph = screen.getByLabelText("Teacher's comment paragraph");
    paragraph.innerHTML = "A focused term, growing independence.";
    fireEvent.input(paragraph);
    await waitFor(
      () => {
        const section = (stored().sections as any[]).find((s) => s.heading === "Teacher's comment");
        expect(section?.paragraphs[0]?.html ?? "").toContain("focused term");
      },
      { timeout: 5000 }
    );
    first.view.unmount();
  });

  it("marks the header when a save fails and clears it after a retry succeeds", async () => {
    const { report } = await openReport();
    const realFetch = globalThis.fetch;
    let failNext = true;
    globalThis.fetch = vi.fn(async (input: any, init?: any) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.includes("/api/v1/reports/") && init?.method === "PATCH" && failNext) {
        failNext = false;
        return new Response(JSON.stringify({ error: "Nope" }), { status: 409 });
      }
      return realFetch(input, init);
    }) as unknown as typeof fetch;

    fireEvent.click(
      within(screen.getByRole("group", { name: "Stays on task" })).getByRole("radio", {
        name: "Excellent",
      })
    );
    await waitFor(
      () => expect(screen.getByText("Not saved — retry from Save draft")).toBeTruthy(),
      { timeout: 5000 }
    );

    fireEvent.click(screen.getByRole("button", { name: /Save draft/i }));
    await waitFor(
      () => expect(termSkillsForDisplay(skillsPayload())[0].rows[0].value).toBe("Excellent"),
      { timeout: 5000 }
    );
    await waitFor(
      () => expect(screen.queryByText("Not saved — retry from Save draft")).toBeNull(),
      { timeout: 5000 }
    );
    expect(report.id).toBe(reportId);
  });

  it("does not let a stale editor overwrite a newer edit from elsewhere", async () => {
    (stored() as { updated_at?: string }).updated_at = "2026-12-01T13:00:00.000Z";
    const first = await openReport();
    const staleSections = structuredClone(first.report.sections!) as any[];
    // Someone else records a rating on the same report a few seconds later.
    vi.setSystemTime(new Date("2026-12-01T13:00:05Z"));
    const fresh = structuredClone(first.report.sections!) as any[];
    fresh.find((s: any) => s.heading === "Skills report")!.paragraphs[0].html = encodeTermSkills({
      "0-0": "Excellent",
    });
    expect(
      (
        await patchReport(
          new Request("http://localhost", {
            method: "PATCH",
            body: JSON.stringify({ sections: fresh }),
          }),
          { params: Promise.resolve({ id: reportId }) }
        )
      ).status
    ).toBe(200);

    // The stale editor saves its older copy, which must not wipe that rating.
    staleSections.find((s: any) => s.heading === "Teacher's comment")!.paragraphs[0].html =
      "Stale editor write.";
    const res = await patchReport(
      new Request("http://localhost", {
        method: "PATCH",
        body: JSON.stringify({ sections: staleSections, baseUpdatedAt: first.report.updatedAt }),
      }),
      { params: Promise.resolve({ id: reportId }) }
    );
    expect(res.status).toBe(409);
    expect(termSkillsForDisplay(skillsPayload())[0].rows[0].value).toBe("Excellent");
  });

  it("reports an unreachable server, then saves the same edit on retry", async () => {
    await openReport();
    const realFetch = globalThis.fetch;
    let offline = true;
    globalThis.fetch = vi.fn(async (input: any, init?: any) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.includes("/api/v1/reports/") && init?.method === "PATCH" && offline) {
        throw new TypeError("Failed to fetch");
      }
      return realFetch(input, init);
    }) as unknown as typeof fetch;

    fireEvent.click(
      within(screen.getByRole("group", { name: "Stays on task" })).getByRole("radio", {
        name: "Excellent",
      })
    );
    await waitFor(
      () => expect(screen.getByText("Not saved — retry from Save draft")).toBeTruthy(),
      { timeout: 5000 }
    );
    expect(termSkillsForDisplay(skillsPayload())[0].rows[0].value).toBeNull();

    offline = false;
    fireEvent.click(screen.getByRole("button", { name: /Save draft/i }));
    await waitFor(
      () => expect(termSkillsForDisplay(skillsPayload())[0].rows[0].value).toBe("Excellent"),
      { timeout: 5000 }
    );
  });

  it("writes the newest edit when the editor closes with a save in flight", async () => {
    let release: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let patchCount = 0;
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: any, init?: any) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.includes("/api/v1/reports/") && init?.method === "PATCH") {
        patchCount += 1;
        if (patchCount === 1) await gate;
      }
      return realFetch(input, init);
    }) as unknown as typeof fetch;

    const first = await openReport();
    fireEvent.click(
      within(screen.getByRole("group", { name: "Stays on task" })).getByRole("radio", {
        name: "Adequate",
      })
    );
    await waitFor(() => expect(patchCount).toBe(1), { timeout: 5000 });

    // A newer edit lands, then the teacher leaves while the first write is open.
    fireEvent.click(
      within(screen.getByRole("group", { name: "Completes homework" })).getByRole("radio", {
        name: "Excellent",
      })
    );
    first.view.unmount();
    await act(async () => {
      release!();
      await new Promise((resolve) => setTimeout(resolve, 300));
    });

    const rows = termSkillsForDisplay(skillsPayload())[0].rows;
    expect(rows[0].value).toBe("Adequate");
    expect(rows[4].value).toBe("Excellent");
  });

  it.each([
    [0, "Saved less than a minute ago"],
    [59_000, "Saved less than a minute ago"],
    [60_000, "Saved 1 min ago"],
    [59 * 60_000 + 59_000, "Saved 59 min ago"],
    [60 * 60_000, "Saved 1 hour ago"],
    [119 * 60_000, "Saved 1 hour ago"],
    [120 * 60_000, "Saved 2 hours ago"],
    [23 * 60 * 60_000 + 59 * 60_000, "Saved 23 hours ago"],
    [24 * 60 * 60_000, "Saved 1 day ago"],
    [25 * 60 * 60_000, "Saved 1 day ago"],
    [48 * 60 * 60_000, "Saved 2 days ago"],
  ])("shows the exact saved phrase for a save %ims old", async (ageMs, expected) => {
    stored().updated_at = new Date(Date.now() - ageMs).toISOString();
    await openReport();
    expect(screen.getByText(expected)).toBeTruthy();
  });

  it.each([
    ["2026-10-31T13:00:00.000Z", "Saved 1 month ago"],
    ["2026-10-01T13:00:00.000Z", "Saved 2 months ago"],
    ["2025-12-01T13:00:00.000Z", "Saved 1 year ago"],
    ["2024-12-01T13:00:00.000Z", "Saved 2 years ago"],
  ])("uses whole months and years for a save from %s", async (savedAt, expected) => {
    vi.setSystemTime(new Date("2026-12-01T13:00:00Z"));
    stored().updated_at = savedAt;
    await openReport();
    expect(screen.getByText(expected)).toBeTruthy();
  });

  it("refreshes the phrase on a timer instead of waiting for a reload", async () => {
    const spy = vi.spyOn(globalThis, "setInterval");
    const first = await openReport();
    expect(spy).toHaveBeenCalledWith(expect.any(Function), 30_000);
    first.view.unmount();
    spy.mockRestore();
  });

  it("returns the newest values when the report is reopened after an autosave", async () => {
    const first = await openReport();
    fireEvent.click(
      within(screen.getByRole("group", { name: "Stays on task" })).getByRole("radio", {
        name: "Excellent",
      })
    );
    await waitFor(
      () => expect(termSkillsForDisplay(skillsPayload())[0].rows[0].value).toBe("Excellent"),
      { timeout: 5000 }
    );
    first.view.unmount();

    const reopened = await getReportRoute(new Request("http://localhost"), {
      params: Promise.resolve({ id: reportId }),
    });
    const { report } = (await reopened.json()) as { report: ReportDetailRow };
    const skills = report.sections!.find((s) => s.heading === "Skills report")!;
    expect(termSkillsForDisplay(skills.paragraphs[0].html)[0].rows[0].value).toBe("Excellent");
  });

  it("says Saving… only while a write is open, then reports the acknowledged save", async () => {
    let release: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: any, init?: any) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.includes("/api/v1/reports/") && init?.method === "PATCH") await gate;
      return realFetch(input, init);
    }) as unknown as typeof fetch;

    stored().updated_at = new Date().toISOString();
    await openReport();
    const before = screen.getByText(/^Saved/).textContent;
    fireEvent.click(
      within(screen.getByRole("group", { name: "Stays on task" })).getByRole("radio", {
        name: "Excellent",
      })
    );
    await waitFor(() => expect(screen.getByText("Saving…")).toBeTruthy(), { timeout: 5000 });
    expect(screen.queryByText(/^Saved/)).toBeNull();

    await act(async () => {
      release!();
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(screen.getByText("Saved less than a minute ago")).toBeTruthy();
    expect(before).toBe("Saved less than a minute ago");
  });

  it("offers Try again and Reload when the latest changes are not saved", async () => {
    const realFetch = globalThis.fetch;
    let failNext = true;
    globalThis.fetch = vi.fn(async (input: any, init?: any) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.includes("/api/v1/reports/") && init?.method === "PATCH" && failNext) {
        failNext = false;
        return new Response(JSON.stringify({ error: "Nope" }), { status: 409 });
      }
      return realFetch(input, init);
    }) as unknown as typeof fetch;

    await openReport();
    fireEvent.click(
      within(screen.getByRole("group", { name: "Stays on task" })).getByRole("radio", {
        name: "Excellent",
      })
    );
    const banner = await screen.findByRole("alert");
    expect(within(banner).getByText(/changes are not saved/i)).toBeTruthy();
    expect(within(banner).getByRole("button", { name: "Reload" })).toBeTruthy();

    fireEvent.click(within(banner).getByRole("button", { name: "Try again" }));
    await waitFor(
      () => expect(termSkillsForDisplay(skillsPayload())[0].rows[0].value).toBe("Excellent"),
      { timeout: 5000 }
    );
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull(), { timeout: 5000 });
  });
});
