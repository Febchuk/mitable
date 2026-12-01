import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireGuardian } from "@/lib/api/guardian-auth";
import { loadPublishedReport } from "@/lib/parents/published-reports";
import { listToddlerReportMedia } from "@/lib/media/report-media";
import { generateReportPdf } from "@/lib/pdf/generate-report-pdf";
import { publishedReportToPdfData } from "@/lib/pdf/published-report-to-pdf-data";
import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";

export const runtime = "nodejs";

export async function GET(req: Request, ctx: { params: Promise<{ reportId: string }> }) {
  const auth = await requireGuardian();
  if (!auth.ok) return auth.response;

  const { reportId } = await ctx.params;
  if (!reportId?.trim()) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  const url = new URL(req.url);
  const requestedChild = url.searchParams.get("child");
  const disposition = url.searchParams.get("disposition") === "inline" ? "inline" : "attachment";

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const [{ data: guardianRow }, { data: links }] = await Promise.all([
    supabase
      .from("guardians")
      .select("id, schools(name)")
      .eq("id", auth.guardian.guardianId)
      .maybeSingle(),
    supabase
      .from("student_guardians")
      .select("student_id, students(id, first_name, last_name, preferred_name)")
      .eq("guardian_id", auth.guardian.guardianId),
  ]);

  const linkedStudents = new Map<string, string>();
  for (const row of (links ?? []) as Array<{
    student_id?: string;
    students?:
      | { id: string; first_name: string; last_name: string; preferred_name: string | null }
      | Array<{ id: string; first_name: string; last_name: string; preferred_name: string | null }>
      | null;
  }>) {
    const student = Array.isArray(row.students) ? row.students[0] : row.students;
    const id = student?.id ?? row.student_id;
    if (!id) continue;
    const name = student
      ? (student.preferred_name || `${student.first_name ?? ""} ${student.last_name ?? ""}`).trim()
      : "";
    linkedStudents.set(id, name);
  }

  let report;
  try {
    report = await loadPublishedReport(supabase, reportId);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not load the shared report." },
      { status: 500 }
    );
  }

  if (!report) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  if (
    !linkedStudents.has(report.student_id) ||
    (requestedChild && requestedChild !== report.student_id)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const adminDb = createAdminClient();
  const [media, classroomLookup] = await Promise.all([
    listToddlerReportMedia(adminDb, report.toddler_daily_log_id),
    !report.classroom_name && report.classroom_id
      ? adminDb.from("classrooms").select("name").eq("id", report.classroom_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const schoolsField = (
    guardianRow as { schools?: { name: string } | Array<{ name: string }> | null } | null
  )?.schools;
  const guardianSchoolName =
    (Array.isArray(schoolsField) ? schoolsField[0]?.name : schoolsField?.name) ?? null;

  const studentName =
    linkedStudents.get(report.student_id) || report.student_name?.trim() || "Student";

  const classroomName =
    report.classroom_name ??
    (classroomLookup.data as { name?: string | null } | null)?.name ??
    null;

  const pdfData = publishedReportToPdfData({
    report,
    studentName,
    schoolName: report.school_name ?? guardianSchoolName,
    classroomName,
    media,
  });

  const { buffer, filename } = await generateReportPdf(pdfData);

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${disposition}; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
