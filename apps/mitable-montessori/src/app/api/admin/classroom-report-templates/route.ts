import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api/admin-auth";
import { auditLog } from "@/lib/audit/log";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  classroomReportGroup,
  findClassroomReportTemplate,
} from "@/lib/reports/configured-template";
import { rewriteReportsToTemplate } from "@/lib/reports/template-layout";
import type { SectionMeta } from "@/lib/report-templates/sections";

const KINDS = ["Daily", "Major", "Incident"] as const;
const REPORT_TYPE: Record<(typeof KINDS)[number], string> = {
  Daily: "daily",
  Major: "major",
  Incident: "incident",
};

const PutSchema = z.object({
  classroom_id: z.string().uuid(),
  kind: z.enum(KINDS),
  /** null clears the choice, so the class type's default applies again. */
  template_id: z.string().uuid().nullable(),
});

async function classroomInSchool(
  db: ReturnType<typeof createAdminClient>,
  classroomId: string,
  schoolId: string
) {
  const { data, error } = await db
    .from("classrooms")
    .select("id, code, school_id")
    .eq("id", classroomId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data && (data.school_id as string) === schoolId
    ? (data as { id: string; code: string | null })
    : null;
}

/** The templates a classroom can use and the one it uses for each kind of report. */
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const classroomId = new URL(req.url).searchParams.get("classroom_id") ?? "";
  if (!z.string().uuid().safeParse(classroomId).success) {
    return NextResponse.json({ error: "classroom_id is required" }, { status: 400 });
  }
  const db = createAdminClient();
  const classroom = await classroomInSchool(db, classroomId, auth.user.schoolId);
  if (!classroom) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const [templates, assigned] = await Promise.all([
    db
      .from("report_templates")
      .select("id, name, kind, default_for, updated_at")
      .eq("school_id", auth.user.schoolId)
      .eq("is_active", true)
      .order("name"),
    db
      .from("classroom_report_templates")
      .select("kind, template_id")
      .eq("classroom_id", classroomId),
  ]);
  if (templates.error)
    return NextResponse.json({ error: templates.error.message }, { status: 500 });
  if (assigned.error) return NextResponse.json({ error: assigned.error.message }, { status: 500 });

  const group = classroomReportGroup(classroom.code);
  const rows = (templates.data ?? []) as Array<{
    id: string;
    name: string;
    kind: string;
    default_for: string | null;
    updated_at: string;
  }>;
  const byKind = Object.fromEntries(
    KINDS.map((kind) => {
      const options = rows.filter((row) => row.kind === kind);
      const fallback =
        options.find((row) => row.default_for === group) ??
        options.find((row) => row.default_for === "all") ??
        null;
      const chosen = (assigned.data ?? []).find((row) => row.kind === kind)?.template_id ?? null;
      return [
        kind,
        {
          templateId: chosen,
          fallback: fallback ? { id: fallback.id, name: fallback.name } : null,
          options: options.map((row) => ({ id: row.id, name: row.name })),
        },
      ];
    })
  );
  return NextResponse.json({ kinds: byKind });
}

/** Sets or clears the template a classroom uses for one kind of report. */
export async function PUT(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const parsed = PutSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const { classroom_id: classroomId, kind, template_id: templateId } = parsed.data;
  const db = createAdminClient();
  const classroom = await classroomInSchool(db, classroomId, auth.user.schoolId);
  if (!classroom) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (templateId === null) {
    const { error } = await db
      .from("classroom_report_templates")
      .delete()
      .eq("classroom_id", classroomId)
      .eq("kind", kind);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  } else {
    const { data: template, error: templateError } = await db
      .from("report_templates")
      .select("id, school_id, kind, is_active")
      .eq("id", templateId)
      .maybeSingle();
    if (templateError) return NextResponse.json({ error: templateError.message }, { status: 500 });
    if (
      !template ||
      (template.school_id as string) !== auth.user.schoolId ||
      template.kind !== kind ||
      !template.is_active
    ) {
      return NextResponse.json(
        { error: "Pick an active template of this report type from your school." },
        { status: 400 }
      );
    }
    const { error } = await db.from("classroom_report_templates").upsert(
      {
        classroom_id: classroomId,
        kind,
        template_id: templateId,
        school_id: auth.user.schoolId,
        updated_by_user_id: auth.user.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "classroom_id,kind" }
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Every unsent report of this kind in the class is rewritten to the template
  // the class now uses: only that template's sections, in its order, with
  // anything taken out kept in report_section_removals. Sent reports stay.
  let reportsMoved = 0;
  try {
    const now = await findClassroomReportTemplate(
      db,
      auth.user.schoolId,
      kind,
      classroom.code,
      classroomId
    );
    if (now) {
      const result = await rewriteReportsToTemplate(db, {
        templateId: now.id,
        template: {
          sections: now.sections ?? [],
          section_meta: (now.section_meta as SectionMeta | null) ?? {},
          section_guidance: now.section_guidance ?? {},
        },
        actorUserId: auth.user.userId,
        reason: "classroom_template_set",
        schoolId: auth.user.schoolId,
        add: "all",
        where: { classroomId, reportType: REPORT_TYPE[kind] },
        moveTo: true,
      });
      reportsMoved = result.reportsUpdated;
    }
  } catch (err) {
    return NextResponse.json(
      {
        error:
          "The choice was saved, but some unsent reports were not updated. Save again to retry.",
        details: err instanceof Error ? err.message : String(err),
      },
      { status: 500 }
    );
  }

  await auditLog({
    actor_id: auth.user.userId,
    actor_role: "admin",
    action: "classroom.report_template.set",
    target_table: "classrooms",
    target_id: classroomId,
    metadata: { kind, template_id: templateId, reports_moved: reportsMoved },
  });
  return NextResponse.json({ ok: true, reportsMoved });
}
