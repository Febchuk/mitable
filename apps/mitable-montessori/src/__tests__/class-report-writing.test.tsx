// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NewReportModal } from "@/components/montessori/new-report/new-report-modal";
import { NewReportMobile } from "@/components/montessori/new-report/new-report-mobile";
import { ClassChildSwitcher } from "@/components/montessori/report-detail/class-child-switcher";
import { buildReportFolders } from "@/lib/reports/report-folders";
import {
  inSameClassBatch,
  pickReportPerChild,
  type ClassBatchAnchor,
  type ClassBatchCandidate,
  type ClassChildrenResponse,
} from "@/lib/reports/class-batch";

const push = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/montessori/primitives", () => ({
  ToastBus: { push: (input: unknown) => toast(input) },
}));
vi.mock("@/lib/navigation-feedback", () => ({ startNavigationFeedback: vi.fn() }));

void React;

beforeEach(() => {
  push.mockReset();
  toast.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const anchor: ClassBatchAnchor = {
  classroomId: "room",
  reportType: "major",
  reportDate: "2026-12-10",
  termId: "term-1",
  periodStart: "2026-09-09",
  periodEnd: "2026-12-18",
};

function candidate(over: Partial<ClassBatchCandidate>): ClassBatchCandidate {
  return {
    id: "r",
    studentId: "ada",
    classroomId: "room",
    reportType: "major",
    reportDate: "2026-12-11",
    termId: "term-1",
    periodStart: "2026-09-09",
    periodEnd: "2026-12-18",
    status: "draft",
    createdByUserId: "teacher",
    updatedAt: "2026-12-11T10:00:00Z",
    ...over,
  };
}

describe("class batch matching", () => {
  it("groups end-of-term reports by term and daily reports by day", () => {
    expect(inSameClassBatch(anchor, candidate({}))).toBe(true);
    expect(inSameClassBatch(anchor, candidate({ termId: "term-2" }))).toBe(false);
    expect(inSameClassBatch(anchor, candidate({ classroomId: "other" }))).toBe(false);
    expect(inSameClassBatch(anchor, candidate({ reportType: "daily" }))).toBe(false);
    const daily = { ...anchor, reportType: "daily", termId: null };
    expect(
      inSameClassBatch(daily, candidate({ reportType: "daily", reportDate: "2026-12-10" }))
    ).toBe(true);
    expect(
      inSameClassBatch(daily, candidate({ reportType: "daily", reportDate: "2026-12-11" }))
    ).toBe(false);
  });

  it("keeps one report per child, preferring the one furthest along", () => {
    const picked = pickReportPerChild(anchor, [
      candidate({ id: "stray-draft", status: "draft", updatedAt: "2026-12-12T00:00:00Z" }),
      candidate({ id: "sent", status: "sent", updatedAt: "2026-12-01T00:00:00Z" }),
      candidate({ id: "bea", studentId: "bea" }),
    ]);
    expect(picked.get("ada")?.id).toBe("sent");
    expect(picked.get("bea")?.id).toBe("bea");
  });
});

const roster = [
  { id: "ada", name: "Ada Okafor", age: "4y", tone: "clay" as const },
  { id: "bea", name: "Bea Chen", age: "4y", tone: "sage" as const },
];

const twoClasses = [
  { id: "blue", name: "Asia (Blue Team)", children: [{ id: "ada", fullName: "Ada Okafor" }] },
  { id: "red", name: "Asia (Red Team)", children: [] },
];

describe.each(["desktop", "mobile"])("New report on %s", (view) => {
  const renderFlow = (onSubmit: (p: unknown) => void, classes = [twoClasses[0]]) => {
    const props = { open: true, onClose: vi.fn(), onSubmit, roster, capturedToday: {}, classes };
    return view === "desktop"
      ? render(<NewReportModal {...props} />)
      : render(<NewReportMobile {...props} />);
  };

  it("asks which class when the teacher has more than one", () => {
    const onSubmit = vi.fn();
    renderFlow(onSubmit, twoClasses);
    fireEvent.click(screen.getByRole("radio", { name: /^Daily/ }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(
      (screen.getByRole("radio", { name: /Asia \(Red Team\).*No children/ }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /Asia \(Blue Team\).*1 child/ }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ childId: null, classroomId: "blue", kind: "Daily" })
    );
  });

  it("shows that the first report can take a minute", () => {
    const props = { open: true, onClose: vi.fn(), onSubmit: vi.fn(), roster, capturedToday: {} };
    if (view === "desktop") {
      render(<NewReportModal {...props} submitting startingMessage="Setting up Ada's report…" />);
    } else {
      render(<NewReportMobile {...props} submitting startingMessage="Setting up Ada's report…" />);
    }
    expect(screen.getByText("Setting up Ada's report…")).toBeTruthy();
    expect(screen.getByText(/can take up to a minute/)).toBeTruthy();
  });

  it("starts Daily reports for the whole class without asking for a child", () => {
    const onSubmit = vi.fn();
    renderFlow(onSubmit);
    expect(screen.queryByRole("button", { name: /Ada Okafor/ })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /^Daily/ }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ childId: null, kind: "Daily", templateId: "__builtin:daily" })
    );
  });

  it("still asks for one child for an incident", () => {
    const onSubmit = vi.fn();
    renderFlow(onSubmit);
    fireEvent.click(screen.getByRole("radio", { name: /^Incident/ }));
    fireEvent.click(screen.getByRole("button", { name: /Bea Chen/ }));
    if (view === "desktop") fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText(/Describe the incident for Bea/)).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

const classData: ClassChildrenResponse = {
  kind: "major",
  classroomId: "room",
  classroomName: "Asia (Blue Team)",
  canCreate: true,
  createRequest: { kind: "Major", templateId: "__default:major:room", termId: "term-1" },
  children: [
    {
      studentId: "ada",
      name: "Ada Okafor",
      reportId: "r-ada",
      status: "draft",
      lockedByOtherTeacher: false,
    },
    {
      studentId: "bea",
      name: "Bea Chen",
      reportId: "r-bea",
      status: "sent",
      lockedByOtherTeacher: false,
    },
    {
      studentId: "cal",
      name: "Cal Diaz",
      reportId: null,
      status: null,
      lockedByOtherTeacher: false,
    },
    {
      studentId: "dee",
      name: "Dee Eze",
      reportId: null,
      status: "draft",
      lockedByOtherTeacher: true,
    },
  ],
};

function stubFetch(created = "r-cal") {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/class-children")) return Response.json(classData);
    if (url === "/api/v1/reports" && init?.method === "POST") {
      return Response.json({ reportId: created });
    }
    return Response.json({}, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("editor child dropdown", () => {
  const renderSwitcher = (save = vi.fn(async () => true)) =>
    render(
      <ClassChildSwitcher
        reportId="r-ada"
        studentId="ada"
        reportHref={(id) => `/app/reports/${id}`}
        saveBeforeLeaving={save}
      />
    );

  it("lists the whole class with where each report stands", async () => {
    stubFetch();
    renderSwitcher();
    const select = (await screen.findByRole("combobox", {
      name: "Switch child",
    })) as HTMLSelectElement;
    const labels = Array.from(select.options).map((o) => [o.textContent, o.disabled]);
    expect(labels).toEqual([
      ["Ada Okafor · Draft", false],
      ["Bea Chen · Sent", false],
      ["Cal Diaz · Not started", false],
      ["Dee Eze · Another teacher's report", true],
    ]);
    expect(screen.getByText("Child 1 of 4")).toBeTruthy();
    expect(screen.getByText("Asia (Blue Team)")).toBeTruthy();
  });

  it("moves to the next child with Next, skipping nobody it can open", async () => {
    stubFetch();
    renderSwitcher();
    const next = await screen.findByRole("button", { name: "Next child: Bea Chen" });
    expect(
      (screen.getByRole("button", { name: "Previous child" }) as HTMLButtonElement).disabled
    ).toBe(true);
    fireEvent.click(next);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app/reports/r-bea"));
  });

  it("says so, with a retry, when the class list fails to load", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "boom" }, { status: 500 }))
    );
    renderSwitcher();
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn.t load the class list/);
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("explains a one-child class instead of hiding the bar", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ ...classData, children: [classData.children[0]] }))
    );
    renderSwitcher();
    expect(await screen.findByText(/only one child enrolled/)).toBeTruthy();
  });

  it("saves, then opens a child's existing report", async () => {
    const fetchMock = stubFetch();
    const save = vi.fn(async () => true);
    renderSwitcher(save);
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "bea" } });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app/reports/r-bea"));
    expect(save).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/v1/reports", expect.anything());
  });

  it("starts a report for a child with nothing written yet, for the same term", async () => {
    const fetchMock = stubFetch();
    renderSwitcher();
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "cal" } });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app/reports/r-cal"));
    const post = fetchMock.mock.calls.find(([url]) => url === "/api/v1/reports");
    expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({
      childId: "cal",
      kind: "Major",
      termId: "term-1",
      templateId: "__default:major:room",
    });
  });

  it("stays put when the current edits could not be saved", async () => {
    stubFetch();
    renderSwitcher(vi.fn(async () => false));
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "bea" } });
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(push).not.toHaveBeenCalled();
  });
});

describe("report folders", () => {
  const row = (over: Record<string, unknown>) => ({
    id: "x",
    studentName: "Ada Okafor",
    classroomId: "blue",
    classroomName: "Asia (Blue Team)",
    reportType: "daily",
    reportDate: "2026-12-18",
    periodStart: null,
    periodEnd: null,
    termId: null,
    termName: null,
    status: "draft",
    createdAt: "2026-12-18T10:00:00Z",
    ...over,
  });

  it("groups daily by day then class, end-of-term by term then class", () => {
    const folders = buildReportFolders([
      row({ id: "d1" }),
      row({ id: "d2", studentName: "Bea Chen" }),
      row({ id: "d3", classroomId: "red", classroomName: "Asia (Red Team)" }),
      row({ id: "d4", reportDate: "2026-12-17" }),
      row({
        id: "t1",
        reportType: "major",
        termId: "t",
        termName: "Term I",
        periodStart: "2026-09-09",
      }),
      row({ id: "i1", reportType: "incident" }),
    ]);
    expect(folders.daily.map((d) => d.label)).toEqual(["2026-12-18", "2026-12-17"]);
    expect(
      folders.daily[0].classes.map((c) => [c.classroomName, c.reports.map((r) => r.id)])
    ).toEqual([
      ["Asia (Blue Team)", ["d1", "d2"]],
      ["Asia (Red Team)", ["d3"]],
    ]);
    expect(folders.endOfTerm[0].label).toBe("Term I");
    expect(folders.other.map((r) => r.id)).toEqual(["i1"]);
  });
});
