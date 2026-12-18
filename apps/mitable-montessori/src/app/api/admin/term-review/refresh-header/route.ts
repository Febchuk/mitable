import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api/admin-auth";
import { auditLog } from "@/lib/audit/log";
import { describeAuditedReportChanges, summarizeReportChanges } from "@/lib/audit/report-changes";
import type { SectionMeta } from "@/lib/report-templates/sections";
import { withAttendanceSection } from "@/lib/reports/end-of-term-header";
import { endOfTermHeader } from "@/lib/reports/end-of-term-header-server";
import {
  listClassTermReports,
  loadTermReviewScope,
  termReviewScopeSchema,
  UNSENT_STATUSES,
} from "@/lib/reports/term-review";
import { createAdminClient } from "@/utils/supabase/admin";

type Section = { id: string; heading: string; paragraphs: { id: string; html: string }[] };

/**
 * Re-apply the standard title (session + term) and the Attendance section to every unpublished
 * end-of-term report in a class. Used for drafts made before the session or school days were
 * set, or after attendance was corrected. Published reports are never changed.
 */
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const parsed = termReviewScopeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "Choose a class and term" }, { status: 400 });
  const { classroomId, termId } = parsed.data;
  const db = createAdminClient();
  const scope = await loadTermReviewScope(db, auth.user, classroomId, termId);
  if (!scope) return NextResponse.json({ error: "Class or term not found" }, { status: 403 });

  const rows = (await listClassTermReports(db, auth.user.schoolId, classroomId, termId)).filter(
    (row) => (UNSENT_STATUSES as readonly string[]).includes(row.status)
  );
  let updated = 0;
  let kept = 0;
  const skipped: string[] = [];
  for (const row of rows) {
    const { data: report } = await db
      .from("reports")
      .select("id, status, updated_at, title, sections, section_meta")
      .eq("id", row.id)
      .maybeSingle();
    if (!report || report.status === "sent") continue;
    const header = await endOfTermHeader(db, {
      schoolId: auth.user.schoolId,
      studentId: row.student_id,
      termId,
    });
    if (!header) continue;
    const next = withAttendanceSection(
      (report.sections ?? []) as Section[],
      (report.section_meta ?? {}) as SectionMeta,
      termId,
      header.attendanceText,
      // Attendance a teacher or admin corrected by hand is theirs; only the title updates.
      { keepEdits: true }
    );
    if (next.kept) kept++;
    const { data: saved, error } = await db
      .from("reports")
      .update({
        title: header.title,
        sections: next.sections,
        section_meta: next.sectionMeta,
        updated_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .eq("status", report.status)
      .eq("updated_at", report.updated_at)
      .select("id")
      .maybeSingle();
    if (error || !saved) {
      skipped.push(row.id);
      continue;
    }
    updated++;
    const changeSummary = describeAuditedReportChanges(
      summarizeReportChanges(
        (report.sections ?? []) as Section[],
        next.sections,
        report.title !== header.title
      )
    );
    if (changeSummary) {
      await auditLog({
        actor_id: auth.user.userId,
        actor_role: auth.user.role,
        action: "report.update",
        target_table: "reports",
        target_id: row.id,
        metadata: { change_summary: changeSummary },
      });
    }
  }
  await auditLog({
    actor_id: auth.user.userId,
    actor_role: auth.user.role,
    action: "term_review.refresh_header",
    target_table: "reports",
    metadata: {
      classroom_id: classroomId,
      term_id: termId,
      updated,
      skipped: skipped.length,
      kept_hand_edited_attendance: kept,
    },
  });
  return NextResponse.json({ updated, skipped: skipped.length, keptEdited: kept });
}
