import { projectLetterHasContent } from "@/lib/reports/project-letter";
import { getReport } from "@/lib/queries/reports";
import { NextResponse } from "next/server";
import { auditLog } from "@/lib/audit/log";
import { requireUser } from "@/lib/api/auth";
import { createAdminClient } from "@/utils/supabase/admin";
import { SendReportSchema } from "@/lib/schemas/report";
import { sendReport, WorkflowError } from "@/lib/reports/workflow";
import { drainPendingReports, StubEmailSender } from "@/lib/admin/email-worker";
import { ResendEmailSender } from "@/lib/email/resend";
import { canPublishEndOfTerm } from "@/lib/reports/publication-access";

export async function POST(req: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const body = await req.json().catch(() => null);
  const parsed = SendReportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const visibleReport = await getReport(parsed.data.reportId);
  if (!visibleReport) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }
  if (
    visibleReport.reportType === "major" &&
    !(await canPublishEndOfTerm(
      createAdminClient(),
      auth.user.userId,
      visibleReport.classroomId,
      visibleReport.studentId
    ))
  ) {
    return NextResponse.json(
      { error: "Only an active school admin can publish end-of-term results." },
      { status: 403 }
    );
  }

  if (visibleReport.reportType === "project" && !projectLetterHasContent(visibleReport)) {
    return NextResponse.json({ error: "Write the letter before sending it" }, { status: 400 });
  }

  // Production must have a real mailer — stub would mark delivery "sent" with no email.
  const hasResendKey = Boolean(process.env.RESEND_API_KEY?.trim());
  if (!hasResendKey && process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "Email delivery is not configured. Ask an admin to set RESEND_API_KEY." },
      { status: 503 }
    );
  }

  const supabase = createAdminClient();

  // Lookup guardian emails. Honors `student_guardians.receives_reports = true`.
  const { data: report } = await supabase
    .from("reports")
    .select("id, student_id")
    .eq("id", parsed.data.reportId)
    .maybeSingle();
  if (!report) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  const { data: links } = await supabase
    .from("student_guardians")
    .select("guardian_id, receives_reports, guardians(id, email)")
    .eq("student_id", report.student_id)
    .in("guardian_id", parsed.data.guardianRefs)
    .eq("receives_reports", true);
  if (!links || links.length === 0) {
    return NextResponse.json(
      { error: "No eligible guardians (receives_reports=true) for that selection" },
      { status: 400 }
    );
  }

  const emailMap: Record<string, string> = {};
  for (const link of links) {
    const guardians = (
      link as {
        guardians:
          | { id: string; email: string | null }
          | { id: string; email: string | null }[]
          | null;
      }
    ).guardians;
    const g = Array.isArray(guardians) ? guardians[0] : guardians;
    if (g?.email) emailMap[g.id] = g.email;
  }

  try {
    const publication = await sendReport(
      {
        supabase,
        reportId: parsed.data.reportId,
        actorUserId: auth.user.userId,
      },
      links.map((l) => (l as { guardian_id: string }).guardian_id),
      emailMap,
      parsed.data.messageBody
    );
    await auditLog({
      actor_id: auth.user.userId,
      actor_role: auth.user.role,
      action: "send_report",
      target_table: "reports",
      target_id: parsed.data.reportId,
      metadata: { recipient_count: links.length },
    });
    // Drain emails inline so any authenticated user (teacher or admin) can
    // trigger delivery without needing to call the admin-only drain endpoint.
    const sender = hasResendKey ? new ResendEmailSender() : new StubEmailSender();
    const drain = await drainPendingReports(supabase, sender, {
      reportId: publication.reportId,
    });
    if (drain.failed > 0 || drain.needsReview > 0) {
      const detail = drain.failures
        .map((f) => f.error)
        .filter(Boolean)
        .slice(0, 3)
        .join("; ");
      return NextResponse.json(
        {
          error:
            drain.needsReview > 0
              ? "The report is shared. An admin needs to check whether the earlier email arrived before it can be retried. No repeat email was sent."
              : drain.sent === 0
                ? `Couldn't deliver the report email${detail ? `: ${detail}` : "."}`
                : `Delivered to ${drain.sent} guardian(s), but ${drain.failed} failed${detail ? `: ${detail}` : "."}`,
          recipientCount: links.length,
          drain,
        },
        { status: 502 }
      );
    }
    return NextResponse.json({
      ok: true,
      recipientCount: links.length,
      publication,
      drain,
    });
  } catch (err) {
    if (err instanceof WorkflowError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.code === "not_found" ? 404 : err.code === "forbidden" ? 403 : 409 }
      );
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
