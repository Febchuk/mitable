import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api/admin-auth";
import { loadTermReviewClass, termReviewScopeSchema } from "@/lib/reports/term-review";
import { createAdminClient } from "@/utils/supabase/admin";

/** Every child in a class with their end-of-term report for the term, for the review desk. */
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const parsed = termReviewScopeSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success)
    return NextResponse.json({ error: "Choose a class and term" }, { status: 400 });
  try {
    const data = await loadTermReviewClass(
      createAdminClient(),
      auth.user,
      parsed.data.classroomId,
      parsed.data.termId
    );
    if (!data) return NextResponse.json({ error: "Class or term not found" }, { status: 403 });
    return NextResponse.json(data);
  } catch (error) {
    console.error("term review load failed", error);
    return NextResponse.json({ error: "Could not load this class" }, { status: 500 });
  }
}
