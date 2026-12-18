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

describe("Skills report ratings", () => {
  it("keeps a rating through autosave, save, and reopen", async () => {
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
    fireEvent.click(screen.getByRole("button", { name: /Save draft/i }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    first.view.unmount();
    cleanup();

    await openReport();
    const reopened = within(screen.getByRole("group", { name: "Stays on task" })).getByRole(
      "radio",
      { name: "Excellent" }
    ) as HTMLInputElement;
    expect(reopened.checked).toBe(true);
  });

  it("preserves blank ratings and unrelated answers in the same save", async () => {
    const { report } = await openReport();
    const sections = structuredClone(report.sections!) as any[];
    sections.find((s: any) => s.heading === "Skills report")!.paragraphs[0].html = encodeTermSkills(
      { "1-0": "Frequently" }
    );
    sections.find((s: any) => s.heading === "Teacher's comment")!.paragraphs[0].html =
      "A steady, thoughtful term.";

    const res = await patchReport(
      new Request("http://localhost", {
        method: "PATCH",
        body: JSON.stringify({ sections, body: "x" }),
      }),
      { params: Promise.resolve({ id: reportId }) }
    );
    expect(res.status).toBe(200);

    const groups = termSkillsForDisplay(skillsPayload());
    expect(groups[1].rows[0].value).toBe("Frequently");
    expect(groups[0].rows[0].value).toBeNull();
    expect(
      (stored().sections as any[]).find((s) => s.heading === "Teacher's comment")!.paragraphs[0]
        .html
    ).toBe("A steady, thoughtful term.");
  });

  it("does not blank a rating when the drafting assistant replies with an older copy", async () => {
    let finishDraft: (value: Response) => void = () => {};
    const draftReply = new Promise<Response>((resolve) => {
      finishDraft = resolve;
    });
    globalThis.fetch = vi.fn(async (input: any, init?: any) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.endsWith("/draft") && init?.method === "POST") return draftReply;
      if (url.includes("/api/v1/reports/") && init?.method === "PATCH") {
        return patchReport(new Request("http://localhost", { method: "PATCH", body: init.body }), {
          params: Promise.resolve({ id: reportId }),
        });
      }
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;

    const res = await getReportRoute(new Request("http://localhost"), {
      params: Promise.resolve({ id: reportId }),
    });
    const { report } = (await res.json()) as { report: ReportDetailRow };
    // Force the "empty draft" autofill path: no body, only blank ratings.
    render(<ReportDetail report={{ ...report, body: null }} />);

    fireEvent.click(
      within(screen.getByRole("group", { name: "Stays on task" })).getByRole("radio", {
        name: "Adequate",
      })
    );
    await act(async () => {});

    // The agent finishes later and returns the pre-edit sections.
    await act(async () => {
      finishDraft(
        new Response(JSON.stringify({ report: { ...report, body: null } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );
      await new Promise((resolve) => setTimeout(resolve, 30));
    });

    await waitFor(() => expect(screen.queryByText("Drafting with assistant…")).toBeNull(), {
      timeout: 3000,
    });
    const radio = within(screen.getByRole("group", { name: "Stays on task" })).getByRole("radio", {
      name: "Adequate",
    }) as HTMLInputElement;
    expect(radio.checked).toBe(true);
    await waitFor(
      () => expect(termSkillsForDisplay(skillsPayload())[0].rows[0].value).toBe("Adequate"),
      { timeout: 3000 }
    );
  });

  it("retries the pending rating when Save draft is clicked after a failed autosave", async () => {
    let patchCalls = 0;
    globalThis.fetch = vi.fn(async (input: any, init?: any) => {
      const url = typeof input === "string" ? input : input.url;
      if (init?.method === "PATCH") {
        patchCalls++;
        if (patchCalls === 1)
          return new Response(JSON.stringify({ error: "This report changed while saving." }), {
            status: 409,
          });
        return patchReport(new Request("http://localhost", { method: "PATCH", body: init.body }), {
          params: Promise.resolve({ id: reportId }),
        });
      }
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;

    await openReport();
    fireEvent.click(
      within(screen.getByRole("group", { name: "Stays on task" })).getByRole("radio", {
        name: "Excellent",
      })
    );
    await waitFor(() => expect(patchCalls).toBe(1), { timeout: 3000 });
    await act(async () => {});

    fireEvent.click(screen.getByRole("button", { name: /Save draft/i }));
    await waitFor(() => expect(patchCalls).toBe(2), { timeout: 3000 });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(termSkillsForDisplay(skillsPayload())[0].rows[0].value).toBe("Excellent");
  });

  it("serializes a Save draft click behind an in-flight autosave", async () => {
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

    await openReport();
    fireEvent.click(
      within(screen.getByRole("group", { name: "Stays on task" })).getByRole("radio", {
        name: "Excellent",
      })
    );
    await waitFor(() => expect(patchCount).toBe(1), { timeout: 5000 });

    // A second edit plus Save draft land while the first PATCH is unresolved:
    // they must queue behind it instead of racing the updated_at guard.
    fireEvent.click(
      within(screen.getByRole("group", { name: "Completes homework" })).getByRole("radio", {
        name: "Adequate",
      })
    );
    fireEvent.click(screen.getByRole("button", { name: /Save draft/i }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(patchCount).toBe(1);

    await act(async () => {
      release!();
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    expect(patchCount).toBe(2);

    const rows = termSkillsForDisplay(skillsPayload())[0].rows;
    expect(rows[0].value).toBe("Excellent");
    expect(rows[4].value).toBe("Adequate");
  });

  it("saves a queued rating when the editor unmounts before the debounce fires", async () => {
    const first = await openReport();
    fireEvent.click(
      within(screen.getByRole("group", { name: "Stays on task" })).getByRole("radio", {
        name: "Excellent",
      })
    );
    await act(async () => {});
    first.view.unmount();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(termSkillsForDisplay(skillsPayload())[0].rows[0].value).toBe("Excellent");
  });

  it("saves a queued rating when the tab is hidden before the debounce fires", async () => {
    await openReport();
    fireEvent.click(
      within(screen.getByRole("group", { name: "Stays on task" })).getByRole("radio", {
        name: "Adequate",
      })
    );
    await act(async () => {});
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(termSkillsForDisplay(skillsPayload())[0].rows[0].value).toBe("Adequate");
  });
});

describe("Director's comment", () => {
  it("lets an admin paste a multiline comment into a draft and persists it", async () => {
    mocks.role = "admin";
    await openReport({ variant: "admin" });
    const box = screen.getByRole("textbox", {
      name: DIRECTOR_COMMENT_HEADING,
    }) as HTMLTextAreaElement;
    const pasted = "Line one of the review.\nLine two.\n\nLine four.";
    fireEvent.change(box, { target: { value: pasted } });
    await act(async () => {});
    await waitFor(() => expect(directorPayload()).toContain("Line one of the review."), {
      timeout: 3000,
    });
    expect(directorPayload()).toContain("<br>Line two.");
    expect(directorPayload()).toContain("<br><br>Line four.");
  });

  it("lets the teacher who edits the report author the comment and keeps it through reopen", async () => {
    mocks.role = "teacher";
    const first = await openReport({ canEditDirectorComment: true });
    const box = screen.getByRole("textbox", {
      name: DIRECTOR_COMMENT_HEADING,
    }) as HTMLTextAreaElement;
    const pasted = ["Line one of the teacher's write-up.", "Line two."].join("\n");
    fireEvent.change(box, { target: { value: pasted } });
    await act(async () => {});
    await waitFor(
      () => expect(directorPayload()).toContain("Line one of the teacher's write-up."),
      {
        timeout: 5000,
      }
    );
    expect(directorPayload()).toContain("<br>Line two.");
    expect(stored().body).toContain("Line one of the teacher's write-up.");
    first.view.unmount();
    cleanup();

    await openReport({ canEditDirectorComment: true });
    const reopened = screen.getByRole("textbox", {
      name: DIRECTOR_COMMENT_HEADING,
    }) as HTMLTextAreaElement;
    expect(reopened.value).toContain("Line one of the teacher's write-up.");
    expect(reopened.value).toContain("Line two.");
  });

  it("keeps the field read-only for a teacher who cannot author it", async () => {
    await openReport();
    expect(screen.queryByRole("textbox", { name: DIRECTOR_COMMENT_HEADING })).toBeNull();
    expect(screen.getByText(/added before the report is published/i)).toBeTruthy();
  });

  it("lets a teacher remove the director's comment on an end-of-term report", async () => {
    const { report } = await openReport();
    const sections = structuredClone(report.sections!) as any[];
    sections.splice(
      sections.findIndex((s: any) => s.heading === DIRECTOR_COMMENT_HEADING),
      1
    );
    const patched = await patchReport(
      new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ sections }) }),
      { params: Promise.resolve({ id: reportId }) }
    );
    expect(patched.status).toBe(200);
  });

  it("does not let a teacher remove the director's comment on other reports", async () => {
    stored().report_type = "daily";
    const res = await getReportRoute(new Request("http://localhost"), {
      params: Promise.resolve({ id: reportId }),
    });
    const { report } = (await res.json()) as { report: ReportDetailRow };
    const sections = structuredClone(report.sections!) as any[];
    sections.splice(
      sections.findIndex((s: any) => s.heading === DIRECTOR_COMMENT_HEADING),
      1
    );
    const patched = await patchReport(
      new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ sections }) }),
      { params: Promise.resolve({ id: reportId }) }
    );
    expect(patched.status).toBe(403);
  });

  it("keeps the director's comment admin-only on reports that are not end-of-term", async () => {
    stored().report_type = "daily";
    const res = await getReportRoute(new Request("http://localhost"), {
      params: Promise.resolve({ id: reportId }),
    });
    const { report } = (await res.json()) as { report: ReportDetailRow };
    const sections = structuredClone(report.sections!) as any[];
    sections.find((s: any) => s.heading === DIRECTOR_COMMENT_HEADING)!.paragraphs[0].html =
      "Written by a teacher.";
    const patched = await patchReport(
      new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ sections }) }),
      { params: Promise.resolve({ id: reportId }) }
    );
    expect(patched.status).toBe(403);
    expect(directorPayload()).not.toContain("Written by a teacher.");
  });

  it("wires the teacher workspace to allow authoring only on end-of-term reports", async () => {
    // The page module is compiled with the classic JSX runtime under Vitest.
    (globalThis as unknown as { React: typeof React }).React = React;
    const { default: TeacherReportPage } = await import("@/app/app/reports/[id]/page");
    const endOfTerm = await TeacherReportPage({ params: Promise.resolve({ id: reportId }) });
    expect(
      (endOfTerm as { props: { canEditDirectorComment?: boolean } }).props.canEditDirectorComment
    ).toBe(true);

    stored().report_type = "incident";
    const incident = await TeacherReportPage({ params: Promise.resolve({ id: reportId }) });
    expect(
      (incident as { props: { canEditDirectorComment?: boolean } }).props.canEditDirectorComment
    ).toBe(false);
  });

  it("keeps the director's comment locked once the report is published", async () => {
    stored().status = "sent";
    const res = await getReportRoute(new Request("http://localhost"), {
      params: Promise.resolve({ id: reportId }),
    });
    const { report } = (await res.json()) as { report: ReportDetailRow };
    const sections = structuredClone(report.sections!) as any[];
    sections.find((s: any) => s.heading === DIRECTOR_COMMENT_HEADING)!.paragraphs[0].html =
      "Added after publishing.";
    const patched = await patchReport(
      new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ sections }) }),
      { params: Promise.resolve({ id: reportId }) }
    );
    expect(patched.status).toBe(409);
    expect(directorPayload()).not.toContain("Added after publishing.");
  });
});

describe("editing after saving", () => {
  it("shows an Edit affordance on a saved end-of-term draft and keeps it editable", async () => {
    await openReport();
    const edit = screen.getByRole("button", { name: "Edit" });
    fireEvent.click(edit);
    expect(screen.getByLabelText("Report title")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Save draft/i })).toBeTruthy();
  });

  it("keeps a legacy awaiting-review end-of-term report editable without a return to draft", async () => {
    stored().status = "submitted_for_review";
    const res = await getReportRoute(new Request("http://localhost"), {
      params: Promise.resolve({ id: reportId }),
    });
    const { report } = (await res.json()) as { report: ReportDetailRow };
    const sections = structuredClone(report.sections!) as any[];
    sections.find((s: any) => s.heading === "Skills report")!.paragraphs[0].html = encodeTermSkills(
      {
        "0-1": "Adequate",
      }
    );
    const patched = await patchReport(
      new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ sections }) }),
      { params: Promise.resolve({ id: reportId }) }
    );
    expect(patched.status).toBe(200);
    expect(stored().status).toBe("submitted_for_review");
    expect(termSkillsForDisplay(skillsPayload())[0].rows[1].value).toBe("Adequate");
  });

  it("keeps published reports immutable", async () => {
    stored().status = "sent";
    const patched = await patchReport(
      new Request("http://localhost", {
        method: "PATCH",
        body: JSON.stringify({ title: "Rewritten after publishing" }),
      }),
      { params: Promise.resolve({ id: reportId }) }
    );
    expect(patched.status).toBe(409);
    expect(stored().title).not.toBe("Rewritten after publishing");
  });

  it("still refuses edits from a teacher outside the report's classroom", async () => {
    mocks.classroomAllowed = false;
    const patched = await patchReport(
      new Request("http://localhost", {
        method: "PATCH",
        body: JSON.stringify({ title: "Not mine" }),
      }),
      { params: Promise.resolve({ id: reportId }) }
    );
    expect(patched.status).toBe(403);
  });
});
