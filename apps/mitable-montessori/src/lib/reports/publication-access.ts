import type { SupabaseClient } from "@supabase/supabase-js";

export async function canPublishEndOfTerm(
  db: SupabaseClient,
  actorId: string,
  classroomId: string,
  studentId: string
): Promise<boolean> {
  const [actor, classroom, student] = await Promise.all([
    db.from("users").select("role, status, school_id").eq("id", actorId).maybeSingle(),
    db.from("classrooms").select("school_id").eq("id", classroomId).maybeSingle(),
    db.from("students").select("school_id").eq("id", studentId).maybeSingle(),
  ]);
  return (
    !actor.error &&
    !classroom.error &&
    !student.error &&
    actor.data?.role === "admin" &&
    actor.data?.status === "active" &&
    !!actor.data.school_id &&
    actor.data.school_id === classroom.data?.school_id &&
    actor.data.school_id === student.data?.school_id
  );
}
