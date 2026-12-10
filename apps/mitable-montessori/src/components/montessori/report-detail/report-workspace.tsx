"use client";

import type { ReportDetail as ReportDetailRow } from "@/lib/queries/reports";
import { ReportDetail } from "./index";

export function ReportWorkspace({
  report,
  backHref = "/app/reports",
  variant = "teacher",
  schoolName,
  canEditDirectorComment,
}: {
  report: ReportDetailRow;
  backHref?: string;
  variant?: "teacher" | "admin";
  schoolName?: string | null;
  /**
   * The director's comment is authored by the school admin, so this follows the
   * signed-in role rather than which layout (teacher/admin) renders the report.
   */
  canEditDirectorComment?: boolean;
}) {
  // Report editing always lives in the floating "Ask Mitable" pill (ChatDock on
  // desktop, full-screen route on mobile) — no in-page drawer.
  return (
    <ReportDetail
      report={report}
      backToReportsHref={backHref}
      variant={variant}
      schoolName={schoolName}
      canEditDirectorComment={canEditDirectorComment}
      chatMode="dock"
    />
  );
}
