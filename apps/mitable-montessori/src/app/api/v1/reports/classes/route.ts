import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api/auth";
import { listTeacherClassesWithChildren } from "@/lib/queries/roster";

/** The teacher's classes and their children, for starting whole-class reports. */
export async function GET() {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const classes = await listTeacherClassesWithChildren();
  return NextResponse.json({ classes });
}
