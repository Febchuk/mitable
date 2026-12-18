import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api/auth";
import { listTeacherClassroomsForCurrentUser } from "@/lib/app/active-classroom";
import { buildDefaultReportTemplateId } from "@/lib/reports/default-template";
import {
  isClassBatchReportType,
  pickReportPerChild,
  type ClassBatchAnchor,
  type ClassBatchCandidate,
  type ClassBatchReportType,
  type ClassChildrenResponse,
} from "@/lib/reports/class-batch";
import { createAdminClient } from "@/utils/supabase/admin";

type ReportRow = {
  id: string;
  student_id: string;
  classroom_id: string;
  report_type: string;
  report_date: string | null;
  term_id: string | null;
  period_start: string | null;
  period_end: string | null;
  status: string;
  created_by_user_id: string | null;
  updated_at: string;
};

type StudentRow = {
  id: string;
  first_name: string;
  last_name: string;
  school_id: string;
  archived_at: string | null;
  student_classroom_enrollments: Array<{ classroom_id: string; end_date: string | null }>;
};

const REPORT_COLUMNS =
  "id, student_id, classroom_id, report_type, report_date, term_id, period_start, period_end, status, created_by_user_id, updated_at";

/** Admins review: like the reports list, they see reports once they enter review. */
const ADMIN_VISIBLE = new Set(["submitted_for_review", "in_review", "approved", "sent"]);

function toCandidate(row: ReportRow): ClassBatchCandidate {
  return {
    id: row.id,
    studentId: row.student_id,
    classroomId: row.classroom_id,
    reportType: row.report_type,
    reportDate: row.report_date,
    termId: row.term_id,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    status: row.status,
    createdByUserId: row.created_by_user_id,
    updatedAt: row.updated_at,
  };
}

/**
 * The class behind a Daily or End-of-term report, with each child's report in
 * the same batch (same class, type and day or term). Drives the editor's
 * child dropdown.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const { userId, schoolId, role } = auth.user;
  const supabase = createAdminClient();

  const { data: anchorRow } = await supabase
    .from("reports")
    .select(`${REPORT_COLUMNS}, students!inner(school_id)`)
    .eq("id", id)
    .eq("students.school_id", schoolId)
    .maybeSingle();
  if (!anchorRow) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  const anchorReport = anchorRow as unknown as ReportRow;
  if (!isClassBatchReportType(anchorReport.report_type)) {
    return NextResponse.json({ error: "Not a class report" }, { status: 400 });
  }

  const isAdmin = role === "admin";
  if (!isAdmin) {
    const classrooms = await listTeacherClassroomsForCurrentUser();
    if (!classrooms.some((c) => c.id === anchorReport.classroom_id)) {
      return NextResponse.json({ error: "Not your class" }, { status: 403 });
    }
  }

  const anchor: ClassBatchAnchor = {
    classroomId: anchorReport.classroom_id,
    reportType: anchorReport.report_type,
    reportDate: anchorReport.report_date,
    termId: anchorReport.term_id,
    periodStart: anchorReport.period_start,
    periodEnd: anchorReport.period_end,
  };

  let reportsQuery = supabase
    .from("reports")
    .select(REPORT_COLUMNS)
    .eq("classroom_id", anchor.classroomId)
    .eq("report_type", anchor.reportType);
  if (anchor.reportType === "daily" && anchor.reportDate) {
    reportsQuery = reportsQuery.eq("report_date", anchor.reportDate);
  } else if (anchor.termId) {
    reportsQuery = reportsQuery.eq("term_id", anchor.termId);
  }

  const [
    { data: reportRows },
    { data: studentRows },
    { data: reviewerRows },
    { data: classroomRow },
  ] = await Promise.all([
    reportsQuery,
    supabase
      .from("students")
      .select(
        "id, first_name, last_name, school_id, archived_at, student_classroom_enrollments!inner(classroom_id, end_date)"
      )
      .eq("school_id", schoolId)
      .eq("student_classroom_enrollments.classroom_id", anchor.classroomId),
    isAdmin
      ? Promise.resolve({ data: [] as Array<{ report_id: string }> })
      : supabase.from("report_reviewers").select("report_id").eq("reviewer_user_id", userId),
    supabase.from("classrooms").select("name").eq("id", anchor.classroomId).maybeSingle(),
  ]);

  const reviewerIds = new Set(
    ((reviewerRows ?? []) as Array<{ report_id: string }>).map((r) => r.report_id)
  );
  const batch = pickReportPerChild(
    anchor,
    ((reportRows ?? []) as unknown as ReportRow[]).map(toCandidate)
  );
  // The report being edited is always the one shown for its child.
  batch.set(anchorReport.student_id, toCandidate(anchorReport));

  const students = (studentRows ?? []) as unknown as StudentRow[];
  const entries = students
    .filter(
      (s) =>
        batch.has(s.id) ||
        (s.archived_at === null &&
          s.student_classroom_enrollments.some(
            (e) => e.classroom_id === anchor.classroomId && e.end_date === null
          ))
    )
    .map((s) => {
      const report = batch.get(s.id) ?? null;
      const visible =
        report !== null &&
        (report.id === anchorReport.id ||
          (isAdmin
            ? ADMIN_VISIBLE.has(report.status)
            : report.createdByUserId === userId || reviewerIds.has(report.id)));
      return {
        studentId: s.id,
        name: `${s.first_name} ${s.last_name}`.trim(),
        reportId: visible ? report.id : null,
        status: report?.status ?? null,
        lockedByOtherTeacher: !isAdmin && report !== null && !visible,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const kind = anchor.reportType === "daily" ? "Daily" : "Major";
  const body: ClassChildrenResponse = {
    kind: anchor.reportType as ClassBatchReportType,
    classroomId: anchor.classroomId,
    classroomName: ((classroomRow as { name?: string } | null)?.name ?? null) || null,
    canCreate: !isAdmin,
    createRequest: {
      kind,
      templateId: buildDefaultReportTemplateId(anchor.classroomId, kind),
      ...(kind === "Major" && anchor.termId ? { termId: anchor.termId } : {}),
      ...(kind === "Daily" && anchor.reportDate ? { reportDate: anchor.reportDate } : {}),
    },
    children: entries,
  };
  return NextResponse.json(body);
}
