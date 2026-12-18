import { elementaryGradeSnapshot } from "@/lib/reports/elementary-grade-snapshot";
import { attendanceSnapshot } from "@/lib/reports/attendance-snapshot";
import { termProgressSnapshot } from "@/lib/reports/term-progress-snapshot";
import { templateLayoutSnapshot } from "@/lib/reports/template-layout";
import { senProgressForChild } from "@/lib/reports/default-template";
import { createAdminClient } from "@/utils/supabase/admin";
import { getCurrentUserContext } from "@/lib/app/active-classroom";
import type { SectionMeta } from "@/lib/report-templates/sections";
import { reportAiScoringEnabled } from "@/lib/feature-flags";
import { listToddlerReportMedia, type ReportMediaItem } from "@/lib/media/report-media";
import { toddlerSendSnapshot } from "@/lib/reports/toddler-send-snapshot";

type MontessoriSupabase = ReturnType<typeof createAdminClient>;

export async function fetchTemplateLogoUrl(
  supabase: MontessoriSupabase,
  templateId: string | null,
  schoolId: string
): Promise<string | null> {
  if (!templateId) return null;
  const { data } = await supabase
    .from("report_templates")
    .select("logo_url, school_id")
    .eq("id", templateId)
    .maybeSingle();
  if (!data || (data.school_id as string) !== schoolId) return null;
  return (data.logo_url as string | null) ?? null;
}

/**
 * NOTE: these reads use the service-role admin client and filter by
 * `school_id` explicitly. The user's auth is verified up front via
 * `getCurrentUserContext()` (which reads the cookie session). We bypass RLS
 * here because the existing policy graph on `reports`/`students` produces
 * a recursion (42P17) under the FK-join select. The explicit school_id
 * filter gives us the same isolation guarantee RLS would, without the cycle.
 *
 * Teachers are further scoped to reports they authored (`created_by_user_id`)
 * or that list them in `report_reviewers`. Admins see every report in the
 * school (optional `classroomIds` filter on the admin queue).
 *
 * Writes still go through the user-cookie client (see API routes), where
 * RLS continues to enforce policy.
 */

export type AiFlag = {
  kind: "tone" | "evidence" | "pii" | "template";
  status: "ok" | "warn" | "fail";
  note: string;
};

export type ReportListRow = {
  id: string;
  studentId: string;
  studentName: string;
  classroomId: string;
  classroomName: string | null;
  reportType: "daily" | "major" | "incident" | "sen" | "project";
  reportDate: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  status:
    | "draft"
    | "submitted_for_review"
    | "in_review"
    | "changes_requested"
    | "approved"
    | "sent";
  title: string | null;
  createdAt: string;
  updatedAt: string;
  /** AI scoring fields — populated by lib/reports/scorer.ts on /submit and
   *  fire-and-forget on autosave. All null until the report is scored
   *  at least once. */
  aiScore: number | null;
  aiFlags: AiFlag[] | null;
  aiReasoning: string[] | null;
  aiScoredAt: string | null;
};

export type ReportSection = {
  id: string;
  heading: string;
  paragraphs: { id: string; html: string }[];
};

export type ReportDetail = ReportListRow & {
  body: string | null;
  sections: ReportSection[] | null;
  templateId: string | null;
  reportingPeriod?: string | null;
  termId?: string | null;
  toddlerDailyLogId?: string | null;
  media?: ReportMediaItem[];
  /** Per-heading field types + options from `report_templates.section_meta`. */
  templateSectionMeta: SectionMeta;
  /** Header logo from the report's template — not sent to the LLM. */
  templateLogoUrl: string | null;
  /** Display name of the teacher who created the report. */
  authorName: string | null;
  createdByUserId: string | null;
  approvedByUserId: string | null;
  approvedAt: string | null;
  sentAt: string | null;
  /**
   * True iff the report has been submitted for review at least once. Drives
   * the topbar action button label ("Resubmit for review" vs the initial
   * "Submit for review"). Source: count of `report_review_actions` rows
   * with action_type="submitted".
   */
  hasBeenSubmitted: boolean;
  /**
   * An unsent end-of-term report for a child with SEN support whose SEN
   * progress has not been marked for the term. The editor shows a banner.
   */
  senMarkingMissing?: boolean;
};

type ReportsRow = {
  id: string;
  student_id: string;
  classroom_id: string;
  report_type: "daily" | "major" | "incident" | "sen" | "project";
  report_date: string | null;
  period_start: string | null;
  period_end: string | null;
  status: ReportListRow["status"];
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
  ai_score: number | null;
  ai_flags: AiFlag[] | null;
  ai_reasoning: string[] | null;
  ai_scored_at: string | null;
  created_at: string;
  updated_at: string;
  students: {
    id: string;
    first_name: string | null;
    last_name: string | null;
    preferred_name: string | null;
    school_id: string;
  } | null;
  classrooms: { id: string; name: string | null } | null;
  report_templates: { logo_url: string | null; school_id: string; section_meta: unknown } | null;
  users: {
    first_name: string | null;
    last_name: string | null;
  } | null;
};

function fullName(s: ReportsRow["students"]): string {
  if (!s) return "Unknown";
  const first = s.preferred_name || s.first_name || "";
  const last = s.last_name || "";
  return `${first} ${last}`.trim() || "Unknown";
}

function teacherDisplayName(user: ReportsRow["users"]): string | null {
  if (!user) return null;
  const first = user.first_name?.trim() ?? "";
  const last = user.last_name?.trim() ?? "";
  const full = `${first} ${last}`.trim();
  return full || null;
}

const REPORT_LIST_SELECT =
  "id, student_id, classroom_id, report_type, report_date, period_start, period_end, status, title, ai_score, ai_flags, ai_reasoning, ai_scored_at, created_at, updated_at, students!inner(id, first_name, last_name, preferred_name, school_id), classrooms(id, name)";

async function fetchReviewerReportIds(
  supabase: MontessoriSupabase,
  userId: string
): Promise<string[]> {
  const { data } = await supabase
    .from("report_reviewers")
    .select("report_id")
    .eq("reviewer_user_id", userId);
  return [...new Set((data ?? []).map((r) => (r as { report_id: string }).report_id))];
}

async function teacherCanAccessReport(
  supabase: MontessoriSupabase,
  userId: string,
  reportId: string,
  createdByUserId: string | null
): Promise<boolean> {
  if (createdByUserId === userId) return true;
  const { data } = await supabase
    .from("report_reviewers")
    .select("id")
    .eq("report_id", reportId)
    .eq("reviewer_user_id", userId)
    .maybeSingle();
  return !!data;
}

/** Reports the caller can see. Admins: whole school. Teachers: authored or
 *  assigned as reviewer. Most recent first. */
export async function listReports(opts?: { classroomIds?: string[] }): Promise<ReportListRow[]> {
  const ctx = await getCurrentUserContext();
  if (!ctx) return [];

  const supabase = createAdminClient();
  const isAdmin = ctx.role === "admin";
  let query = supabase
    .from("reports")
    .select(REPORT_LIST_SELECT)
    .eq("students.school_id", ctx.schoolId)
    .order("created_at", { ascending: false });

  if (!isAdmin) {
    const reviewerReportIds = await fetchReviewerReportIds(supabase, ctx.userId);
    if (reviewerReportIds.length === 0) {
      query = query.eq("created_by_user_id", ctx.userId);
    } else {
      query = query.or(
        `created_by_user_id.eq.${ctx.userId},id.in.(${reviewerReportIds.join(",")})`
      );
    }
  } else {
    // Admins only see reports that entered the review pipeline — not teacher drafts.
    query = query.in("status", ["submitted_for_review", "in_review", "approved", "sent"]);
    if (opts?.classroomIds?.length) {
      query = query.in("classroom_id", opts.classroomIds);
    }
  }

  const { data, error } = await query;
  if (error) {
    console.error("listReports failed", error);
    return [];
  }
  return (data as unknown as ReportsRow[]).map((row) => ({
    id: row.id,
    studentId: row.student_id,
    studentName: fullName(row.students),
    classroomId: row.classroom_id,
    classroomName: row.classrooms?.name ?? null,
    reportType: row.report_type,
    reportDate: row.report_date,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    status: row.status,
    title: row.title,
    aiScore: row.ai_score,
    aiFlags: row.ai_flags,
    aiReasoning: row.ai_reasoning,
    aiScoredAt: row.ai_scored_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

// ============================================================================
// Reports v2 (redesign) — additional shape on top of ReportListRow with the
// fields the new UI needs: derived tab, AI score (stubbed until Phase 4 lands
// the scorer), reviewer ticks (from report_review_actions), and a placeholder
// completeness % until the scorer fills it in.
// ============================================================================

export type ReportV2Tab = "drafts" | "review" | "approved" | "sent";

export type ReportReviewerRow = {
  reviewerUserId: string;
  status: "pending" | "approved" | "changes_requested";
  /** Display name pulled from users.first_name + last_name when available.
   *  Falls back to email. Null when the user has been deleted (orphaned
   *  reviewer rows). */
  reviewerName: string | null;
};

export type ReportListRowV2 = ReportListRow & {
  tab: ReportV2Tab;
  /** UI-friendly display score. Defaults to a deterministic placeholder
   *  when the real `aiScore` is null (un-scored), so the UI always has a
   *  number to render. Use `aiScored: boolean` to distinguish. */
  displayScore: number;
  /** True iff the row has a real persisted score (i.e. `aiScore !== null`). */
  aiScored: boolean;
  /** % of expected sections filled in. Heuristic; Phase 4.1 may replace. */
  completenessPercent: number;
  /** Per-reviewer assignment rows from report_reviewers. Empty when no one
   *  has been assigned (the report is either still a draft, or submitted
   *  without a named reviewer list). */
  reviewers: ReportReviewerRow[];
  /** Convenience: counts derived from `reviewers`. */
  reviewerTicks: { approved: number; total: number };
  /** Most recent submission timestamp ("4h ago" relative) — null if never sent. */
  lastSubmittedAt: string | null;
  /** Email delivery state for reports in the Sent tab. Counts come from
   *  report_recipients.delivery_status. "Read" tracking doesn't exist yet so
   *  `delivered` is the strongest signal we surface. */
  delivery: { delivered: number; pending: number; failed: number };
};

/** Status → tab. `changes_requested` lives in Drafts (the teacher's queue). */
function statusToTab(status: ReportListRow["status"]): ReportV2Tab {
  switch (status) {
    case "draft":
    case "changes_requested":
      return "drafts";
    case "submitted_for_review":
    case "in_review":
      return "review";
    case "approved":
      return "approved";
    case "sent":
      return "sent";
  }
}

/**
 * Stubbed AI score. Will be replaced by the real scorer in Phase 4. For now
 * we hash the report id to get a deterministic-looking score so the UI
 * doesn't flicker between renders, and tilt toward green so demo data feels
 * realistic (most reports approved without re-reading).
 */
function stubAiScore(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  const bucket = Math.abs(h) % 100;
  if (bucket < 60) return 85 + (bucket % 13); // 85–97 (green)
  if (bucket < 85) return 65 + (bucket % 18); // 65–82 (amber)
  return 35 + (bucket % 22); // 35–56 (red)
}

function stubCompleteness(score: number): number {
  // Completeness loosely follows score — Phase 4 will use the scorer's own
  // completeness signal directly.
  if (score >= 85) return 90 + (score % 8);
  if (score >= 60) return 60 + (score % 15);
  return 40 + (score % 15);
}

export async function listReportsV2(opts?: {
  classroomIds?: string[];
}): Promise<ReportListRowV2[]> {
  const baseRows = await listReports(opts);
  if (baseRows.length === 0) return [];

  // Two enrichment queries in parallel:
  //   1. report_review_actions — tick counts + last-submitted timestamp.
  //   2. report_recipients — delivered/pending/failed counts for Sent rows.
  // Both share the same report_id IN-list so they're cheap to run alongside.
  const supabase = createAdminClient();
  const ids = baseRows.map((r) => r.id);
  const [actionsResp, recipientsResp, reviewersResp] = await Promise.all([
    supabase
      .from("report_review_actions")
      .select("report_id, action_type, created_at")
      .in("report_id", ids),
    supabase.from("report_recipients").select("report_id, delivery_status").in("report_id", ids),
    supabase
      .from("report_reviewers")
      .select("report_id, reviewer_user_id, status, acted_at")
      .in("report_id", ids),
  ]);

  // Last-submitted timestamp comes from the chronological action log —
  // we don't track it on the reviewer assignment.
  const lastSubmittedByReport = new Map<string, string>();
  for (const a of (actionsResp.data ?? []) as Array<{
    report_id: string;
    action_type: string;
    created_at: string;
  }>) {
    if (a.action_type === "submitted") {
      const prev = lastSubmittedByReport.get(a.report_id);
      if (!prev || a.created_at > prev) {
        lastSubmittedByReport.set(a.report_id, a.created_at);
      }
    }
  }

  // Resolve reviewer display names with a single follow-up query over
  // distinct user ids. The reviewers query already constrained us to
  // school-scoped reports via RLS, so we don't need a second
  // school_id filter — the result set is naturally scoped.
  const distinctReviewerIds = Array.from(
    new Set(
      (reviewersResp.data ?? []).map((r) => (r as { reviewer_user_id: string }).reviewer_user_id)
    )
  );
  const nameByUserId = new Map<string, string>();
  if (distinctReviewerIds.length > 0) {
    const { data: users } = await supabase
      .from("users")
      .select("id, first_name, last_name, email")
      .in("id", distinctReviewerIds);
    for (const u of (users ?? []) as Array<{
      id: string;
      first_name: string | null;
      last_name: string | null;
      email: string | null;
    }>) {
      const full = [u.first_name, u.last_name].filter(Boolean).join(" ").trim();
      nameByUserId.set(u.id, full || u.email || "");
    }
  }

  // Reviewer assignments — the source of truth for "who's reviewing and
  // have they ticked." Replaces the older "count distinct approvers in the
  // action log" heuristic.
  const reviewersByReport = new Map<string, ReportReviewerRow[]>();
  for (const r of (reviewersResp.data ?? []) as Array<{
    report_id: string;
    reviewer_user_id: string;
    status: "pending" | "approved" | "changes_requested";
  }>) {
    const list = reviewersByReport.get(r.report_id) ?? [];
    list.push({
      reviewerUserId: r.reviewer_user_id,
      status: r.status,
      reviewerName: nameByUserId.get(r.reviewer_user_id) || null,
    });
    reviewersByReport.set(r.report_id, list);
  }

  const deliveryByReport = new Map<
    string,
    { delivered: number; pending: number; failed: number }
  >();
  for (const r of (recipientsResp.data ?? []) as Array<{
    report_id: string;
    delivery_status: "pending" | "sent" | "failed";
  }>) {
    const cur = deliveryByReport.get(r.report_id) ?? {
      delivered: 0,
      pending: 0,
      failed: 0,
    };
    if (r.delivery_status === "sent") cur.delivered += 1;
    else if (r.delivery_status === "pending") cur.pending += 1;
    else cur.failed += 1;
    deliveryByReport.set(r.report_id, cur);
  }

  return baseRows.map((row) => {
    const reviewers = reviewersByReport.get(row.id) ?? [];
    const approvedCount = reviewers.filter((r) => r.status === "approved").length;
    const scoringOn = reportAiScoringEnabled();
    const aiScored = scoringOn && row.aiScore !== null;
    const displayScore = aiScored ? (row.aiScore as number) : 0;
    return {
      ...row,
      tab: statusToTab(row.status),
      aiScored,
      displayScore,
      completenessPercent: scoringOn
        ? aiScored
          ? stubCompleteness(row.aiScore as number)
          : stubCompleteness(stubAiScore(row.id))
        : 0,
      reviewers,
      reviewerTicks: { approved: approvedCount, total: reviewers.length },
      lastSubmittedAt: lastSubmittedByReport.get(row.id) ?? null,
      delivery: deliveryByReport.get(row.id) ?? { delivered: 0, pending: 0, failed: 0 },
    };
  });
}

/** Single-report read for the editor page. Filtered by school. */
export async function getReport(id: string): Promise<ReportDetail | null> {
  const ctx = await getCurrentUserContext();
  if (!ctx) return null;

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("reports")
    .select(
      "id, student_id, classroom_id, report_type, report_date, period_start, period_end, status, title, body, sections, template_id, reporting_period, term_id, toddler_daily_log_id, section_meta, created_by_user_id, approved_by_user_id, approved_at, sent_at, ai_score, ai_flags, ai_reasoning, ai_scored_at, created_at, updated_at, students!inner(id, first_name, last_name, preferred_name, school_id), classrooms(id, name), report_templates(logo_url, school_id, section_meta), users:created_by_user_id(first_name, last_name)"
    )
    .eq("id", id)
    .eq("students.school_id", ctx.schoolId)
    .maybeSingle();
  if (error) {
    console.error("getReport failed", error);
    return null;
  }
  if (!data) return null;
  let row = data as unknown as ReportsRow;
  if (ctx.role !== "admin") {
    const allowed = await teacherCanAccessReport(supabase, ctx.userId, id, row.created_by_user_id);
    if (!allowed) return null;
  }
  // Keep the editor's preview in sync with care and learning recorded after
  // draft creation. Sent reports keep the exact snapshot parents received.
  if (row.report_type === "daily" && row.status !== "sent") {
    const snapshot = await toddlerSendSnapshot(supabase, { ...row, section_guidance: null });
    if (snapshot) row = { ...row, ...snapshot };
  }
  if (row.status !== "sent") {
    // Unsent reports follow their template as it is now.
    const layout = await templateLayoutSnapshot(supabase, row);
    if (layout) row = { ...row, ...layout };
    const progress = await termProgressSnapshot(supabase, row);
    if (progress) row = { ...row, ...progress };
    const grades = await elementaryGradeSnapshot(supabase, row);
    if (grades) row = { ...row, ...grades };
    const attendance = await attendanceSnapshot(supabase, row);
    if (attendance) row = { ...row, ...attendance };
  }
  let senMarkingMissing = false;
  if (row.status !== "sent" && row.report_type === "major" && row.period_start && row.period_end) {
    const sen = await senProgressForChild(supabase, {
      classroomId: row.classroom_id,
      studentId: row.student_id,
      periodStart: row.period_start,
      periodEnd: row.period_end,
      reportingPeriod: "end_of_term",
    }).catch(() => null);
    senMarkingMissing = !!sen && sen.rows.length === 0;
  }
  const tplJoin = row.report_templates;
  const reportSectionMeta = (row.section_meta as SectionMeta | null) ?? {};
  const joinedTemplateMeta: SectionMeta =
    tplJoin && (tplJoin.school_id as string) === ctx.schoolId
      ? ((tplJoin.section_meta as SectionMeta | null) ?? {})
      : {};
  const templateSectionMeta: SectionMeta = { ...joinedTemplateMeta, ...reportSectionMeta };
  const [templateLogoUrl, { count: priorSubmissionCount }, media] = await Promise.all([
    fetchTemplateLogoUrl(supabase, row.template_id, ctx.schoolId),
    supabase
      .from("report_review_actions")
      .select("id", { count: "exact", head: true })
      .eq("report_id", id)
      .eq("action_type", "submitted"),
    listToddlerReportMedia(supabase, row.toddler_daily_log_id),
  ]);
  return {
    id: row.id,
    studentId: row.student_id,
    studentName: fullName(row.students),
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
    authorName: teacherDisplayName(row.users),
    createdByUserId: row.created_by_user_id,
    approvedByUserId: row.approved_by_user_id,
    approvedAt: row.approved_at,
    sentAt: row.sent_at,
    aiScore: row.ai_score,
    aiFlags: row.ai_flags,
    aiReasoning: row.ai_reasoning,
    aiScoredAt: row.ai_scored_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    hasBeenSubmitted: (priorSubmissionCount ?? 0) > 0,
    senMarkingMissing,
  };
}
