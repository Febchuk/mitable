// @vitest-environment jsdom
/**
 * Admin end-of-term review desk: inline editing, save feedback, counts, the
 * single download (never with unsaved edits), and publish confirmation.
 * Runs against an in-memory service; nothing touches a database or sends email.
 */
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TermReviewDesk } from "@/app/admin/reports/term-review/term-review-desk";
import type { TermReviewService } from "@/app/admin/reports/term-review/desk-service";
import { DeskError } from "@/app/admin/reports/term-review/desk-service";
import type { ReportDetail } from "@/lib/queries/reports";
import type { TermReviewClass } from "@/lib/reports/term-review";
import { describeReportChanges, summarizeReportChanges } from "@/lib/audit/report-changes";

const ROOM = "room-1";
const TERM = {
  id: "term-1",
  name: "Term I",
  session: "2026/2027",
  schoolDays: 60,
  startDate: "2026-09-01",
  endDate: "2026-12-16",
  sortOrder: 1,
};

function report(id: string, name: string, status: ReportDetail["status"]): ReportDetail {
  return {
    id,
    studentId: `s-${id}`,
    studentName: name,
    classroomId: ROOM,
    classroomName: "Red Team",
    reportType: "major",
    reportDate: "2026-12-16",
    periodStart: "2026-09-01",
    periodEnd: "2026-12-16",
    status,
    title: "End of Term Report",
    body: null,
    sections: [{ id: "dc", heading: "Director's comment", paragraphs: [{ id: "dcp", html: "" }] }],
    templateId: null,
    termId: TERM.id,
    templateSectionMeta: { "Director's comment": { type: "director_comment" } },
    templateLogoUrl: null,
    authorName: "Teacher",
    createdByUserId: null,
    approvedByUserId: null,
    approvedAt: null,
    sentAt: status === "sent" ? "2026-12-10T10:00:00Z" : null,
    hasBeenSubmitted: false,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: `rev-${id}-0`,
    aiScore: null,
    aiFlags: null,
    aiReasoning: null,
    aiScoredAt: null,
  };
}

function classData(): TermReviewClass {
  return {
    classroom: { id: ROOM, name: "Red Team", elementary: false },
    term: { ...TERM, reportTitle: "End of Term Report · Term I" },
    children: [
      {
        studentId: "s-a",
        studentName: "Child Alpha",
        report: report("a", "Child Alpha", "draft"),
        otherReportIds: [],
        grades: null,
        termComment: null,
      },
      {
        studentId: "s-b",
        studentName: "Child Beta",
        report: report("b", "Child Beta", "sent"),
        otherReportIds: [],
        grades: null,
        termComment: null,
      },
      {
        studentId: "s-c",
        studentName: "Child Gamma",
        report: null,
        otherReportIds: [],
        grades: null,
        termComment: null,
      },
    ],
  };
}

let calls: string[];
let service: TermReviewService;
let saveGate: (() => void) | null;

function makeService(overrides: Partial<TermReviewService> = {}): TermReviewService {
  return {
    loadClass: vi.fn(async () => classData()),
    saveReport: vi.fn(async (id: string, patch) => {
      calls.push(`save:${id}:${patch.baseUpdatedAt}`);
      if (saveGate) await new Promise<void>((resolve) => (saveGate = resolve));
      return { updatedAt: `${patch.baseUpdatedAt}+` };
    }),
    loadReport: vi.fn(async () => report("a", "Child Alpha", "draft")),
    saveGrade: vi.fn(),
    saveTermComment: vi.fn(),
    refreshHeader: vi.fn(async () => ({ updated: 1, skipped: 0 })),
    loadChangelog: vi.fn(async () => []),
    preparePublish: vi.fn(async () => {
      calls.push("prepare");
      return {
        classroom: "Red Team",
        term: "Term I",
        reports: [{ id: "a", updatedAt: "rev-a-0+", status: "draft", studentName: "Child Alpha" }],
      };
    }),
    publish: vi.fn(async (input: { reports: Array<{ id: string }> }) => {
      calls.push("publish");
      return { outcomes: input.reports.map((row) => ({ id: row.id, ok: true })) };
    }),
    downloadUrl: () => "/download.zip",
    ...overrides,
  } as TermReviewService;
}

function renderDesk(initialClassroomId = ROOM) {
  return render(
    <TermReviewDesk
      classrooms={[
        { id: ROOM, name: "Red Team" },
        { id: "blue", name: "Blue Team" },
      ]}
      terms={[TERM, { ...TERM, id: "term-2", name: "Term II" }]}
      schoolName={null}
      initialClassroomId={initialClassroomId}
      initialTermId={TERM.id}
      previewOnly={false}
      service={service}
    />
  );
}

const alpha = () => screen.getByRole("region", { name: "Child Alpha end-of-term report" });
const typeDirector = (value: string) =>
  fireEvent.change(within(alpha()).getByLabelText("Director's comment"), { target: { value } });

beforeEach(() => {
  calls = [];
  saveGate = null;
  service = makeService();
  globalThis.fetch = vi.fn(async () => {
    calls.push("download");
    return new Response(new Blob(["zip"]), {
      status: 200,
      headers: { "content-disposition": 'attachment; filename="r.zip"' },
    });
  }) as unknown as typeof fetch;
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("review desk", () => {
  it("searches only after submitting the class and term, and lets the admin search again", async () => {
    const loadClass = vi.fn(async (classroomId: string, termId: string) => {
      const data = classData();
      if (classroomId === ROOM) return data;
      return {
        ...data,
        classroom: { ...data.classroom, name: "Blue Team", id: classroomId },
        term: { ...data.term, id: termId },
        children: [],
      };
    });
    service = makeService({ loadClass });
    renderDesk("");

    const classField = screen.getByLabelText("Class / team");
    const termField = screen.getByLabelText("Term");
    const search = screen.getByRole<HTMLButtonElement>("button", { name: "Search" });
    expect(search.disabled).toBe(true);
    fireEvent.change(classField, { target: { value: ROOM } });
    fireEvent.change(termField, { target: { value: TERM.id } });
    expect(loadClass).not.toHaveBeenCalled();
    fireEvent.click(search);
    expect(screen.getByRole("status").textContent).toContain("This can take up to a minute");
    await screen.findByRole("heading", { name: "Child Alpha" });
    expect(loadClass).toHaveBeenCalledTimes(1);
    expect(loadClass).toHaveBeenCalledWith(ROOM, TERM.id);

    fireEvent.change(classField, { target: { value: "blue" } });
    fireEvent.change(termField, { target: { value: "term-2" } });
    expect(loadClass).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("heading", { name: "Child Alpha" })).toBeNull();
    fireEvent.click(search);
    expect(await screen.findByText("This class has no children enrolled.")).toBeTruthy();
    expect(loadClass).toHaveBeenLastCalledWith("blue", "term-2");
  });

  it("says it is loading, then shows only the four counts", async () => {
    let release!: () => void;
    service = makeService({
      loadClass: vi.fn(
        () => new Promise<TermReviewClass>((resolve) => (release = () => resolve(classData())))
      ),
    });
    renderDesk();
    expect(screen.getByRole("status").textContent).toContain(
      "Loading class reports. This can take up to a minute."
    );
    await act(async () => release());
    const counts = await screen.findByLabelText(/Red Team/);
    expect(counts.textContent).toBe("3 students1 need review1 published1 no report");
    expect(screen.queryByText(/Download published only/)).toBeNull();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Child Alpha",
      "Child Beta",
      "Child Gamma",
    ]);
  });

  it("shows only the counts even when the term has no session or school days", async () => {
    service = makeService({
      loadClass: vi.fn(async () => {
        const data = classData();
        return { ...data, term: { ...data.term, session: null, schoolDays: null } };
      }),
    });
    renderDesk();
    const counts = await screen.findByLabelText(/Red Team/);
    expect(counts.parentElement!.textContent).toBe("3 students1 need review1 published1 no report");
    expect(screen.getByRole("button", { name: "Refresh titles and attendance" })).toBeTruthy();
    expect(screen.queryByText(/school days/i)).toBeNull();
  });

  it("shows a load failure with a retry", async () => {
    service = makeService({
      loadClass: vi.fn(async () => {
        throw new DeskError("Could not load this class", 500);
      }),
    });
    renderDesk();
    expect((await screen.findByRole("alert")).textContent).toContain("Could not load this class");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("autosaves inline edits one at a time, each from the last saved revision", async () => {
    renderDesk();
    await screen.findByRole("heading", { name: "Child Alpha" });
    saveGate = () => {};
    typeDirector("First");
    expect(within(alpha()).getByText("Unsaved changes")).toBeTruthy();
    await waitFor(() => expect(calls).toEqual(["save:a:rev-a-0"]));
    expect(within(alpha()).getByText(/Saving/)).toBeTruthy();
    typeDirector("First and second");
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(calls).toEqual(["save:a:rev-a-0"]);
    const release = saveGate!;
    saveGate = null;
    await act(async () => release());
    await waitFor(() => expect(calls).toEqual(["save:a:rev-a-0", "save:a:rev-a-0+"]));
    await waitFor(() => expect(within(alpha()).getByText("Saved")).toBeTruthy());
  });

  it("keeps published reports read-only", async () => {
    renderDesk();
    const beta = await screen.findByRole("region", { name: "Child Beta end-of-term report" });
    expect(within(beta).getByText(/Published/)).toBeTruthy();
    expect((within(beta).getByLabelText("Report title") as HTMLInputElement).readOnly).toBe(true);
    expect(within(beta).queryByLabelText("Director's comment")?.tagName).not.toBe("TEXTAREA");
    expect(within(beta).queryByRole("button", { name: /Add section/ })).toBeNull();
  });

  it("refreshes an open changelog after a save, not when typing begins", async () => {
    const entry = {
      at: "2026-12-16T12:00:00Z",
      actor: "Review Admin",
      summary: "Edited the Director's comment",
    };
    let saved = false;
    const loadChangelog = vi.fn(async () => (saved ? [entry] : []));
    service = makeService({
      loadChangelog,
      saveReport: vi.fn(async () => {
        saved = true;
        return { updatedAt: "rev-a-1" };
      }),
    });
    renderDesk();
    await screen.findByRole("heading", { name: "Child Alpha" });
    fireEvent.click(within(alpha()).getByRole("button", { name: "Changelog" }));
    await within(alpha()).findByText(/No saved changes yet/);
    typeDirector("Saved in the report");
    expect(loadChangelog).toHaveBeenCalledTimes(1);
    expect(await within(alpha()).findByText(entry.summary)).toBeTruthy();
    expect(loadChangelog).toHaveBeenCalledTimes(2);
  });

  it("saves a pending edit before downloading", async () => {
    renderDesk();
    await screen.findByRole("heading", { name: "Child Alpha" });
    typeDirector("Typed just now");
    fireEvent.click(screen.getByRole("button", { name: "Download reports" }));
    await waitFor(() => expect(calls).toEqual(["save:a:rev-a-0", "download"]));
  });

  it("refuses to download while an edit cannot be saved", async () => {
    service = makeService({
      saveReport: vi.fn(async () => {
        throw new DeskError("Couldn't save", 500);
      }),
    });
    renderDesk();
    await screen.findByRole("heading", { name: "Child Alpha" });
    typeDirector("Will fail");
    fireEvent.click(screen.getByRole("button", { name: "Download reports" }));
    await waitFor(() => expect(within(alpha()).getByText("Not saved")).toBeTruthy());
    expect(calls).not.toContain("download");
  });

  it("publishes only after the confirmation, and cancel sends nothing", async () => {
    renderDesk();
    await screen.findByRole("heading", { name: "Child Alpha" });
    typeDirector("Last edit");
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText(/emails each report to that child/);
    expect(calls).toEqual(["save:a:rev-a-0", "prepare"]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls).not.toContain("publish");

    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    const again = await screen.findByRole("dialog");
    fireEvent.click(await within(again).findByRole("button", { name: "Publish 1 report" }));
    await within(again).findByText("1 of 1 reports published to parents.");
    expect(calls.filter((call) => call === "publish")).toHaveLength(1);
  });

  it("closes the confirmation with Escape", async () => {
    renderDesk();
    await screen.findByRole("heading", { name: "Child Alpha" });
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    await screen.findByRole("dialog");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("changelog summaries", () => {
  const s = (heading: string, html: string) => ({ heading, paragraphs: [{ html }] });
  it("names the sections a save changed", () => {
    const changes = summarizeReportChanges(
      [s("Teacher's comment", "a"), s("Attendance", "x"), s("Old", "o")],
      [s("Teacher's comment", "b"), s("Attendance", "x"), s("New", "n")],
      true
    );
    expect(describeReportChanges(changes)).toBe(
      "Retitled the report. Edited “Teacher's comment”. Added “New”. Removed “Old”"
    );
  });
  it("records nothing when nothing changed", () => {
    expect(
      describeReportChanges(summarizeReportChanges([s("A", "x")], [s("A", "x")], false))
    ).toBeNull();
  });
});
