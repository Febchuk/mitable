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
   * The director's comment is supplied manually, so whoever can already edit
   * the report authors it: end-of-term staff and the admin they report to.
   * It follows the signed-in role rather than which layout renders the report.
   */
  canEditDirectorComment?: boolean;
}) {
  // Report editing always lives in the floating "Ask Mitable" pill (ChatDock on
  // desktop, full-screen route on mobile) — no in-page drawer.
  return (
    <ReportDetail
      // A new report (e.g. the next child from the class dropdown) gets a fresh editor.
      key={report.id}
      report={report}
      backToReportsHref={backHref}
      variant={variant}
      schoolName={schoolName}
      canEditDirectorComment={canEditDirectorComment}
      chatMode="dock"
      showClassSwitcher
    />
  );
}
