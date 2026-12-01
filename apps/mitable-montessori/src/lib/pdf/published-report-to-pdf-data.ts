import type { PublishedReport } from "@/lib/parents/published-reports";
import type { ReportMediaItem } from "@/lib/media/report-media";
import type { SectionMeta } from "@/lib/report-templates/sections";
import { getSchoolBranding } from "@/lib/branding/school";
import type { ReportPdfData } from "./report-template";
import { buildReportPdfBlocks } from "./sections-to-pdf-sections";
import { formatReportDate } from "./report-template";

export function formatPublishedReportPeriodLabel(report: PublishedReport): string {
  if (report.period_start && report.period_end) {
    if (report.period_start === report.period_end) {
      return formatReportDate(report.period_start);
    }
    return `${formatReportDate(report.period_start)} – ${formatReportDate(report.period_end)}`;
  }
  if (report.report_date) {
    return formatReportDate(report.report_date);
  }
  if (report.sent_at) {
    return `Shared ${formatReportDate(report.sent_at)}`;
  }
  return "Shared with your family";
}

export function publishedReportToPdfData(args: {
  report: PublishedReport;
  studentName: string;
  schoolName?: string | null;
  classroomName?: string | null;
  media?: ReportMediaItem[];
}): ReportPdfData {
  const { report, studentName, media = [] } = args;
  const schoolName = report.school_name ?? args.schoolName ?? null;
  const brand = getSchoolBranding(schoolName);
  const sections = Array.isArray(report.sections) ? report.sections : [];
  const blocks = buildReportPdfBlocks(
    sections,
    (report.section_meta as SectionMeta | null) ?? null
  );
  const periodLabel = formatPublishedReportPeriodLabel(report);

  return {
    title: report.title?.trim() || "Report",
    studentName,
    reportDate: report.report_date ?? null,
    periodStart: report.period_start ?? null,
    periodEnd: report.period_end ?? null,
    periodLabel,
    classroom: (report.classroom_name ?? args.classroomName ?? "") || "",
    observedBy: report.author_name?.trim() || null,
    reportType: report.report_type || "daily",
    schoolName,
    logoUrl: report.template_logo_url ?? brand?.logoPath ?? null,
    blocks,
    media,
    body: report.body || "This report does not include written notes.",
  };
}
