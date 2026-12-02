// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  ParentReportActions,
  ParentReportCardDownloadButton,
} from "@/components/parents/report-export-actions";
import { ParentPortalShell } from "@/components/parents/parent-portal-shell";
import { ParentReportView } from "@/components/parents/parent-report-view";
import { ReportDetail } from "@/components/montessori/report-detail";
import { ReportsListView } from "@/app/app/reports/reports-list-view";
import type { ReportDetail as ReportDetailRow, ReportListRow } from "@/lib/queries/reports";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/parents/reports/r1",
  useSearchParams: () => new URLSearchParams("child=stu-1"),
  notFound: () => {
    throw new Error("notFound");
  },
}));

vi.mock("@/lib/capture/draft-capture-storage", () => ({
  readStoredDraftCapture: vi.fn(() => null),
  clearStoredDraftCapture: vi.fn(),
}));

const BASE_REPORT: ReportDetailRow = {
  id: "r1",
  studentId: "stu-1",
  studentName: "Ada Okafor",
  classroomId: "cls-1",
  classroomName: "Casa 1",
  reportType: "daily",
  reportDate: "2026-11-30",
  periodStart: "2026-11-30",
  periodEnd: "2026-11-30",
  status: "draft",
  title: "Ada Friday Report",
  body: null,
  sections: [
    {
      id: "s-lang",
      heading: "Language",
      paragraphs: [{ id: "p-lang", html: "Worked with movable alphabet." }],
    },
  ],
  templateId: null,
  templateSectionMeta: {},
  templateLogoUrl: null,
  authorName: "Ms. Amaka",
  createdByUserId: "u1",
  approvedByUserId: null,
  approvedAt: null,
  sentAt: null,
  aiScore: null,
  aiFlags: null,
  aiReasoning: null,
  aiScoredAt: null,
  createdAt: "2026-11-30T09:00:00Z",
  updatedAt: "2026-11-30T12:00:00Z",
  hasBeenSubmitted: false,
};

describe("Print and Download PDF controls across Parent, Teacher, and Admin views", () => {
  const originalPrint = window.print;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    window.print = vi.fn();
    URL.createObjectURL = vi.fn(() => "blob:mock-pdf-url");
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/pdf")) {
        return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": 'attachment; filename="Ada-Okafor-Ada-Friday-Report.pdf"',
          },
        });
      }
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    cleanup();
    window.print = originalPrint;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.restoreAllMocks();
  });

  it("renders Print and Download PDF controls on the Parent report view and hides portal chrome on print", async () => {
    const { container } = render(
      <ParentPortalShell
        firstName="Nkechi"
        email="nkechi@example.com"
        linkedChildren={[{ id: "stu-1", name: "Ada Okafor", receivesReports: true }]}
        schoolName="The Learning Place"
      >
        <div>
          <ParentReportActions
            downloadHref="/api/parents/reports/r1/pdf?child=stu-1"
            fallbackFilename="Ada-Okafor-Report.pdf"
          />
          <ParentReportView
            title="Ada Friday Report"
            studentName="Ada Okafor"
            reportType="daily"
            periodLabel="November 30, 2026"
            classroom="Casa 1"
            observedBy="Ms. Amaka"
            schoolName="The Learning Place"
            blocks={[]}
            fallbackBody="Worked joyfully all morning."
            media={[]}
          />
        </div>
      </ParentPortalShell>
    );

    // Portal shell chrome carries print:!hidden so printing outputs only the report
    expect(container.querySelector("aside")?.className).toContain("print:!hidden");
    expect(container.querySelector("header")?.className).toContain("print:!hidden");
    expect(container.querySelector("nav.fixed")?.className).toContain("print:!hidden");

    fireEvent.click(screen.getByRole("button", { name: /Print/i }));
    expect(window.print).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Download PDF/i }));
    await waitFor(() => {
      expect(vi.mocked(fetch)).toHaveBeenCalledWith(
        "/api/parents/reports/r1/pdf?child=stu-1",
        expect.objectContaining({ method: "GET", credentials: "include" })
      );
    });
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it("downloads PDF from parent list card button without navigating", async () => {
    const onParentClick = vi.fn();
    render(
      <div onClick={onParentClick}>
        <ParentReportCardDownloadButton
          downloadHref="/api/parents/reports/r1/pdf?child=stu-1"
          reportTitle="Ada Friday Report"
        />
      </div>
    );

    fireEvent.click(screen.getByRole("button", { name: "Download PDF for Ada Friday Report" }));
    expect(onParentClick).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(vi.mocked(fetch)).toHaveBeenCalledWith(
        "/api/parents/reports/r1/pdf?child=stu-1",
        expect.objectContaining({ method: "GET" })
      );
    });
  });

  it("exposes Print and Download PDF in Teacher view and flushes unsaved edits before downloading PDF", async () => {
    const callOrder: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "PATCH") {
        callOrder.push("PATCH");
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.endsWith("/api/v1/reports/r1/pdf")) {
        callOrder.push("GET_PDF");
        return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": 'attachment; filename="Ada-Okafor-Ada-Friday-Report.pdf"',
          },
        });
      }
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;

    render(<ReportDetail report={BASE_REPORT} variant="teacher" schoolName="The Learning Place" />);

    // Print works directly
    fireEvent.click(screen.getByRole("button", { name: /^Print$/i }));
    expect(window.print).toHaveBeenCalledTimes(1);

    // Make an edit so the report is dirty, then click Download PDF immediately
    const para = screen.getByRole("textbox", { name: "Language paragraph" });
    act(() => {
      para.innerHTML = "Updated language observation before export.";
      fireEvent.blur(para);
    });
    expect(screen.getByText("Unsaved changes")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Download PDF/i }));
    await waitFor(() => {
      expect(callOrder).toEqual(["PATCH", "GET_PDF"]);
    });
  });

  it("exposes Print and Download PDF in Admin report detail (including sent reports) and Admin list rows", async () => {
    render(
      <ReportDetail
        report={{ ...BASE_REPORT, status: "sent", sentAt: "2026-11-30T15:00:00Z" }}
        variant="admin"
        schoolName="The Learning Place"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /^Print$/i }));
    expect(window.print).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Download PDF/i }));
    await waitFor(() => {
      expect(vi.mocked(fetch)).toHaveBeenCalledWith(
        "/api/v1/reports/r1/pdf",
        expect.objectContaining({ method: "GET", credentials: "include" })
      );
    });

    cleanup();

    const listRow: ReportListRow = {
      id: "r1",
      studentId: "stu-1",
      studentName: "Ada Okafor",
      classroomId: "cls-1",
      classroomName: "Casa 1",
      reportType: "daily",
      reportDate: "2026-11-30",
      periodStart: "2026-11-30",
      periodEnd: "2026-11-30",
      status: "approved",
      title: "Ada Friday Report",
      aiScore: null,
      aiFlags: null,
      aiReasoning: null,
      aiScoredAt: null,
      createdAt: "2026-11-30T09:00:00Z",
      updatedAt: "2026-11-30T12:00:00Z",
    };

    render(<ReportsListView reports={[listRow]} variant="admin" />);
    const downloadBtns = screen.getAllByRole("button", { name: "Download PDF for Ada Okafor" });
    expect(downloadBtns.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(downloadBtns[0]);

    await waitFor(() => {
      expect(vi.mocked(fetch)).toHaveBeenCalledWith(
        "/api/v1/reports/r1/pdf",
        expect.objectContaining({ method: "GET", credentials: "include" })
      );
    });
  });
});
