import { notFound } from "next/navigation";
import { getCurrentUserContext } from "@/lib/app/active-classroom";
import { getReport } from "@/lib/queries/reports";
import { ReportWorkspace } from "@/components/montessori/report-detail/report-workspace";

export default async function AdminReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [report, ctx] = await Promise.all([getReport(id), getCurrentUserContext()]);
  if (!report) notFound();

  return (
    <ReportWorkspace
      report={report}
      backHref="/admin/reports"
      variant="admin"
      schoolName={ctx?.schoolName ?? null}
      canEditDirectorComment={ctx?.role === "admin"}
    />
  );
}
