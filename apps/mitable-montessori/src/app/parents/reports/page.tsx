import { listPublishedReports } from "@/lib/parents/published-reports";
import { ParentReportCardDownloadButton } from "@/components/parents/report-export-actions";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getParentPortalContext, selectedParentChild } from "@/lib/parents/portal";
import { buildReportPdfFilename } from "@/lib/pdf/generate-report-pdf";
import {
  formatPublishedReportPeriodLabel,
  publishedReportToPdfData,
} from "@/lib/pdf/published-report-to-pdf-data";
import { createClient } from "@/utils/supabase/server";

export default async function ParentReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ child?: string }>;
}) {
  const portal = await getParentPortalContext();
  if (!portal) redirect("/parents/login");
  const child = selectedParentChild(portal.children, (await searchParams).child);
  if (!child) notFound();

  const supabase = createClient(await cookies());
  const reports = await listPublishedReports(supabase, child.id);

  return (
    <div className="max-w-3xl">
      <p className="label-cap text-ink-muted">{child.name}</p>
      <h1 className="mt-1 font-display text-3xl">Reports</h1>
      {reports.length === 0 ? (
        <p className="mt-7 text-sm text-ink-secondary">No reports have been sent to you yet.</p>
      ) : (
        <ul className="mt-7 space-y-3">
          {reports.map((report) => {
            const title = report.title || "Report";
            const downloadHref = `/api/parents/reports/${encodeURIComponent(report.id)}/pdf?child=${encodeURIComponent(child.id)}`;
            const fallbackFilename = buildReportPdfFilename(
              publishedReportToPdfData({
                report,
                studentName: child.name,
                schoolName: portal.schoolName,
              })
            );
            return (
              <li
                key={report.id}
                className="flex items-center justify-between gap-4 rounded-2xl border border-border bg-surface p-5 transition-colors hover:bg-muted/40"
              >
                <Link
                  href={`/parents/reports/${encodeURIComponent(report.id)}?child=${encodeURIComponent(child.id)}`}
                  className="min-w-0 flex-1 no-underline"
                >
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h2 className="text-base font-semibold text-ink">{title}</h2>
                    <span className="label-cap shrink-0 text-ink-muted">{report.report_type}</span>
                  </div>
                  <p className="mt-1.5 text-sm text-ink-secondary">
                    {formatPublishedReportPeriodLabel(report)}
                  </p>
                </Link>
                <ParentReportCardDownloadButton
                  downloadHref={downloadHref}
                  reportTitle={title}
                  fallbackFilename={fallbackFilename}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
