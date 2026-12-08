import type { SupabaseClient } from "@supabase/supabase-js";
import type { MarkingSchema } from "@/lib/progress/marking-schemas";

/**
 * Admin CRUD primitives. Pure functions over a Supabase client + the actor's
 * school_id / user_id. Reused by:
 *   - REST route handlers under /api/admin/*
 *   - The admin agent's reference tools (Phase 4 Week 11)
 *
 * Every write returns the row id. Soft deletes use `archived_at` /
 * `status='archived'`; nothing here issues a DELETE.
 */

export interface AdminContext {
  supabase: SupabaseClient;
  schoolId: string;
  actorUserId: string;
}

export class AdminError extends Error {
  constructor(
    message: string,
    public code: "not_found" | "conflict" | "db_error" | "invalid"
  ) {
    super(message);
  }
}

async function insertReturningId(
  ctx: AdminContext,
  table: string,
  row: Record<string, unknown>
): Promise<string> {
  const { data, error } = await ctx.supabase.from(table).insert(row).select("id").single();
  if (error || !data) throw new AdminError(error?.message ?? `Insert failed`, "db_error");
  return (data as { id: string }).id;
}

// === Users ===
export async function createUser(
  ctx: AdminContext,
  input: {
    role: "admin" | "teacher";
    first_name: string;
    last_name: string;
    email: string;
    phone?: string;
  }
) {
  return insertReturningId(ctx, "users", {
    school_id: ctx.schoolId,
    role: input.role,
    first_name: input.first_name,
    last_name: input.last_name,
    email: input.email,
    phone: input.phone ?? null,
    status: "active",
  });
}

// === Students ===
export async function createStudent(
  ctx: AdminContext,
  input: {
    first_name: string;
    last_name: string;
    middle_name?: string;
    preferred_name?: string;
    admission_number?: string;
    birth_date?: string;
    nicknames?: string[];
    notes?: string;
    sex?: string;
    state?: string;
    country?: string;
    school_attended?: string;
    health_info?: string;
    religion?: string;
    parent_marital_status?: string;
    hospital?: string;
    place_of_worship?: string;
    house?: string;
    academic_term?: string;
    academic_year?: string;
    term_status_changed?: string;
    student_status?: string;
    year_status_changed?: string;
  }
) {
  return insertReturningId(ctx, "students", {
    school_id: ctx.schoolId,
    first_name: input.first_name,
    last_name: input.last_name,
    middle_name: input.middle_name?.trim() || null,
    preferred_name: input.preferred_name ?? null,
    admission_number: input.admission_number?.trim() || null,
    birth_date: input.birth_date ?? null,
    nicknames: input.nicknames ?? [],
    notes: input.notes ?? null,
    sex: input.sex?.trim() || null,
    state: input.state?.trim() || null,
    country: input.country?.trim() || null,
    school_attended: input.school_attended?.trim() || null,
    health_info: input.health_info?.trim() || null,
    religion: input.religion?.trim() || null,
    parent_marital_status: input.parent_marital_status?.trim() || null,
    hospital: input.hospital?.trim() || null,
    place_of_worship: input.place_of_worship?.trim() || null,
    house: input.house?.trim() || null,
    academic_term: input.academic_term?.trim() || null,
    academic_year: input.academic_year?.trim() || null,
    term_status_changed: input.term_status_changed?.trim() || null,
    student_status: input.student_status?.trim() || null,
    year_status_changed: input.year_status_changed?.trim() || null,
  });
}

export async function updateStudent(
  ctx: AdminContext,
  studentId: string,
  fields: Record<string, unknown>
): Promise<void> {
  const { error } = await ctx.supabase
    .from("students")
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq("id", studentId)
    .eq("school_id", ctx.schoolId);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function updateGuardian(
  ctx: AdminContext,
  guardianId: string,
  input: {
    first_name?: string;
    last_name?: string;
    email?: string;
    phone?: string;
    alternative_phone?: string;
    contact_address?: string;
    preferred_contact_method?: "email" | "phone" | "either";
  }
): Promise<void> {
  const { data: existing, error: readErr } = await ctx.supabase
    .from("guardians")
    .select("id, email, auth_user_id")
    .eq("id", guardianId)
    .eq("school_id", ctx.schoolId)
    .maybeSingle();
  if (readErr) throw new AdminError(readErr.message, "db_error");
  if (!existing) throw new AdminError("Guardian not found", "not_found");

  const nextEmail = input.email?.trim() || null;
  if (existing.auth_user_id && nextEmail !== existing.email) {
    throw new AdminError(
      "This guardian has an active parent account; their sign-in email cannot be changed here",
      "invalid"
    );
  }

  const { error } = await ctx.supabase
    .from("guardians")
    .update({
      first_name: input.first_name?.trim(),
      last_name: input.last_name?.trim(),
      email: nextEmail,
      phone: input.phone?.trim() || null,
      alternative_phone: input.alternative_phone?.trim() || null,
      contact_address: input.contact_address?.trim() || null,
      preferred_contact_method: input.preferred_contact_method ?? "either",
      updated_at: new Date().toISOString(),
    })
    .eq("id", guardianId)
    .eq("school_id", ctx.schoolId);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function archiveStudent(
  ctx: AdminContext,
  studentId: string,
  _reason: string
): Promise<void> {
  const { error } = await ctx.supabase
    .from("students")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", studentId)
    .eq("school_id", ctx.schoolId);
  if (error) throw new AdminError(error.message, "db_error");
}

// === Guardians ===
export async function createGuardian(
  ctx: AdminContext,
  input: {
    first_name?: string;
    last_name?: string;
    email?: string;
    phone?: string;
    alternative_phone?: string;
    contact_address?: string;
    preferred_contact_method?: "email" | "phone" | "either";
  }
) {
  const email = input.email?.trim() || undefined;
  let matchingStaffAuthUserId: string | null = null;

  if (email) {
    const normalizedEmail = email.toLowerCase();
    const { data: matches, error } = await ctx.supabase
      .from("guardians")
      .select("id, email, auth_user_id")
      .eq("school_id", ctx.schoolId)
      .ilike("email", email);
    if (error) throw new AdminError(error.message, "db_error");

    const exactMatches = (matches ?? []).filter(
      (guardian) => guardian.email?.trim().toLowerCase() === normalizedEmail
    );
    const existing =
      exactMatches.find((guardian) => guardian.auth_user_id !== null) ?? exactMatches[0];
    if (existing?.auth_user_id) return existing.id;

    // A teacher or administrator can also be a parent. If their existing
    // school login uses this email, connect the guardian profile to that same
    // auth identity so their children appear in the parent portal immediately.
    const { data: staffMatches, error: staffError } = await ctx.supabase
      .from("users")
      .select("id, email")
      .eq("school_id", ctx.schoolId)
      .ilike("email", email);
    if (staffError) throw new AdminError(staffError.message, "db_error");

    matchingStaffAuthUserId =
      (staffMatches ?? []).find((user) => user.email?.trim().toLowerCase() === normalizedEmail)
        ?.id ?? null;

    if (existing) {
      if (matchingStaffAuthUserId) {
        const { error: linkError } = await ctx.supabase
          .from("guardians")
          .update({
            auth_user_id: matchingStaffAuthUserId,
            updated_at: new Date().toISOString(),
          })
          .eq("id", existing.id)
          .eq("school_id", ctx.schoolId);
        if (linkError) throw new AdminError(linkError.message, "db_error");
      }
      return existing.id;
    }
  }

  let first = (input.first_name ?? "").trim();
  let last = (input.last_name ?? "").trim();
  if (email && (!first || !last)) {
    const local =
      email
        .split("@")[0]!
        .replace(/\+[^@]*$/, "")
        .replace(/[._]+/g, " ")
        .trim() || "Guardian";
    if (!first) first = local.slice(0, 100);
    if (!last) last = "Family";
  }
  if (!first || !last) {
    throw new AdminError("Guardian needs a valid email or both first and last name", "invalid");
  }
  return insertReturningId(ctx, "guardians", {
    school_id: ctx.schoolId,
    auth_user_id: matchingStaffAuthUserId,
    first_name: first,
    last_name: last,
    email: email ?? null,
    phone: input.phone?.trim() || null,
    alternative_phone: input.alternative_phone?.trim() || null,
    contact_address: input.contact_address?.trim() || null,
    preferred_contact_method: input.preferred_contact_method ?? "either",
  });
}

export async function linkGuardianToStudent(
  ctx: AdminContext,
  input: {
    student_id: string;
    guardian_id: string;
    relationship?: "mother" | "father" | "guardian" | "other";
    is_primary_contact?: boolean;
    receives_reports?: boolean;
  }
) {
  const { data: existing, error: readErr } = await ctx.supabase
    .from("student_guardians")
    .select("id")
    .eq("student_id", input.student_id)
    .eq("guardian_id", input.guardian_id)
    .maybeSingle();
  if (readErr) throw new AdminError(readErr.message, "db_error");
  if (existing) return existing.id;

  return insertReturningId(ctx, "student_guardians", {
    student_id: input.student_id,
    guardian_id: input.guardian_id,
    relationship: input.relationship ?? "guardian",
    is_primary_contact: input.is_primary_contact ?? false,
    receives_reports: input.receives_reports ?? true,
  });
}

export async function unlinkGuardianFromStudent(
  ctx: AdminContext,
  studentId: string,
  guardianId: string
): Promise<void> {
  const { error } = await ctx.supabase
    .from("student_guardians")
    .delete()
    .eq("student_id", studentId)
    .eq("guardian_id", guardianId);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function updateGuardianLink(
  ctx: AdminContext,
  input: {
    student_id: string;
    guardian_id: string;
    relationship?: "mother" | "father" | "guardian" | "other";
    is_primary_contact?: boolean;
    receives_reports?: boolean;
  }
): Promise<void> {
  const { data: existing, error: readErr } = await ctx.supabase
    .from("student_guardians")
    .select("id")
    .eq("student_id", input.student_id)
    .eq("guardian_id", input.guardian_id)
    .maybeSingle();
  if (readErr) throw new AdminError(readErr.message, "db_error");
  if (!existing) throw new AdminError("Guardian link not found", "not_found");

  // There can be only one primary contact for a child. Clear the old primary
  // before setting the selected guardian, so the result is deterministic.
  if (input.is_primary_contact) {
    const { error } = await ctx.supabase
      .from("student_guardians")
      .update({ is_primary_contact: false })
      .eq("student_id", input.student_id)
      .neq("guardian_id", input.guardian_id);
    if (error) throw new AdminError(error.message, "db_error");
  }

  const { error: updateErr } = await ctx.supabase
    .from("student_guardians")
    .update({
      relationship: input.relationship ?? "guardian",
      is_primary_contact: input.is_primary_contact ?? false,
      receives_reports: input.receives_reports ?? true,
    })
    .eq("id", existing.id);
  if (updateErr) throw new AdminError(updateErr.message, "db_error");
}

// === Classrooms + assignments ===
export async function createClassroom(
  ctx: AdminContext,
  input: {
    name: string;
    code?: string;
    curriculum_id?: string;
    program_types?: Array<"montessori" | "iep" | "speech" | "sen">;
  }
) {
  return insertReturningId(ctx, "classrooms", {
    school_id: ctx.schoolId,
    name: input.name,
    code: input.code ?? null,
    curriculum_id: input.curriculum_id ?? null,
    status: "active",
    // The DB has a default of ['montessori']; only send the column when the
    // caller explicitly chose programs so the default still applies on omit.
    ...(input.program_types && input.program_types.length > 0
      ? { program_types: input.program_types }
      : {}),
  });
}

export async function updateClassroomPrograms(
  ctx: AdminContext,
  input: {
    classroom_id: string;
    program_types: Array<"montessori" | "iep" | "speech" | "sen">;
  }
): Promise<void> {
  const { error } = await ctx.supabase
    .from("classrooms")
    .update({ program_types: input.program_types })
    .eq("id", input.classroom_id)
    .eq("school_id", ctx.schoolId);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function updateClassroomName(
  ctx: AdminContext,
  input: { classroom_id: string; name: string }
): Promise<void> {
  const { error } = await ctx.supabase
    .from("classrooms")
    .update({ name: input.name })
    .eq("id", input.classroom_id)
    .eq("school_id", ctx.schoolId);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function setClassroomUiHidden(
  ctx: AdminContext,
  classroomId: string,
  uiHidden: boolean
): Promise<void> {
  const { error } = await ctx.supabase
    .from("classrooms")
    .update({ ui_hidden: uiHidden })
    .eq("id", classroomId)
    .eq("school_id", ctx.schoolId);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function setTeacherUiHidden(
  ctx: AdminContext,
  teacherUserId: string,
  uiHidden: boolean
): Promise<void> {
  const { error } = await ctx.supabase
    .from("users")
    .update({ ui_hidden: uiHidden })
    .eq("id", teacherUserId)
    .eq("school_id", ctx.schoolId)
    .eq("role", "teacher");
  if (error) throw new AdminError(error.message, "db_error");
}

export async function assignTeacherToClassroom(
  ctx: AdminContext,
  input: {
    teacher_user_id: string;
    classroom_id: string;
    classroom_role?: "lead" | "support" | "assistant";
    start_date: string;
  }
) {
  const { data: room } = await ctx.supabase
    .from("classrooms")
    .select("id")
    .eq("id", input.classroom_id)
    .eq("school_id", ctx.schoolId)
    .maybeSingle();
  if (!room) throw new AdminError("Classroom not found", "not_found");

  const { data: teacherUser } = await ctx.supabase
    .from("users")
    .select("id")
    .eq("id", input.teacher_user_id)
    .eq("school_id", ctx.schoolId)
    .eq("role", "teacher")
    .eq("status", "active")
    .maybeSingle();
  if (!teacherUser) throw new AdminError("Teacher not found in this school", "not_found");

  const role = input.classroom_role ?? "support";
  if (role === "lead") {
    const { error: demoteErr } = await ctx.supabase
      .from("classroom_teacher_assignments")
      .update({ classroom_role: "support" })
      .eq("classroom_id", input.classroom_id)
      .eq("classroom_role", "lead")
      .is("end_date", null);
    if (demoteErr) throw new AdminError(demoteErr.message, "db_error");
  }

  return insertReturningId(ctx, "classroom_teacher_assignments", {
    teacher_user_id: input.teacher_user_id,
    classroom_id: input.classroom_id,
    classroom_role: role,
    start_date: input.start_date,
    end_date: null,
  });
}

export async function unassignTeacherFromClassroom(
  ctx: AdminContext,
  assignmentId: string,
  endDate: string
): Promise<void> {
  const { data: row, error: fetchErr } = await ctx.supabase
    .from("classroom_teacher_assignments")
    .select("id, classroom_id, end_date")
    .eq("id", assignmentId)
    .maybeSingle();
  if (fetchErr) throw new AdminError(fetchErr.message, "db_error");
  if (!row || row.end_date !== null) {
    throw new AdminError("Active assignment not found", "not_found");
  }

  const { data: room } = await ctx.supabase
    .from("classrooms")
    .select("id")
    .eq("id", row.classroom_id as string)
    .eq("school_id", ctx.schoolId)
    .maybeSingle();
  if (!room) throw new AdminError("Active assignment not found", "not_found");

  const { error } = await ctx.supabase
    .from("classroom_teacher_assignments")
    .update({ end_date: endDate })
    .eq("id", assignmentId)
    .is("end_date", null);
  if (error) throw new AdminError(error.message, "db_error");
}

/**
 * Moves a student into a classroom. A student may have historical enrollment
 * rows, but can be active in only one classroom at a time.
 */
export async function enrollStudentInClassroom(
  ctx: AdminContext,
  input: { student_id: string; classroom_id: string; start_date: string }
): Promise<string> {
  const { data: st } = await ctx.supabase
    .from("students")
    .select("id")
    .eq("id", input.student_id)
    .eq("school_id", ctx.schoolId)
    .maybeSingle();
  if (!st) throw new AdminError("Student not found", "not_found");

  const { data: room } = await ctx.supabase
    .from("classrooms")
    .select("id")
    .eq("id", input.classroom_id)
    .eq("school_id", ctx.schoolId)
    .maybeSingle();
  if (!room) throw new AdminError("Classroom not found", "not_found");

  const { data: dup } = await ctx.supabase
    .from("student_classroom_enrollments")
    .select("id")
    .eq("student_id", input.student_id)
    .eq("classroom_id", input.classroom_id)
    .is("end_date", null)
    .maybeSingle();
  if (dup) throw new AdminError("Already enrolled in this classroom", "conflict");

  return transferStudent(ctx, {
    student_id: input.student_id,
    new_classroom_id: input.classroom_id,
    start_date: input.start_date,
  });
}

/** Ends the active enrollment in one classroom, leaving the child in the school roster. */
export async function endStudentEnrollment(
  ctx: AdminContext,
  input: { student_id: string; classroom_id: string; end_date: string }
): Promise<string> {
  const { data: student } = await ctx.supabase
    .from("students")
    .select("id")
    .eq("id", input.student_id)
    .eq("school_id", ctx.schoolId)
    .maybeSingle();
  if (!student) throw new AdminError("Student not found", "not_found");

  const { data: classroom } = await ctx.supabase
    .from("classrooms")
    .select("id")
    .eq("id", input.classroom_id)
    .eq("school_id", ctx.schoolId)
    .maybeSingle();
  if (!classroom) throw new AdminError("Classroom not found", "not_found");

  const { data, error } = await ctx.supabase
    .from("student_classroom_enrollments")
    .update({ end_date: input.end_date })
    .eq("student_id", input.student_id)
    .eq("classroom_id", input.classroom_id)
    .is("end_date", null)
    .select("id");
  if (error) throw new AdminError(error.message, "db_error");

  const enrollment = (data as Array<{ id: string }> | null)?.[0];
  if (!enrollment) throw new AdminError("Active classroom enrollment not found", "not_found");

  return enrollment.id;
}

export async function transferStudent(
  ctx: AdminContext,
  input: { student_id: string; new_classroom_id: string; start_date: string }
) {
  // End the current active enrollment.
  const { error: endErr } = await ctx.supabase
    .from("student_classroom_enrollments")
    .update({ end_date: input.start_date })
    .eq("student_id", input.student_id)
    .is("end_date", null);
  if (endErr) throw new AdminError(endErr.message, "db_error");

  return insertReturningId(ctx, "student_classroom_enrollments", {
    student_id: input.student_id,
    classroom_id: input.new_classroom_id,
    start_date: input.start_date,
    end_date: null,
    is_primary: true,
  });
}

/** Sets `classrooms.curriculum_id` (or clears it). Only active Montessori
 *  curricula in the same school; classroom must include the Montessori program
 *  when assigning a non-null curriculum. */
export async function setClassroomMontessoriCurriculum(
  ctx: AdminContext,
  classroomId: string,
  curriculumId: string | null
): Promise<void> {
  const { data: room } = await ctx.supabase
    .from("classrooms")
    .select("id, program_types")
    .eq("id", classroomId)
    .eq("school_id", ctx.schoolId)
    .maybeSingle();
  if (!room) throw new AdminError("Classroom not found", "not_found");

  const rawPrograms = (room as { program_types?: string[] | null }).program_types;
  const programs =
    Array.isArray(rawPrograms) && rawPrograms.length > 0 ? rawPrograms : (["montessori"] as const);

  if (curriculumId !== null && !programs.includes("montessori")) {
    throw new AdminError(
      "Add the Montessori program to this classroom before assigning a curriculum",
      "invalid"
    );
  }

  if (curriculumId !== null) {
    const { data: cur } = await ctx.supabase
      .from("curricula")
      .select("id, framework, is_active")
      .eq("id", curriculumId)
      .eq("school_id", ctx.schoolId)
      .maybeSingle();
    if (!cur || !(cur as { is_active?: boolean }).is_active) {
      throw new AdminError("Curriculum not found", "not_found");
    }
    const fw = String((cur as { framework?: string }).framework ?? "")
      .trim()
      .toLowerCase();
    if (fw !== "montessori") {
      throw new AdminError(
        "Only Montessori curricula can be assigned to a classroom here",
        "invalid"
      );
    }
  }

  const { error } = await ctx.supabase
    .from("classrooms")
    .update({ curriculum_id: curriculumId, updated_at: new Date().toISOString() })
    .eq("id", classroomId)
    .eq("school_id", ctx.schoolId);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function assignCurriculumToClassroom(
  ctx: AdminContext,
  classroomId: string,
  curriculumId: string
): Promise<void> {
  await setClassroomMontessoriCurriculum(ctx, classroomId, curriculumId);
}

// === Classroom groups ("teams" within a classroom) ===

/** Confirms a classroom belongs to the actor's school; returns its id or throws. */
async function assertClassroomInSchool(ctx: AdminContext, classroomId: string): Promise<void> {
  const { data: room } = await ctx.supabase
    .from("classrooms")
    .select("id")
    .eq("id", classroomId)
    .eq("school_id", ctx.schoolId)
    .maybeSingle();
  if (!room) throw new AdminError("Classroom not found", "not_found");
}

/** Loads a group + its classroom, scoped to the actor's school. */
async function getGroupInSchool(
  ctx: AdminContext,
  groupId: string
): Promise<{ id: string; classroom_id: string }> {
  const { data: group } = await ctx.supabase
    .from("classroom_groups")
    .select("id, classroom_id, classrooms!inner(school_id)")
    .eq("id", groupId)
    .maybeSingle();
  const row = group as {
    id: string;
    classroom_id: string;
    classrooms: { school_id: string } | null;
  } | null;
  if (!row || row.classrooms?.school_id !== ctx.schoolId) {
    throw new AdminError("Group not found", "not_found");
  }
  return { id: row.id, classroom_id: row.classroom_id };
}

export async function createClassroomGroup(
  ctx: AdminContext,
  input: { classroom_id: string; name: string; color?: string }
): Promise<string> {
  await assertClassroomInSchool(ctx, input.classroom_id);

  // Append to the end of the existing list.
  const { data: last } = await ctx.supabase
    .from("classroom_groups")
    .select("sort_order")
    .eq("classroom_id", input.classroom_id)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextOrder = ((last as { sort_order?: number } | null)?.sort_order ?? -1) + 1;

  const { data, error } = await ctx.supabase
    .from("classroom_groups")
    .insert({
      classroom_id: input.classroom_id,
      name: input.name.trim(),
      color: input.color ?? "terracotta",
      sort_order: nextOrder,
    })
    .select("id")
    .single();
  if (error) {
    // 23505 = unique_violation on (classroom_id, lower(name)).
    if ((error as { code?: string }).code === "23505") {
      throw new AdminError("A group with this name already exists in this classroom", "conflict");
    }
    throw new AdminError(error.message, "db_error");
  }
  return (data as { id: string }).id;
}

export async function updateClassroomGroup(
  ctx: AdminContext,
  input: { group_id: string; name?: string; color?: string; sort_order?: number }
): Promise<void> {
  await getGroupInSchool(ctx, input.group_id);

  const fields: Record<string, unknown> = {};
  if (input.name !== undefined) fields.name = input.name.trim();
  if (input.color !== undefined) fields.color = input.color;
  if (input.sort_order !== undefined) fields.sort_order = input.sort_order;

  const { error } = await ctx.supabase
    .from("classroom_groups")
    .update(fields)
    .eq("id", input.group_id);
  if (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new AdminError("A group with this name already exists in this classroom", "conflict");
    }
    throw new AdminError(error.message, "db_error");
  }
}

export async function deleteClassroomGroup(ctx: AdminContext, groupId: string): Promise<void> {
  await getGroupInSchool(ctx, groupId);
  // Memberships cascade via the FK on classroom_group_members.group_id.
  const { error } = await ctx.supabase.from("classroom_groups").delete().eq("id", groupId);
  if (error) throw new AdminError(error.message, "db_error");
}

/** Assigns a child to a group (replacing any existing group in that classroom),
 *  or clears the assignment when `group_id` is null. The child must already be
 *  actively enrolled in the classroom. */
export async function setStudentGroup(
  ctx: AdminContext,
  input: { classroom_id: string; student_id: string; group_id: string | null }
): Promise<void> {
  await assertClassroomInSchool(ctx, input.classroom_id);

  const { data: enrollment } = await ctx.supabase
    .from("student_classroom_enrollments")
    .select("id")
    .eq("student_id", input.student_id)
    .eq("classroom_id", input.classroom_id)
    .is("end_date", null)
    .maybeSingle();
  if (!enrollment) throw new AdminError("Child is not enrolled in this classroom", "invalid");

  // Always clear the child's current group in this classroom first.
  const { error: delErr } = await ctx.supabase
    .from("classroom_group_members")
    .delete()
    .eq("classroom_id", input.classroom_id)
    .eq("student_id", input.student_id);
  if (delErr) throw new AdminError(delErr.message, "db_error");

  if (input.group_id === null) return;

  const group = await getGroupInSchool(ctx, input.group_id);
  if (group.classroom_id !== input.classroom_id) {
    throw new AdminError("Group does not belong to this classroom", "invalid");
  }

  const { error: insErr } = await ctx.supabase.from("classroom_group_members").insert({
    classroom_id: input.classroom_id,
    group_id: input.group_id,
    student_id: input.student_id,
  });
  if (insErr) throw new AdminError(insErr.message, "db_error");
}

// === Curriculum ===
function isUniqueViolation(error: { code?: string } | null | undefined): boolean {
  return error?.code === "23505";
}

async function getCurriculumInSchool(ctx: AdminContext, curriculumId: string) {
  const { data, error } = await ctx.supabase
    .from("curricula")
    .select("id, term_id")
    .eq("id", curriculumId)
    .eq("school_id", ctx.schoolId)
    .maybeSingle();
  if (error) throw new AdminError(error.message, "db_error");
  if (!data) throw new AdminError("Curriculum not found", "not_found");
  return data as { id: string; term_id: string | null };
}

async function getSchoolTermInSchool(ctx: AdminContext, termId: string) {
  const { data, error } = await ctx.supabase
    .from("school_terms")
    .select("id")
    .eq("id", termId)
    .eq("school_id", ctx.schoolId)
    .maybeSingle();
  if (error) throw new AdminError(error.message, "db_error");
  if (!data) throw new AdminError("Term not found", "not_found");
  return data as { id: string };
}

async function getSubjectInSchool(ctx: AdminContext, subjectId: string) {
  const { data, error } = await ctx.supabase
    .from("curriculum_subjects")
    .select("id, curriculum_id")
    .eq("id", subjectId)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw new AdminError(error.message, "db_error");
  if (!data) throw new AdminError("Subject not found", "not_found");
  await getCurriculumInSchool(ctx, data.curriculum_id as string);
  return data as { id: string; curriculum_id: string };
}

async function getTopicInSchool(ctx: AdminContext, topicId: string) {
  const { data, error } = await ctx.supabase
    .from("curriculum_topics")
    .select("id, curriculum_id, subject_id")
    .eq("id", topicId)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw new AdminError(error.message, "db_error");
  if (!data) throw new AdminError("Topic not found", "not_found");
  await getCurriculumInSchool(ctx, data.curriculum_id as string);
  return data as { id: string; curriculum_id: string; subject_id: string };
}

async function getSubtopicInSchool(ctx: AdminContext, subtopicId: string) {
  const { data, error } = await ctx.supabase
    .from("curriculum_subtopics")
    .select("id, topic_id")
    .eq("id", subtopicId)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw new AdminError(error.message, "db_error");
  if (!data) throw new AdminError("Lesson not found", "not_found");
  await getTopicInSchool(ctx, data.topic_id as string);
  return data as { id: string; topic_id: string };
}

function assertExactSiblingIds(
  requestedIds: string[],
  siblingIds: string[],
  itemLabel: string
): void {
  const requested = new Set(requestedIds);
  if (
    requestedIds.length !== siblingIds.length ||
    requested.size !== requestedIds.length ||
    siblingIds.some((id) => !requested.has(id))
  ) {
    throw new AdminError(
      `The ${itemLabel} list has changed. Refresh the curriculum and try again.`,
      "conflict"
    );
  }
}

export async function createCurriculum(
  ctx: AdminContext,
  input: { name: string; framework?: string; description?: string; term_id?: string | null }
) {
  if (input.term_id) await getSchoolTermInSchool(ctx, input.term_id);
  const { data, error } = await ctx.supabase
    .from("curricula")
    .insert({
      school_id: ctx.schoolId,
      name: input.name.trim(),
      framework: (input.framework ?? "montessori").trim().toLowerCase() || "montessori",
      description: input.description?.trim() || null,
      term_id: input.term_id ?? null,
      is_active: true,
      created_by_user_id: ctx.actorUserId,
    })
    .select("id")
    .single();
  if (error || !data) {
    throw new AdminError(
      isUniqueViolation(error)
        ? "A curriculum with this name already exists."
        : (error?.message ?? "Insert failed"),
      isUniqueViolation(error) ? "conflict" : "db_error"
    );
  }
  return (data as { id: string }).id;
}

export async function duplicateCurriculum(
  ctx: AdminContext,
  input: { curriculum_id: string; name: string }
): Promise<string> {
  const source = await getCurriculumInSchool(ctx, input.curriculum_id);
  const { data, error } = await ctx.supabase.rpc("duplicate_curriculum", {
    source_curriculum_id: input.curriculum_id,
    new_curriculum_name: input.name.trim(),
  });
  if (error || typeof data !== "string") {
    throw new AdminError(
      isUniqueViolation(error)
        ? "A curriculum with this name already exists."
        : (error?.message ?? "Could not duplicate curriculum"),
      isUniqueViolation(error) ? "conflict" : "db_error"
    );
  }
  if (source.term_id) {
    const { error: termError } = await ctx.supabase
      .from("curricula")
      .update({ term_id: source.term_id, updated_at: new Date().toISOString() })
      .eq("id", data)
      .eq("school_id", ctx.schoolId);
    if (termError) throw new AdminError(termError.message, "db_error");
  }
  return data;
}

export async function setCurriculumActive(
  ctx: AdminContext,
  curriculumId: string,
  isActive: boolean
): Promise<void> {
  const { data: row } = await ctx.supabase
    .from("curricula")
    .select("id")
    .eq("id", curriculumId)
    .eq("school_id", ctx.schoolId)
    .maybeSingle();
  if (!row) throw new AdminError("Curriculum not found", "not_found");

  const { error } = await ctx.supabase
    .from("curricula")
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq("id", curriculumId)
    .eq("school_id", ctx.schoolId);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function renameCurriculum(
  ctx: AdminContext,
  curriculumId: string,
  name: string
): Promise<void> {
  await getCurriculumInSchool(ctx, curriculumId);
  const { error } = await ctx.supabase
    .from("curricula")
    .update({ name: name.trim(), updated_at: new Date().toISOString() })
    .eq("id", curriculumId)
    .eq("school_id", ctx.schoolId);
  if (error) {
    throw new AdminError(
      isUniqueViolation(error) ? "A curriculum with this name already exists." : error.message,
      isUniqueViolation(error) ? "conflict" : "db_error"
    );
  }
}

export async function setCurriculumTerm(
  ctx: AdminContext,
  curriculumId: string,
  termId: string | null
): Promise<void> {
  await getCurriculumInSchool(ctx, curriculumId);
  if (termId) await getSchoolTermInSchool(ctx, termId);

  const { error } = await ctx.supabase
    .from("curricula")
    .update({ term_id: termId, updated_at: new Date().toISOString() })
    .eq("id", curriculumId)
    .eq("school_id", ctx.schoolId);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function createCurriculumSubject(
  ctx: AdminContext,
  input: { curriculum_id: string; name: string; sort_order: number }
) {
  await getCurriculumInSchool(ctx, input.curriculum_id);
  const { data: subjects, error } = await ctx.supabase
    .from("curriculum_subjects")
    .select("name")
    .eq("curriculum_id", input.curriculum_id)
    .eq("is_active", true);
  if (error) throw new AdminError(error.message, "db_error");
  const normalized = input.name.trim().replace(/\s+/g, " ").toLowerCase();
  if (
    subjects?.some(
      (subject) => (subject.name as string).trim().replace(/\s+/g, " ").toLowerCase() === normalized
    )
  ) {
    throw new AdminError("This subject already exists in the curriculum.", "conflict");
  }
  return insertReturningId(ctx, "curriculum_subjects", {
    curriculum_id: input.curriculum_id,
    name: input.name,
    sort_order: input.sort_order,
    is_active: true,
  });
}

export async function createCurriculumTopic(
  ctx: AdminContext,
  input: { curriculum_id: string; subject_id: string; name: string; sort_order: number }
) {
  const subject = await getSubjectInSchool(ctx, input.subject_id);
  if (subject.curriculum_id !== input.curriculum_id) {
    throw new AdminError("Subject does not belong to this curriculum.", "invalid");
  }
  const { data: topics, error } = await ctx.supabase
    .from("curriculum_topics")
    .select("name")
    .eq("subject_id", input.subject_id)
    .eq("is_active", true);
  if (error) throw new AdminError(error.message, "db_error");
  const normalized = input.name.trim().replace(/\s+/g, " ").toLowerCase();
  if (
    topics?.some(
      (topic) => (topic.name as string).trim().replace(/\s+/g, " ").toLowerCase() === normalized
    )
  ) {
    throw new AdminError("This topic already exists under the subject.", "conflict");
  }
  return insertReturningId(ctx, "curriculum_topics", {
    curriculum_id: input.curriculum_id,
    subject_id: input.subject_id,
    name: input.name,
    sort_order: input.sort_order,
    is_active: true,
  });
}

export async function setTopicMarkingSchema(
  ctx: AdminContext,
  input: { topic_id: string; marking_schema: MarkingSchema }
): Promise<void> {
  const { data: topic, error: topicError } = await ctx.supabase
    .from("curriculum_topics")
    .select("id, curriculum_id, marking_schema")
    .eq("id", input.topic_id)
    .maybeSingle();
  if (topicError) throw new AdminError(topicError.message, "db_error");
  if (!topic) throw new AdminError("Topic not found", "not_found");

  const { data: curriculum, error: curriculumError } = await ctx.supabase
    .from("curricula")
    .select("id")
    .eq("id", topic.curriculum_id as string)
    .eq("school_id", ctx.schoolId)
    .maybeSingle();
  if (curriculumError) throw new AdminError(curriculumError.message, "db_error");
  if (!curriculum) throw new AdminError("Topic not found", "not_found");

  if ((topic.marking_schema as string) === input.marking_schema) return;

  const { data: subtopics, error: subtopicsError } = await ctx.supabase
    .from("curriculum_subtopics")
    .select("id")
    .eq("topic_id", input.topic_id);
  if (subtopicsError) throw new AdminError(subtopicsError.message, "db_error");

  const subtopicIds = (subtopics ?? []).map((row) => row.id as string);
  if (subtopicIds.length > 0) {
    const [progressResult, historyResult] = await Promise.all([
      ctx.supabase
        .from("student_progress")
        .select("id")
        .in("curriculum_subtopic_id", subtopicIds)
        .limit(1)
        .maybeSingle(),
      ctx.supabase
        .from("student_progress_history")
        .select("id")
        .in("curriculum_subtopic_id", subtopicIds)
        .limit(1)
        .maybeSingle(),
    ]);
    if (progressResult.error) throw new AdminError(progressResult.error.message, "db_error");
    if (historyResult.error) throw new AdminError(historyResult.error.message, "db_error");
    if (progressResult.data || historyResult.data) {
      throw new AdminError(
        "This marking scale is locked because student progress has already been recorded for this topic.",
        "conflict"
      );
    }
  }

  const { error } = await ctx.supabase
    .from("curriculum_topics")
    .update({ marking_schema: input.marking_schema })
    .eq("id", input.topic_id);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function createCurriculumSubtopic(
  ctx: AdminContext,
  input: { topic_id: string; name: string; sort_order: number; aliases?: string[] }
) {
  return insertReturningId(ctx, "curriculum_subtopics", {
    topic_id: input.topic_id,
    name: input.name,
    sort_order: input.sort_order,
    is_active: true,
    aliases: input.aliases ?? [],
  });
}

export async function renameCurriculumSubject(
  ctx: AdminContext,
  subjectId: string,
  name: string
): Promise<void> {
  const subject = await getSubjectInSchool(ctx, subjectId);
  const { data: siblings, error: readError } = await ctx.supabase
    .from("curriculum_subjects")
    .select("id, name")
    .eq("curriculum_id", subject.curriculum_id)
    .eq("is_active", true);
  if (readError) throw new AdminError(readError.message, "db_error");
  const normalized = name.trim().replace(/\s+/g, " ").toLowerCase();
  if (
    siblings?.some(
      (sibling) =>
        sibling.id !== subjectId &&
        (sibling.name as string).trim().replace(/\s+/g, " ").toLowerCase() === normalized
    )
  ) {
    throw new AdminError("This subject already exists in the curriculum.", "conflict");
  }
  const { error } = await ctx.supabase
    .from("curriculum_subjects")
    .update({ name: name.trim(), updated_at: new Date().toISOString() })
    .eq("id", subjectId);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function reorderCurriculumSubjects(
  ctx: AdminContext,
  curriculumId: string,
  subjectIds: string[]
): Promise<void> {
  await getCurriculumInSchool(ctx, curriculumId);
  const { data: subjects, error: readError } = await ctx.supabase
    .from("curriculum_subjects")
    .select("id")
    .eq("curriculum_id", curriculumId)
    .eq("is_active", true);
  if (readError) throw new AdminError(readError.message, "db_error");
  assertExactSiblingIds(
    subjectIds,
    (subjects ?? []).map((row) => row.id as string),
    "subject"
  );

  const results = await Promise.all(
    subjectIds.map((id, sortOrder) =>
      ctx.supabase
        .from("curriculum_subjects")
        .update({ sort_order: sortOrder, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("curriculum_id", curriculumId)
    )
  );
  const failure = results.find((result) => result.error);
  if (failure?.error) throw new AdminError(failure.error.message, "db_error");
}

export async function renameCurriculumTopic(
  ctx: AdminContext,
  topicId: string,
  name: string
): Promise<void> {
  const topic = await getTopicInSchool(ctx, topicId);
  const { data: siblings, error: readError } = await ctx.supabase
    .from("curriculum_topics")
    .select("id, name")
    .eq("subject_id", topic.subject_id)
    .eq("is_active", true);
  if (readError) throw new AdminError(readError.message, "db_error");
  const normalized = name.trim().replace(/\s+/g, " ").toLowerCase();
  if (
    siblings?.some(
      (sibling) =>
        sibling.id !== topicId &&
        (sibling.name as string).trim().replace(/\s+/g, " ").toLowerCase() === normalized
    )
  ) {
    throw new AdminError("This topic already exists under the subject.", "conflict");
  }
  const { error } = await ctx.supabase
    .from("curriculum_topics")
    .update({ name: name.trim() })
    .eq("id", topicId);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function reorderCurriculumTopics(
  ctx: AdminContext,
  subjectId: string,
  topicIds: string[]
): Promise<void> {
  await getSubjectInSchool(ctx, subjectId);
  const { data: topics, error: readError } = await ctx.supabase
    .from("curriculum_topics")
    .select("id")
    .eq("subject_id", subjectId)
    .eq("is_active", true);
  if (readError) throw new AdminError(readError.message, "db_error");
  assertExactSiblingIds(
    topicIds,
    (topics ?? []).map((row) => row.id as string),
    "topic"
  );

  const results = await Promise.all(
    topicIds.map((id, sortOrder) =>
      ctx.supabase
        .from("curriculum_topics")
        .update({ sort_order: sortOrder })
        .eq("id", id)
        .eq("subject_id", subjectId)
    )
  );
  const failure = results.find((result) => result.error);
  if (failure?.error) throw new AdminError(failure.error.message, "db_error");
}

export async function renameCurriculumSubtopic(
  ctx: AdminContext,
  subtopicId: string,
  name: string
): Promise<void> {
  await getSubtopicInSchool(ctx, subtopicId);
  const { error } = await ctx.supabase
    .from("curriculum_subtopics")
    .update({ name: name.trim() })
    .eq("id", subtopicId);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function reorderCurriculumSubtopics(
  ctx: AdminContext,
  topicId: string,
  subtopicIds: string[]
): Promise<void> {
  await getTopicInSchool(ctx, topicId);
  const { data: subtopics, error: readError } = await ctx.supabase
    .from("curriculum_subtopics")
    .select("id")
    .eq("topic_id", topicId)
    .eq("is_active", true);
  if (readError) throw new AdminError(readError.message, "db_error");
  assertExactSiblingIds(
    subtopicIds,
    (subtopics ?? []).map((row) => row.id as string),
    "lesson"
  );

  const results = await Promise.all(
    subtopicIds.map((id, sortOrder) =>
      ctx.supabase
        .from("curriculum_subtopics")
        .update({ sort_order: sortOrder })
        .eq("id", id)
        .eq("topic_id", topicId)
    )
  );
  const failure = results.find((result) => result.error);
  if (failure?.error) throw new AdminError(failure.error.message, "db_error");
}

export async function renameSubtopic(
  ctx: AdminContext,
  subtopicId: string,
  newName: string
): Promise<void> {
  const { error } = await ctx.supabase
    .from("curriculum_subtopics")
    .update({ name: newName })
    .eq("id", subtopicId);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function archiveSubtopic(ctx: AdminContext, subtopicId: string): Promise<void> {
  const { error } = await ctx.supabase
    .from("curriculum_subtopics")
    .update({ is_active: false })
    .eq("id", subtopicId);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function renameTopic(
  ctx: AdminContext,
  topicId: string,
  newName: string
): Promise<void> {
  const { error } = await ctx.supabase
    .from("curriculum_topics")
    .update({ name: newName })
    .eq("id", topicId);
  if (error) throw new AdminError(error.message, "db_error");
}

// === School terms ===
export async function createSchoolTerm(
  ctx: AdminContext,
  input: {
    name: string;
    start_date: string;
    end_date: string;
    sort_order?: number;
    session?: string | null;
    school_days?: number | null;
  }
) {
  return insertReturningId(ctx, "school_terms", {
    school_id: ctx.schoolId,
    name: input.name.trim(),
    start_date: input.start_date,
    end_date: input.end_date,
    sort_order: input.sort_order ?? 0,
    // Only send the newer columns when set, so term edits keep working before
    // the session/school-days migration is applied.
    ...(input.session?.trim() ? { session: input.session.trim() } : {}),
    ...(input.school_days ? { school_days: input.school_days } : {}),
  });
}

export async function updateSchoolTerm(
  ctx: AdminContext,
  termId: string,
  fields: {
    name?: string;
    start_date?: string;
    end_date?: string;
    sort_order?: number;
    session?: string | null;
    school_days?: number | null;
  }
): Promise<void> {
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (fields.name !== undefined) patch.name = fields.name.trim();
  if (fields.start_date !== undefined) patch.start_date = fields.start_date;
  if (fields.end_date !== undefined) patch.end_date = fields.end_date;
  if (fields.sort_order !== undefined) patch.sort_order = fields.sort_order;
  if (fields.session !== undefined) patch.session = fields.session?.trim() || null;
  if (fields.school_days !== undefined) patch.school_days = fields.school_days ?? null;
  const { error } = await ctx.supabase
    .from("school_terms")
    .update(patch)
    .eq("id", termId)
    .eq("school_id", ctx.schoolId);
  if (error) throw new AdminError(error.message, "db_error");
}

export async function deleteSchoolTerm(ctx: AdminContext, termId: string): Promise<void> {
  const { error } = await ctx.supabase
    .from("school_terms")
    .delete()
    .eq("id", termId)
    .eq("school_id", ctx.schoolId);
  if (error) throw new AdminError(error.message, "db_error");
}

/** Archive rather than erase lessons referenced by student progress and sent reports. */
export async function removeCurriculumSubject(ctx: AdminContext, id: string): Promise<void> {
  await getSubjectInSchool(ctx, id);
  await archiveCurriculumRow(ctx, "curriculum_subjects", id);
}
export async function removeCurriculumTopic(ctx: AdminContext, id: string): Promise<void> {
  await getTopicInSchool(ctx, id);
  await archiveCurriculumRow(ctx, "curriculum_topics", id);
}
export async function removeCurriculumSubtopic(ctx: AdminContext, id: string): Promise<void> {
  await getSubtopicInSchool(ctx, id);
  await archiveCurriculumRow(ctx, "curriculum_subtopics", id);
}
async function archiveCurriculumRow(ctx: AdminContext, table: string, id: string) {
  const { data, error } = await ctx.supabase
    .from(table)
    .update({ is_active: false })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw new AdminError(error.message, "db_error");
  if (!data) throw new AdminError("Could not remove this item. Refresh and try again.", "conflict");
}
