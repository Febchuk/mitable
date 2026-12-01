import { loadPublishedReport } from "@/lib/parents/published-reports";
import { ReportAccessHelp } from "@/components/parents/report-access-help";
import { ParentReportActions } from "@/components/parents/report-export-actions";
import Link from "next/link";
import { cookies } from "next/headers";
import { getParentPortalContext, selectedParentChild } from "@/lib/parents/portal";
import { createClient } from "@/utils/supabase/server";
import { ParentReportView } from "@/components/parents/parent-report-view";
import { buildReportPdfFilename } from "@/lib/pdf/generate-report-pdf";
import { publishedReportToPdfData } from "@/lib/pdf/published-report-to-pdf-data";
import { createAdminClient } from "@/utils/supabase/admin";
import { listToddlerReportMedia } from "@/lib/media/report-media";

export default async function ParentReportDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ reportId: string }>;
  searchParams: Promise<{ child?: string }>;
}) {
  const { reportId } = await params;
  const requestedChild = (await searchParams).child;
  const destination = `/parents/reports/${encodeURIComponent(reportId)}${requestedChild ? `?child=${encodeURIComponent(requestedChild)}` : ""}`;
  const portal = await getParentPortalContext();
  if (!portal) return <ReportAccessHelp destination={destination} />;
  const supabase = createClient(await cookies());
  const report = await loadPublishedReport(supabase, reportId);
  if (!report) return <ReportAccessHelp destination={destination} />;
  const child = selectedParentChild(portal.children, requestedChild ?? report.student_id);
  if (!child || child.id !== report.student_id)
    return <ReportAccessHelp destination={destination} />;

  const adminDb = createAdminClient();
  const [media, classroomLookup] = await Promise.all([
    listToddlerReportMedia(adminDb, report.toddler_daily_log_id as string | null),
    !report.classroom_name && report.classroom_id
      ? adminDb.from("classrooms").select("name").eq("id", report.classroom_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const classroomName =
    report.classroom_name ??
    (classroomLookup.data as { name?: string | null } | null)?.name ??
    null;

  const pdfData = publishedReportToPdfData({
    report,
    studentName: child.name,
    schoolName: report.school_name ?? portal.schoolName,
    classroomName,
    media,
  });
  const fallbackFilename = buildReportPdfFilename(pdfData);
  const downloadHref = `/api/parents/reports/${encodeURIComponent(reportId)}/pdf?child=${encodeURIComponent(child.id)}`;

  return (
    <div>
      <div
        data-parent-report-actions
        className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 print:hidden"
      >
        <Link
          href={`/parents/reports?child=${encodeURIComponent(child.id)}`}
          className="text-sm text-ink-secondary hover:text-ink"
        >
          ← All reports
        </Link>
        <ParentReportActions downloadHref={downloadHref} fallbackFilename={fallbackFilename} />
      </div>
      <div className="mt-5 print:mt-0">
        <ParentReportView
          title={pdfData.title}
          studentName={child.name}
          reportType={report.report_type}
          periodLabel={pdfData.periodLabel ?? "Shared with your family"}
          blocks={pdfData.blocks}
          fallbackBody={report.body || "This report does not include written notes."}
          media={media}
          schoolName={report.school_name ?? portal.schoolName}
          logoUrl={report.template_logo_url}
          classroom={classroomName}
          observedBy={report.author_name}
        />
      </div>
    </div>
  );
}
