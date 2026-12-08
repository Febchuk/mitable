// @vitest-environment jsdom
import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ReportsListView } from "@/app/app/reports/reports-list-view";
import type { ReportListRow } from "@/lib/queries/reports";
import { ReportTypePicker } from "@/components/montessori/new-report/report-type-picker";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/app/reports",
  useSearchParams: () => new URLSearchParams(""),
}));

vi.mock("@/lib/capture/draft-capture-storage", () => ({
  readStoredDraftCapture: vi.fn(() => null),
  clearStoredDraftCapture: vi.fn(),
}));

function listRow(overrides: Partial<ReportListRow>): ReportListRow {
  return {
    id: "r-major",
    studentId: "stu-1",
    studentName: "Ada Okafor",
    classroomId: "cls-1",
    classroomName: "Casa 1",
    reportType: "major",
    reportDate: "2026-11-30",
    periodStart: "2026-09-01",
    periodEnd: "2026-12-05",
    status: "draft",
    title: "Term II Report",
    aiScore: null,
    aiFlags: null,
    aiReasoning: null,
    aiScoredAt: null,
    createdAt: "2026-11-30T09:00:00Z",
    updatedAt: "2026-11-30T12:00:00Z",
    ...overrides,
  };
}

describe("end-of-term report labelling", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ rows: [], counts: {} }), { status: 200 }))
    );
  });

  it.each(["teacher", "admin"] as const)(
    "offers an End-of-term option in the %s reports Show dropdown",
    (variant) => {
      render(<ReportsListView reports={[listRow({})]} variant={variant} />);
      const show = screen.getByRole("combobox", { name: "Show" }) as HTMLSelectElement;
      const labels = Array.from(show.options).map((o) => o.textContent);
      expect(labels).toContain("End-of-term");
      expect(labels).not.toContain("Major");
      expect(show.querySelector('option[value="major"]')?.textContent).toBe("End-of-term");
      cleanup();
    }
  );

  it("labels a major report row as End-of-term, not Major", () => {
    render(
      <ReportsListView
        reports={[listRow({}), listRow({ id: "r-daily", reportType: "daily", title: "Daily" })]}
        variant="admin"
      />
    );
    expect(screen.getAllByText("End-of-term").length).toBeGreaterThan(0);
    expect(screen.queryByText("Major")).toBeNull();

    const show = screen.getByRole("combobox", { name: "Show" }) as HTMLSelectElement;
    fireEvent.change(show, { target: { value: "major" } });
    expect(screen.getByText("Term II Report")).toBeTruthy();
    expect(screen.queryByText("Daily", { selector: "div" })).toBeNull();
  });

  it("offers End-of-term in the new-report type picker", () => {
    render(<ReportTypePicker selected={null} onPick={() => {}} />);
    const group = screen.getByRole("radiogroup", { name: "Report type" });
    expect(within(group).getByRole("radio", { name: /^End-of-term/ })).toBeTruthy();
    expect(within(group).queryByRole("radio", { name: /^Major/ })).toBeNull();
  });
});
