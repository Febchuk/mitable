import { NextResponse } from "next/server";
import { requireTeacherForClassroom, requireUser } from "@/lib/api/auth";
import {
  renderStaffReportPdf,
  STAFF_PDF_REPORT_SELECT,
  type StaffPdfReportRow,
} from "@/lib/pdf/staff-report-pdf";
import { createAdminClient } from "@/utils/supabase/admin";

export const runtime = "nodejs";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;

  const { id } = await ctx.params;
  if (!id?.trim()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const url = new URL(req.url);
  const disposition = url.searchParams.get("disposition") === "inline" ? "inline" : "attachment";

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("reports")
    .select(STAFF_PDF_REPORT_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const row = data as unknown as StaffPdfReportRow;
  if (row.students?.school_id !== auth.user.schoolId) {
    return NextResponse.json({ error: "Not in your school" }, { status: 403 });
  }

  if (auth.user.role !== "admin") {
    const isAuthor = row.created_by_user_id === auth.user.userId;
    let isAuthorized = isAuthor;
    if (!isAuthorized) {
      const [teachesClassroom, reviewerRes] = await Promise.all([
        requireTeacherForClassroom(row.classroom_id),
        supabase
          .from("report_reviewers")
          .select("id")
          .eq("report_id", id)
          .eq("reviewer_user_id", auth.user.userId)
          .maybeSingle(),
      ]);
      isAuthorized = Boolean(teachesClassroom || reviewerRes.data);
    }
    if (!isAuthorized) {
      return NextResponse.json({ error: "Not authorized to access this report" }, { status: 403 });
    }
  }

  const { buffer, filename } = await renderStaffReportPdf(supabase, row, auth.user.schoolId);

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
