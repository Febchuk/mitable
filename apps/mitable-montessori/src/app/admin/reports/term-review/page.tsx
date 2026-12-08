import { redirect } from "next/navigation";
import { getCurrentUserContext } from "@/lib/app/active-classroom";
import { listSchoolTerms } from "@/lib/queries/school-terms";
import { createAdminClient } from "@/utils/supabase/admin";
import { TermReviewDesk } from "./term-review-desk";

export default async function TermReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ classroomId?: string; termId?: string }>;
}) {
  const ctx = await getCurrentUserContext();
  if (!ctx || ctx.role !== "admin") redirect("/admin/reports");
  const db = createAdminClient();
  const [terms, classrooms, sp] = await Promise.all([
    listSchoolTerms(db, ctx.schoolId),
    db
      .from("classrooms")
      .select("id, name")
      .eq("school_id", ctx.schoolId)
      .eq("status", "active")
      .order("name"),
    searchParams,
  ]);
  return (
    <TermReviewDesk
      classrooms={(classrooms.data ?? []).map((room) => ({
        id: room.id as string,
        name: (room.name as string) ?? "Classroom",
      }))}
      terms={terms}
      schoolName={ctx.schoolName}
      initialClassroomId={sp.classroomId ?? ""}
      initialTermId={sp.termId ?? ""}
      previewOnly={process.env.NODE_ENV === "development"}
    />
  );
}
