import type { ReportDetail as ReportDetailRow } from "@/lib/queries/reports";
import type { ReportPdfData } from "./report-template";
import { fieldPayloadToReadableText } from "@/lib/reports/template-field-payload";
import { buildReportPdfBlocks } from "./sections-to-pdf-sections";
import { getSchoolBranding } from "@/lib/branding/school";

type LocalParagraph = { id: string; html: string };
type LocalSection = {
  id: string;
  heading: string;
  paragraphs: LocalParagraph[];
  ghostEdit?: { id: string; html: string; sourceLabel: string };
};

export type LocalDetailForPdf = {
  title: string;
  sections: LocalSection[];
};

function sectionsToBody(sections: LocalSection[]): string {
  return sections
    .map((s) => {
      const heading = s.heading ? `# ${s.heading}\n\n` : "";
      const body = s.paragraphs
        .map((p) => fieldPayloadToReadableText(p.html))
        .filter((p) => p.length > 0)
        .join("\n\n");
      return heading + body;
    })
    .filter((block) => block.trim().length > 0)
    .join("\n\n");
}

export function localDetailToPdfData(
  detail: LocalDetailForPdf,
  report: ReportDetailRow & { schoolName?: string | null },
  schoolNameOverride?: string | null
): ReportPdfData {
  const schoolName = schoolNameOverride ?? report.schoolName ?? null;
  const brand = getSchoolBranding(schoolName);
  return {
    title: detail.title || report.title || "Report",
    studentName: report.studentName,
    reportDate: report.reportDate,
    periodStart: report.periodStart ?? null,
    periodEnd: report.periodEnd ?? null,
    classroom: report.classroomName ?? "",
    observedBy: report.authorName?.trim() || "Teacher",
    reportType: report.reportType,
    schoolName,
    logoUrl: report.templateLogoUrl ?? brand?.logoPath ?? null,
    blocks: buildReportPdfBlocks(detail.sections, report.templateSectionMeta ?? {}),
    media: report.media ?? [],
    body: sectionsToBody(detail.sections) || report.body || null,
  };
}
