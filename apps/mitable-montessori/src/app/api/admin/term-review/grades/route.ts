import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api/admin-auth";
import { auditLog } from "@/lib/audit/log";
import { createAdminClient } from "@/utils/supabase/admin";

const score = (max: number) => z.number().finite().min(0).max(max).multipleOf(0.01);

const GradeSchema = z.object({
  gradeId: z.string().uuid(),
  expectedUpdatedAt: z.string().min(1).max(80),
  caScore: score(40),
  aflScore: score(40),
  classParticipationScore: score(20),
  comments: z.string().trim().max(4000).nullable(),
});

const TermCommentSchema = z.object({
  classroomId: z.string().uuid(),
  studentId: z.string().uuid(),
  termId: z.string().uuid(),
  comment: z.string().trim().max(4000).nullable(),
});

/**
 * Head of learning corrects a saved grade (CA, AFL, class participation, teacher comment).
 * Reports read grades from these rows when they are opened and published, so the corrected
 * scores appear in the report without touching its saved sections.
 */
export async function PATCH(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const parsed = GradeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json(
      { error: "Check the scores: CA and AFL are out of 40, class participation out of 20." },
      { status: 400 }
    );
  const input = parsed.data;
  const db = createAdminClient();
  const percentage =
    Math.round((input.caScore + input.aflScore + input.classParticipationScore) * 100) / 100;
  const { data, error } = await db
    .from("elementary_exam_grades")
    .update({
      ca_score: input.caScore,
      afl_score: input.aflScore,
      class_participation_score: input.classParticipationScore,
      percentage,
      grade_label: "",
      comments: input.comments?.trim() || null,
    })
    .eq("id", input.gradeId)
    .eq("school_id", auth.user.schoolId)
    .eq("updated_at", input.expectedUpdatedAt)
    .select(
      "id, student_id, classroom_id, term_id, subject, assessment_name, percentage, ca_score, class_participation_score, afl_score, comments, updated_at"
    )
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Could not save the grade" }, { status: 500 });
  if (!data)
    return NextResponse.json(
      { error: "This grade changed since you opened the class. Reload before saving." },
      { status: 409 }
    );
  await auditLog({
    actor_id: auth.user.userId,
    actor_role: auth.user.role,
    action: "elementary_grade.admin_update",
    target_table: "elementary_exam_grades",
    target_id: data.id as string,
    metadata: {
      student_id: data.student_id,
      classroom_id: data.classroom_id,
      term_id: data.term_id,
      subject: data.subject,
    },
  });
  return NextResponse.json({
    grade: {
      id: data.id,
      subject: data.subject,
      assessmentName: data.assessment_name,
      caScore: data.ca_score == null ? null : Number(data.ca_score),
      aflScore: data.afl_score == null ? null : Number(data.afl_score),
      classParticipationScore:
        data.class_participation_score == null ? null : Number(data.class_participation_score),
      percentage: Number(data.percentage),
      comments: data.comments ?? null,
      updatedAt: data.updated_at,
    },
  });
}

/** Head of learning edits a child's overall end-of-term grade comment. */
export async function PUT(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const parsed = TermCommentSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the comment" }, { status: 400 });
  const input = parsed.data;
  const db = createAdminClient();
  const [classroom, student, term] = await Promise.all([
    db
      .from("classrooms")
      .select("id")
      .eq("id", input.classroomId)
      .eq("school_id", auth.user.schoolId)
      .maybeSingle(),
    db
      .from("students")
      .select("id")
      .eq("id", input.studentId)
      .eq("school_id", auth.user.schoolId)
      .maybeSingle(),
    db
      .from("school_terms")
      .select("id")
      .eq("id", input.termId)
      .eq("school_id", auth.user.schoolId)
      .maybeSingle(),
  ]);
  if (!classroom.data || !student.data || !term.data)
    return NextResponse.json({ error: "Not in your school" }, { status: 403 });
  const scope = {
    school_id: auth.user.schoolId,
    classroom_id: input.classroomId,
    student_id: input.studentId,
    term_id: input.termId,
  };
  const comment = input.comment?.trim() || null;
  const { error } = comment
    ? await db
        .from("elementary_term_grade_comments")
        .upsert(
          { ...scope, comment, overall_grade_label: null, recorded_by_user_id: auth.user.userId },
          { onConflict: "term_id,classroom_id,student_id" }
        )
    : await db
        .from("elementary_term_grade_comments")
        .delete()
        .eq("school_id", scope.school_id)
        .eq("classroom_id", scope.classroom_id)
        .eq("student_id", scope.student_id)
        .eq("term_id", scope.term_id);
  if (error) return NextResponse.json({ error: "Could not save the comment" }, { status: 500 });
  await auditLog({
    actor_id: auth.user.userId,
    actor_role: auth.user.role,
    action: "elementary_term_comment.admin_update",
    target_table: "elementary_term_grade_comments",
    metadata: {
      classroom_id: input.classroomId,
      term_id: input.termId,
      student_id: input.studentId,
    },
  });
  return NextResponse.json({ ok: true, comment });
}
