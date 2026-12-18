import { elementaryGradeSnapshot } from "./elementary-grade-snapshot";
import { attendanceSnapshot } from "./attendance-snapshot";
import { canPublishEndOfTerm } from "./publication-access";
import { termProgressSnapshot } from "./term-progress-snapshot";
import { templateLayoutSnapshot } from "./template-layout";
import { refreshBundledSenSections } from "./sen-bundle";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReportReviewActionType, ReportStatus } from "@/lib/schemas/report";
import { toddlerSendSnapshot, type DailyReportSnapshotSource } from "./toddler-send-snapshot";

/**
 * Report workflow transitions. Each call must:
 *   - validate the source status against the action
 *   - update the status atomically
 *   - write a `report_review_actions` row with the actor and notes
 *
 * Daily reports owned by the teacher may short-circuit `draft → approved` —
 * checked by the route handler before calling `approveReport`. All other
 * transitions enforce the standard pipeline.
 */

interface TransitionContext {
  supabase: SupabaseClient;
  reportId: string;
  actorUserId: string;
  expectedTeamPublication?: { classroomId: string; termId: string; updatedAt: string };
}

const ALLOWED_FROM: Record<ReportReviewActionType, ReportStatus[]> = {
  submitted: ["draft", "changes_requested"],
  commented: ["submitted_for_review", "in_review", "changes_requested"],
  edited: ["draft", "changes_requested"],
  approved: ["draft", "submitted_for_review", "in_review"],
  requested_changes: ["submitted_for_review", "in_review"],
  sent: ["draft", "changes_requested", "approved"],
};

const NEW_STATUS: Record<ReportReviewActionType, ReportStatus | null> = {
  submitted: "submitted_for_review",
  commented: null, // status unchanged
  edited: null,
  approved: "approved",
  requested_changes: "changes_requested",
  sent: "sent",
};

export class WorkflowError extends Error {
  constructor(
    message: string,
    public code: "not_found" | "invalid_transition" | "db_error" | "forbidden"
  ) {
    super(message);
  }
}

async function applyTransition(
  ctx: TransitionContext,
  action: ReportReviewActionType,
  notes: string | null,
  extras?: Record<string, unknown>
) {
  const { data: report, error: readErr } = await ctx.supabase
    .from("reports")
    .select(
      "id, updated_at, template_id, title, body, status, report_type, student_id, classroom_id, report_date, period_start, period_end, sections, section_meta, section_guidance, sen_daily_report_id, term_id"
    )
    .eq("id", ctx.reportId)
    .maybeSingle();
  if (readErr || !report) {
    throw new WorkflowError(`Report ${ctx.reportId} not found`, "not_found");
  }
  const currentStatus = report.status as ReportStatus;
  if (!ALLOWED_FROM[action].includes(currentStatus)) {
    const verbs: Record<ReportReviewActionType, string> = {
      submitted: "submit",
      commented: "comment on",
      edited: "edit",
      approved: "approve",
      requested_changes: "request changes on",
      sent: "send",
    };
    throw new WorkflowError(
      `Cannot ${verbs[action]} a report in status '${currentStatus}'`,
      "invalid_transition"
    );
  }

  const next = NEW_STATUS[action];
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (next) update.status = next;
  if (next === "approved") {
    update.approved_by_user_id = ctx.actorUserId;
    update.approved_at = new Date().toISOString();
  }
  if (next === "sent") {
    update.sent_at = new Date().toISOString();
  }
  if (extras) Object.assign(update, extras);
  if (action === "sent" && report.report_type === "daily") {
    const snapshot = await toddlerSendSnapshot(ctx.supabase, report as DailyReportSnapshotSource);
    if (snapshot) Object.assign(update, snapshot);
    const bundled = await refreshBundledSenSections(ctx.supabase, {
      ...report,
      sections: snapshot?.sections ?? report.sections,
    });
    if (bundled) update.sections = bundled;
  }

  if (action === "sent") {
    // What goes to parents follows the template as it is at sending time.
    const layout = await templateLayoutSnapshot(ctx.supabase, {
      ...report,
      sections: (update.sections as typeof report.sections | undefined) ?? report.sections,
    });
    if (layout) Object.assign(update, layout);
    const progress = await termProgressSnapshot(ctx.supabase, {
      ...report,
      sections: layout?.sections ?? report.sections,
      section_meta: layout?.section_meta ?? report.section_meta,
    });
    if (progress) Object.assign(update, progress);
    const grades = await elementaryGradeSnapshot(ctx.supabase, {
      ...report,
      sections: progress?.sections ?? layout?.sections ?? report.sections,
      section_meta: progress?.section_meta ?? layout?.section_meta ?? report.section_meta,
    });
    if (grades) Object.assign(update, grades);
    const attendance = await attendanceSnapshot(ctx.supabase, {
      ...report,
      sections: (update.sections ?? report.sections) as typeof report.sections,
      section_meta: (update.section_meta ?? report.section_meta) as typeof report.section_meta,
    });
    if (attendance) Object.assign(update, attendance);
  }

  const { error: updateErr } = await ctx.supabase
    .from("reports")
    .update(update)
    .eq("id", ctx.reportId);
  if (updateErr) throw new WorkflowError(updateErr.message, "db_error");

  const { error: actionErr } = await ctx.supabase.from("report_review_actions").insert({
    report_id: ctx.reportId,
    action_by_user_id: ctx.actorUserId,
    action_type: action,
    notes,
  });
  if (actionErr) throw new WorkflowError(actionErr.message, "db_error");
}

export async function submitReportForReview(ctx: TransitionContext) {
  await applyTransition(ctx, "submitted", null);
}

export async function requestReportChanges(ctx: TransitionContext, notes: string) {
  await applyTransition(ctx, "requested_changes", notes);
}

export async function approveReport(ctx: TransitionContext) {
  await applyTransition(ctx, "approved", null);
}

/**
 * The head of learning publishing a class from the end-of-term review desk is the approval:
 * any unpublished end-of-term report is approved as she publishes it, whatever review stage
 * it had reached. Only called after the admin publication checks.
 */
export async function approveForTermPublication(
  ctx: TransitionContext & { expectedUpdatedAt: string }
): Promise<string> {
  const { data: report, error } = await ctx.supabase
    .from("reports")
    .select("id, status, report_type, updated_at")
    .eq("id", ctx.reportId)
    .maybeSingle();
  if (error || !report) throw new WorkflowError("Report not found", "not_found");
  if (report.report_type !== "major")
    throw new WorkflowError("Only end-of-term reports publish by class", "invalid_transition");
  if (report.updated_at !== ctx.expectedUpdatedAt)
    throw new WorkflowError(
      "Report changed since the publication preview. Reload the preview.",
      "invalid_transition"
    );
  if (report.status === "approved") return report.updated_at as string;
  if (report.status === "sent") throw new WorkflowError("Already published", "invalid_transition");
  const now = new Date().toISOString();
  const { data: saved, error: updateError } = await ctx.supabase
    .from("reports")
    .update({
      status: "approved",
      approved_by_user_id: ctx.actorUserId,
      approved_at: now,
      updated_at: now,
    })
    .eq("id", ctx.reportId)
    .eq("status", report.status)
    .eq("updated_at", ctx.expectedUpdatedAt)
    .select("updated_at")
    .maybeSingle();
  if (updateError) throw new WorkflowError(updateError.message, "db_error");
  if (!saved)
    throw new WorkflowError(
      "Report changed since the publication preview. Reload the preview.",
      "invalid_transition"
    );
  await ctx.supabase.from("report_review_actions").insert({
    report_id: ctx.reportId,
    action_by_user_id: ctx.actorUserId,
    action_type: "approved",
    notes: "Approved by the head of learning when publishing the class.",
  });
  return saved.updated_at as string;
}

export async function sendReport(
  ctx: TransitionContext,
  guardianRefs: string[],
  _guardianEmailMap: Record<string, string>,
  messageBody?: string
) {
  const { data: source, error: readError } = await ctx.supabase
    .from("reports")
    .select("*")
    .eq("id", ctx.reportId)
    .maybeSingle();
  if (readError || !source) throw new WorkflowError("Report not found", "not_found");
  const expected = ctx.expectedTeamPublication;
  if (
    expected &&
    (source.classroom_id !== expected.classroomId ||
      source.term_id !== expected.termId ||
      source.updated_at !== expected.updatedAt ||
      source.report_type !== "major" ||
      source.status !== "approved")
  ) {
    throw new WorkflowError(
      "Report changed since the team publication preview. Reload the preview.",
      "invalid_transition"
    );
  }
  if (
    source.report_type === "major" &&
    !(await canPublishEndOfTerm(
      ctx.supabase,
      ctx.actorUserId,
      source.classroom_id,
      source.student_id
    ))
  ) {
    throw new WorkflowError(
      "Only an active school admin can publish end-of-term results.",
      "forbidden"
    );
  }
  if (source.report_type === "major" && process.env.NODE_ENV === "development") {
    throw new WorkflowError(
      "End-of-term publishing is disabled in local preview. No results or emails were sent.",
      "invalid_transition"
    );
  }
  let snapshot = { ...source };
  let alreadyPublished = false;
  if (source.status === "sent") {
    const { data: publication, error } = await ctx.supabase
      .from("report_publications")
      .select("snapshot")
      .eq("report_id", source.id)
      .order("published_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error)
      throw new WorkflowError("Could not load the shared version. Please retry.", "db_error");
    if (publication?.snapshot) {
      snapshot = { ...source, ...publication.snapshot };
      alreadyPublished = true;
    }
  }
  // Retrying a shared report must not silently refresh it from newer classroom data.
  if (source.status !== "sent" && source.report_type === "daily") {
    const daily = await toddlerSendSnapshot(ctx.supabase, source as DailyReportSnapshotSource);
    if (daily) snapshot = { ...snapshot, ...daily };
    const bundled = await refreshBundledSenSections(ctx.supabase, snapshot);
    if (bundled) snapshot.sections = bundled;
  }
  const layout =
    source.status === "sent" ? null : await templateLayoutSnapshot(ctx.supabase, snapshot);
  if (layout) snapshot = { ...snapshot, ...layout };
  const progress =
    source.status === "sent" ? null : await termProgressSnapshot(ctx.supabase, snapshot);
  if (progress) snapshot = { ...snapshot, ...progress };
  const grades =
    source.status === "sent" ? null : await elementaryGradeSnapshot(ctx.supabase, snapshot);
  if (grades) snapshot = { ...snapshot, ...grades };
  const attendance =
    source.status === "sent" ? null : await attendanceSnapshot(ctx.supabase, snapshot);
  if (attendance) snapshot = { ...snapshot, ...attendance };
  if (!alreadyPublished) {
    const { data: room } = await ctx.supabase
      .from("classrooms")
      .select("school_id, name")
      .eq("id", source.classroom_id)
      .maybeSingle();
    snapshot.classroom_name = (room as { name?: string | null } | null)?.name ?? null;
    const { data: school } = room?.school_id
      ? await ctx.supabase.from("schools").select("name").eq("id", room.school_id).maybeSingle()
      : { data: null };
    snapshot.school_name = school?.name ?? null;
    const { data: student } = await ctx.supabase
      .from("students")
      .select("first_name, last_name, preferred_name")
      .eq("id", source.student_id)
      .maybeSingle();
    snapshot.student_name = student
      ? `${student.preferred_name || student.first_name} ${student.last_name || ""}`.trim()
      : null;
    const { data: template } = source.template_id
      ? await ctx.supabase
          .from("report_templates")
          .select("logo_url")
          .eq("id", source.template_id)
          .eq("school_id", room?.school_id)
          .maybeSingle()
      : { data: null };
    snapshot.template_logo_url = template?.logo_url ?? null;
  }
  const { data, error } = await ctx.supabase.rpc("publish_report", {
    p_report_id: ctx.reportId,
    p_actor_id: ctx.actorUserId,
    p_expected_updated_at: source.updated_at ?? null,
    p_snapshot: Object.fromEntries(
      Object.entries(snapshot).filter(([key]) =>
        [
          "id",
          "student_id",
          "classroom_id",
          "classroom_name",
          "report_type",
          "report_date",
          "period_start",
          "period_end",
          "term_id",
          "toddler_daily_log_id",
          "title",
          "body",
          "sections",
          "section_meta",
          "template_id",
          "template_logo_url",
          "school_name",
          "student_name",
        ].includes(key)
      )
    ),
    p_guardian_ids: [...new Set(guardianRefs)],
    p_message_body: messageBody ?? null,
  });
  if (error) throw new WorkflowError(error.message, "db_error");
  return data as {
    reportId: string;
    publicationId: string;
    queued: number;
    alreadySent: number;
    unchanged: boolean;
  };
}

export async function editDraftBody(ctx: TransitionContext, body: string, title?: string) {
  const update: Record<string, unknown> = { body, updated_at: new Date().toISOString() };
  if (title) update.title = title;
  const { error } = await ctx.supabase.from("reports").update(update).eq("id", ctx.reportId);
  if (error) throw new WorkflowError(error.message, "db_error");
  await ctx.supabase.from("report_review_actions").insert({
    report_id: ctx.reportId,
    action_by_user_id: ctx.actorUserId,
    action_type: "edited",
    notes: null,
  });
}
