import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { createAdminClient } from "@/utils/supabase/admin";
import { sendReport, WorkflowError } from "@/lib/reports/workflow";
import { drainPendingReports, StubEmailSender } from "@/lib/admin/email-worker";
import { ResendEmailSender } from "@/lib/email/resend";
import { auditLog } from "@/lib/audit/log";

const scopeSchema = z.object({ classroomId: z.string().uuid(), termId: z.string().uuid() });
const publishSchema = scopeSchema.extend({
  reports: z
    .array(z.object({ id: z.string().uuid(), updatedAt: z.string() }))
    .min(1)
    .max(100),
});

async function loadScope(
  user: { userId: string; schoolId: string },
  classroomId: string,
  termId: string
) {
  const db = createAdminClient();
  const [actor, classroom, term] = await Promise.all([
    db.from("users").select("role, status, school_id").eq("id", user.userId).maybeSingle(),
    db
      .from("classrooms")
      .select("id, name")
      .eq("id", classroomId)
      .eq("school_id", user.schoolId)
      .maybeSingle(),
    db
      .from("school_terms")
      .select("id, name")
      .eq("id", termId)
      .eq("school_id", user.schoolId)
      .maybeSingle(),
  ]);
  if (
    actor.error ||
    actor.data?.role !== "admin" ||
    actor.data?.status !== "active" ||
    actor.data.school_id !== user.schoolId ||
    classroom.error ||
    !classroom.data ||
    term.error ||
    !term.data
  )
    return null;
  const result = await db
    .from("reports")
    .select("id, updated_at, student_id, students!inner(school_id)")
    .eq("classroom_id", classroomId)
    .eq("term_id", termId)
    .eq("report_type", "major")
    .eq("status", "approved")
    .eq("students.school_id", user.schoolId);
  if (result.error) throw new Error("Could not load approved reports");
  return { db, classroom: classroom.data, term: term.data, reports: result.data ?? [] };
}

export async function GET(req: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  if (auth.user.role !== "admin")
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  const parsed = scopeSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success)
    return NextResponse.json({ error: "Choose a class and term" }, { status: 400 });
  try {
    const scope = await loadScope(auth.user, parsed.data.classroomId, parsed.data.termId);
    if (!scope) return NextResponse.json({ error: "Team access denied" }, { status: 403 });
    return NextResponse.json({
      classroom: scope.classroom.name,
      term: scope.term.name,
      reports: scope.reports.map((row) => ({ id: row.id, updatedAt: row.updated_at })),
    });
  } catch {
    return NextResponse.json({ error: "Could not load approved reports" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  if (auth.user.role !== "admin")
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  if (process.env.NODE_ENV === "development") {
    return NextResponse.json(
      { error: "Publishing is disabled in local preview. No results or emails were sent." },
      { status: 409 }
    );
  }
  const parsed = publishSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "Invalid publication selection" }, { status: 400 });
  try {
    const input = parsed.data;
    const scope = await loadScope(auth.user, input.classroomId, input.termId);
    if (!scope) return NextResponse.json({ error: "Team access denied" }, { status: 403 });
    const selected = new Map(input.reports.map((row) => [row.id, row.updatedAt]));
    if (
      selected.size !== input.reports.length ||
      input.reports.some(
        (row) =>
          !scope.reports.some(
            (report) => report.id === row.id && report.updated_at === row.updatedAt
          )
      )
    ) {
      return NextResponse.json(
        { error: "Reports changed or do not belong to this team and term. Reload the preview." },
        { status: 409 }
      );
    }
    const hasKey = Boolean(process.env.RESEND_API_KEY?.trim());
    if (!hasKey && process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "Email delivery is not configured" }, { status: 503 });
    }
    const outcomes: Array<{ id: string; ok: boolean; error?: string }> = [];
    for (const row of scope.reports.filter((report) => selected.has(report.id))) {
      try {
        const guardians = await scope.db
          .from("student_guardians")
          .select("guardian_id")
          .eq("student_id", row.student_id)
          .eq("receives_reports", true);
        if (guardians.error || !guardians.data?.length) throw new Error("No eligible guardians");
        const publication = await sendReport(
          {
            supabase: scope.db,
            reportId: row.id,
            actorUserId: auth.user.userId,
            expectedTeamPublication: {
              classroomId: input.classroomId,
              termId: input.termId,
              updatedAt: selected.get(row.id)!,
            },
          },
          guardians.data.map((guardian) => guardian.guardian_id),
          {}
        );
        const drain = await drainPendingReports(
          scope.db,
          hasKey ? new ResendEmailSender() : new StubEmailSender(),
          {
            reportId: publication.reportId,
          }
        );
        if (drain.failed || drain.needsReview)
          throw new Error(
            "Published, but email delivery needs review. Do not republish; check the delivery queue."
          );
        outcomes.push({ id: row.id, ok: true });
      } catch (error) {
        outcomes.push({
          id: row.id,
          ok: false,
          error: error instanceof Error ? error.message : "Publication failed",
        });
      }
    }
    await auditLog({
      actor_id: auth.user.userId,
      actor_role: auth.user.role,
      action: "publish_team_reports",
      target_table: "reports",
      metadata: {
        classroom_id: input.classroomId,
        term_id: input.termId,
        published: outcomes.filter((row) => row.ok).length,
        failed: outcomes.filter((row) => !row.ok).length,
      },
    });
    return NextResponse.json({ outcomes });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Publication failed" },
      { status: error instanceof WorkflowError && error.code === "forbidden" ? 403 : 500 }
    );
  }
}
