import { NextResponse } from "next/server";
import { requireTeacherForClassroom, requireUser } from "@/lib/api/auth";
import { listToddlerReportMedia } from "@/lib/media/report-media";
import { generateReportPdf } from "@/lib/pdf/generate-report-pdf";
import { localDetailToPdfData } from "@/lib/pdf/local-detail-to-pdf-data";
import type { ReportDetail, ReportSection } from "@/lib/queries/reports";
import { fetchTemplateLogoUrl } from "@/lib/queries/reports";
import type { SectionMeta } from "@/lib/report-templates/sections";
import { elementaryGradeSnapshot } from "@/lib/reports/elementary-grade-snapshot";
import { termProgressSnapshot } from "@/lib/reports/term-progress-snapshot";
import { toddlerSendSnapshot } from "@/lib/reports/toddler-send-snapshot";
import { createAdminClient } from "@/utils/supabase/admin";

export const runtime = "nodejs";

type StaffPdfReportRow = {
  id: string;
  student_id: string;
  classroom_id: string;
  report_type: "daily" | "major" | "incident" | "sen" | "project";
  report_date: string | null;
  period_start: string | null;
  period_end: string | null;
  status:
    | "draft"
    | "submitted_for_review"
    | "in_review"
    | "changes_requested"
    | "approved"
    | "sent";
  title: string | null;
  body: string | null;
  sections: ReportSection[] | null;
  template_id: string | null;
  reporting_period: string | null;
  term_id: string | null;
  toddler_daily_log_id: string | null;
  section_meta: SectionMeta | null;
  created_by_user_id: string | null;
  approved_by_user_id: string | null;
  approved_at: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
  students: {
    id: string;
    first_name: string | null;
    last_name: string | null;
    preferred_name: string | null;
    school_id: string;
    schools?: { name: string | null } | Array<{ name: string | null }> | null;
  } | null;
  classrooms: { id: string; name: string | null } | null;
  report_templates: { logo_url: string | null; school_id: string; section_meta: unknown } | null;
  users: { first_name: string | null; last_name: string | null } | null;
};

function formatStudentName(student: StaffPdfReportRow["students"]): string {
  if (!student) return "Student";
  const first = student.preferred_name || student.first_name || "";
  const last = student.last_name || "";
  return `${first} ${last}`.trim() || "Student";
}

function formatAuthorName(user: StaffPdfReportRow["users"]): string | null {
  if (!user) return null;
  const full = `${user.first_name?.trim() ?? ""} ${user.last_name?.trim() ?? ""}`.trim();
  return full || null;
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;

  const { id } = await ctx.params;
  if (!id?.trim()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const url = new URL(req.url);
  const disposition = url.searchParams.get("disposition") === "inline" ? "inline" : "attachment";

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("reports")
    .select(
      "id, student_id, classroom_id, report_type, report_date, period_start, period_end, status, title, body, sections, template_id, reporting_period, term_id, toddler_daily_log_id, section_meta, created_by_user_id, approved_by_user_id, approved_at, sent_at, created_at, updated_at, students!inner(id, first_name, last_name, preferred_name, school_id, schools(name)), classrooms(id, name), report_templates(logo_url, school_id, section_meta), users:created_by_user_id(first_name, last_name)"
    )
    .eq("id", id)
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let row = data as unknown as StaffPdfReportRow;
  if (row.students?.school_id !== auth.user.schoolId) {
    return NextResponse.json({ error: "Not in your school" }, { status: 403 });
  }

  if (auth.user.role !== "admin") {
    const isAuthor = row.created_by_user_id === auth.user.userId;
    let isAuthorized = isAuthor;
    if (!isAuthorized) {
      const [teachesClassroom, reviewerRes] = await Promise.all([
        requireTeacherForClassroom(row.classroom_id),
        supabase
          .from("report_reviewers")
          .select("id")
          .eq("report_id", id)
          .eq("reviewer_user_id", auth.user.userId)
          .maybeSingle(),
      ]);
      isAuthorized = Boolean(teachesClassroom || reviewerRes.data);
    }
    if (!isAuthorized) {
      return NextResponse.json({ error: "Not authorized to access this report" }, { status: 403 });
    }
  }

  // Mirror getReport() live snapshot enrichment for unsent reports so the
  // exported PDF always reflects current daily care, progress, and grade marks.
  if (row.report_type === "daily" && row.status !== "sent") {
    const snapshot = await toddlerSendSnapshot(supabase, { ...row, section_guidance: null });
    if (snapshot) row = { ...row, ...snapshot };
  }
  if (row.status !== "sent") {
    const progress = await termProgressSnapshot(supabase, row);
    if (progress) row = { ...row, ...progress };
    const grades = await elementaryGradeSnapshot(supabase, row);
    if (grades) row = { ...row, ...grades };
  }

  const tplJoin = row.report_templates;
  const reportSectionMeta = (row.section_meta as SectionMeta | null) ?? {};
  const joinedTemplateMeta: SectionMeta =
    tplJoin && tplJoin.school_id === auth.user.schoolId
      ? ((tplJoin.section_meta as SectionMeta | null) ?? {})
      : {};
  const templateSectionMeta: SectionMeta = { ...joinedTemplateMeta, ...reportSectionMeta };

  const [templateLogoUrl, media] = await Promise.all([
    fetchTemplateLogoUrl(supabase, row.template_id, auth.user.schoolId),
    listToddlerReportMedia(supabase, row.toddler_daily_log_id),
  ]);

  const schoolsField = row.students?.schools;
  const schoolName =
    (Array.isArray(schoolsField) ? schoolsField[0]?.name : schoolsField?.name) ?? null;

  const detailRow: ReportDetail = {
    id: row.id,
    studentId: row.student_id,
    studentName: formatStudentName(row.students),
    classroomId: row.classroom_id,
    classroomName: row.classrooms?.name ?? null,
    reportType: row.report_type,
    reportDate: row.report_date,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    status: row.status,
    title: row.title,
    body: row.body,
    sections: row.sections,
    templateId: row.template_id,
    reportingPeriod: row.reporting_period,
    termId: row.term_id,
    toddlerDailyLogId: row.toddler_daily_log_id,
    media,
    templateSectionMeta,
    templateLogoUrl,
    authorName: formatAuthorName(row.users),
    createdByUserId: row.created_by_user_id,
    approvedByUserId: row.approved_by_user_id,
    approvedAt: row.approved_at,
    sentAt: row.sent_at,
    aiScore: null,
    aiFlags: null,
    aiReasoning: null,
    aiScoredAt: null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    hasBeenSubmitted: false,
  };

  const pdfData = localDetailToPdfData(
    {
      title: detailRow.title || "Report",
      sections: detailRow.sections ?? [],
    },
    detailRow,
    schoolName
  );

  const { buffer, filename } = await generateReportPdf(pdfData);

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${disposition}; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
