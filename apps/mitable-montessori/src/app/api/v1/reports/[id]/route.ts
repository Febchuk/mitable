import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/utils/supabase/admin";
import { requireTeacherForClassroom, requireUser } from "@/lib/api/auth";
import { auditLog } from "@/lib/audit/log";
import { getReport } from "@/lib/queries/reports";
import { UpdateReportRequestSchema } from "@/lib/schemas/report";
import { scoreAndPersistReport } from "@/lib/reports/score-and-persist";
import { reportAiScoringEnabled } from "@/lib/feature-flags";
import { directorComments } from "@/lib/reports/director-comment";
import type { SectionMeta } from "@/lib/report-templates/sections";
import { fieldPayloadToReadableText } from "@/lib/reports/template-field-payload";
import { attendanceMetaAfterSave } from "@/lib/reports/attendance-snapshot";
import { describeAuditedReportChanges, summarizeReportChanges } from "@/lib/audit/report-changes";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  const report = await getReport(id);
  if (!report) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({ report });
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;

  const body = await req.json().catch(() => null);
  const parsed = UpdateReportRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  if (Object.keys(parsed.data).length === 0) {
    return NextResponse.json({ error: "No fields to update" }, { status: 400 });
  }

  // Use admin client to dodge the reports RLS recursion. School-isolation
  // enforced explicitly via the joined students.school_id check below.
  const supabase = createAdminClient();

  const { data: existing } = await supabase
    .from("reports")
    .select(
      "id, status, report_type, updated_at, title, classroom_id, student_id, term_id, sections, section_meta, created_by_user_id, students!inner(school_id)"
    )
    .eq("id", id)
    .maybeSingle();
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const studentSchool = (existing as unknown as { students: { school_id: string } | null }).students
    ?.school_id;
  if (studentSchool !== auth.user.schoolId) {
    return NextResponse.json({ error: "Not in your school" }, { status: 403 });
  }

  if (existing.status === "sent") {
    return NextResponse.json({ error: "Sent reports cannot be edited" }, { status: 409 });
  }
  // School + classroom boundaries stay as they are: only an admin in the same
  // school or a teacher still assigned to the report's classroom may write.
  if (auth.user.role !== "admin" && !(await requireTeacherForClassroom(existing.classroom_id))) {
    return NextResponse.json({ error: "Not assigned to this classroom" }, { status: 403 });
  }
  // A stale editor (another tab, a phone left open) must not overwrite an edit
  // it never saw. The editor sends the revision it loaded; a mismatch is a
  // conflict the person resolves by reloading.
  if (parsed.data.baseUpdatedAt && parsed.data.baseUpdatedAt !== existing.updated_at) {
    return NextResponse.json(
      { error: "This report changed elsewhere. Reload before saving your edits." },
      { status: 409 }
    );
  }

  const savedSections = (existing.sections ?? []) as Array<{
    id: string;
    heading: string;
    paragraphs: Array<{ id: string; html: string }>;
  }>;
  const meta = (existing.section_meta ?? {}) as SectionMeta;
  const protectedSections = directorComments(savedSections, meta);
  // The director's comment is a manual field. On end-of-term ("major") reports
  // the staff member who can already edit this report authors it themselves —
  // there is no in-app director handoff. Every other report type keeps the
  // admin-only field, which a non-admin can never remove or rename. Sent reports
  // were rejected above.
  const reportType = (existing as unknown as { report_type: string }).report_type;
  // On end-of-term reports the teacher owns the director's comment like any other
  // section, so they may also remove it. Elsewhere it stays admin-only.
  if (auth.user.role !== "admin" && reportType !== "major" && parsed.data.sections) {
    const incomingSections = directorComments(parsed.data.sections, meta);
    const sameHeadings =
      incomingSections.length === protectedSections.length &&
      incomingSections.every((section) =>
        protectedSections.some((saved) => saved.heading === section.heading)
      ) &&
      protectedSections.every((saved) =>
        incomingSections.some((section) => section.heading === saved.heading)
      );
    if (!sameHeadings) {
      return NextResponse.json(
        {
          error:
            "The director's comment cannot be removed or renamed. Reload the report before saving other edits.",
        },
        { status: 403 }
      );
    }
    if (JSON.stringify(incomingSections) !== JSON.stringify(protectedSections)) {
      return NextResponse.json(
        {
          error:
            "Only an admin can change the director's comment. Reload the report before saving other edits.",
        },
        { status: 403 }
      );
    }
  }

  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (parsed.data.title !== undefined) update.title = parsed.data.title;
  if (parsed.data.body !== undefined) update.body = parsed.data.body;
  if (parsed.data.sections !== undefined) {
    update.sections = parsed.data.sections;
    // The editor shows refreshed attendance; saving that back keeps it the app's text,
    // so it keeps refreshing. A person's own change is left for them (see attendanceSnapshot).
    const attendanceMeta = await attendanceMetaAfterSave(
      supabase,
      {
        report_type: reportType,
        term_id: (existing as unknown as { term_id?: string | null }).term_id ?? null,
        student_id: (existing as unknown as { student_id: string }).student_id,
        classroom_id: existing.classroom_id,
        sections: savedSections,
        section_meta: meta,
      },
      parsed.data.sections
    );
    if (attendanceMeta) update.section_meta = attendanceMeta;
  }
  // Never let a body-only write bypass the protected structured comment.
  if (
    protectedSections.length &&
    (parsed.data.sections !== undefined || parsed.data.body !== undefined)
  ) {
    update.body = (parsed.data.sections ?? savedSections)
      .map(
        (section) =>
          `# ${section.heading}\n\n${section.paragraphs.map((paragraph) => fieldPayloadToReadableText(paragraph.html)).join("\n\n")}`
      )
      .join("\n\n");
  }

  // A teacher editing a report that's awaiting review pulls it back to draft so the
  // reviewer doesn't see a moving target. Logged as an `edited` review
  // action with notes that explain the auto-revert. End-of-term reports are
  // exempt: staff keep editing a saved draft or a legacy awaiting-review copy
  // in place until it is published, without a return-to-draft round trip.
  const revertedFromReview =
    auth.user.role !== "admin" &&
    (existing as unknown as { status: string }).status === "submitted_for_review" &&
    (existing as unknown as { report_type: string }).report_type !== "major";
  if (revertedFromReview) {
    update.status = "draft";
  }

  let mutation = supabase.from("reports").update(update).eq("id", id).eq("status", existing.status);
  if (existing.updated_at) mutation = mutation.eq("updated_at", existing.updated_at);
  const { data: saved, error } = await mutation.select("id, updated_at").maybeSingle();
  if (error) {
    return NextResponse.json(
      { error: "Failed to update report", details: error.message },
      { status: 500 }
    );
  }
  if (!saved) {
    return NextResponse.json(
      { error: "This report changed while saving. Reload it before saving again." },
      { status: 409 }
    );
  }

  if (revertedFromReview) {
    await supabase.from("report_review_actions").insert({
      report_id: id,
      action_by_user_id: auth.user.userId,
      action_type: "edited",
      notes: "Teacher edited while awaiting review; reverted to draft for resubmission.",
    });
  }

  const changeSummary =
    parsed.data.sections !== undefined || parsed.data.title !== undefined
      ? describeAuditedReportChanges(
          summarizeReportChanges(
            savedSections,
            parsed.data.sections ?? savedSections,
            parsed.data.title !== undefined &&
              parsed.data.title !== (existing as unknown as { title?: string }).title
          )
        )
      : null;
  await auditLog({
    actor_id: auth.user.userId,
    actor_role: auth.user.role,
    action: "report.update",
    target_table: "reports",
    target_id: id,
    metadata: {
      fields: Object.keys(parsed.data),
      reverted_from_review: revertedFromReview,
      change_summary: changeSummary,
    },
  });

  revalidatePath(`/app/reports/${id}`);
  revalidatePath(`/admin/reports/${id}`);
  revalidatePath("/app/reports");
  revalidatePath("/admin/reports");

  // Fire-and-forget re-score on content edits. Only triggers when body or
  // sections changed (title-only edits don't move the score). We don't
  // await — autosave must stay fast; the score will land on the next
  // refresh.
  const contentChanged = parsed.data.body !== undefined || parsed.data.sections !== undefined;
  if (contentChanged && reportAiScoringEnabled()) {
    scoreAndPersistReport({ supabase, reportId: id }).catch((err) => {
      console.error("autosave re-score failed", err);
    });
  }

  return NextResponse.json({
    ok: true,
    revertedFromReview,
    updatedAt: (saved as { updated_at?: string }).updated_at,
  });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;

  const supabase = createAdminClient();

  const { data: existing } = await supabase
    .from("reports")
    .select("id, classroom_id, students!inner(school_id)")
    .eq("id", id)
    .maybeSingle();
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const studentSchool = (existing as unknown as { students: { school_id: string } | null }).students
    ?.school_id;
  if (studentSchool !== auth.user.schoolId) {
    return NextResponse.json({ error: "Not in your school" }, { status: 403 });
  }

  const classroomId = existing.classroom_id as string;
  const allowed = auth.user.role === "admin" || (await requireTeacherForClassroom(classroomId));
  if (!allowed) {
    return NextResponse.json({ error: "Not allowed to delete this report" }, { status: 403 });
  }

  const { error: delRecipients } = await supabase
    .from("report_recipients")
    .delete()
    .eq("report_id", id);
  if (delRecipients) {
    return NextResponse.json(
      { error: "Failed to delete report recipients", details: delRecipients.message },
      { status: 500 }
    );
  }

  const { error: delActions } = await supabase
    .from("report_review_actions")
    .delete()
    .eq("report_id", id);
  if (delActions) {
    return NextResponse.json(
      { error: "Failed to delete review history", details: delActions.message },
      { status: 500 }
    );
  }

  const { error: delReport } = await supabase.from("reports").delete().eq("id", id);
  if (delReport) {
    return NextResponse.json(
      { error: "Failed to delete report", details: delReport.message },
      { status: 500 }
    );
  }

  await auditLog({
    actor_id: auth.user.userId,
    actor_role: auth.user.role,
    action: "report.delete",
    target_table: "reports",
    target_id: id,
    metadata: {},
  });

  revalidatePath("/app/reports");
  revalidatePath("/admin/reports");

  return NextResponse.json({ ok: true });
}
