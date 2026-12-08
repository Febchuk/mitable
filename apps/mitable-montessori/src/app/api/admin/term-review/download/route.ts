import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api/admin-auth";
import { auditLog } from "@/lib/audit/log";
import {
  renderStaffReportPdf,
  STAFF_PDF_REPORT_SELECT,
  type StaffPdfReportRow,
} from "@/lib/pdf/staff-report-pdf";
import {
  listClassTermReports,
  loadTermReviewScope,
  pickLatestReportPerStudent,
  termReviewScopeSchema,
} from "@/lib/reports/term-review";
import { buildZip, uniqueZipNames } from "@/lib/zip/store-zip";
import { createAdminClient } from "@/utils/supabase/admin";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_REPORTS = 120;

/**
 * Bulk download: one PDF per child for a class (team) and term, in a single zip.
 * `?published=1` limits it to reports already published to parents.
 */
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const params = new URL(req.url).searchParams;
  const parsed = termReviewScopeSchema.safeParse({
    classroomId: params.get("classroomId"),
    termId: params.get("termId"),
  });
  if (!parsed.success)
    return NextResponse.json({ error: "Choose a class and term" }, { status: 400 });
  const publishedOnly = params.get("published") === "1";
  const { classroomId, termId } = parsed.data;
  const db = createAdminClient();
  const scope = await loadTermReviewScope(db, auth.user, classroomId, termId);
  if (!scope) return NextResponse.json({ error: "Class or term not found" }, { status: 403 });

  const rows = await listClassTermReports(db, auth.user.schoolId, classroomId, termId);
  const ids = [...pickLatestReportPerStudent(rows).values()]
    .map((picked) => picked.latest)
    .filter((row) => !publishedOnly || row.status === "sent")
    .map((row) => row.id);
  if (!ids.length)
    return NextResponse.json(
      {
        error: publishedOnly
          ? "No published end-of-term reports for this class and term yet."
          : "No end-of-term reports for this class and term yet.",
      },
      { status: 404 }
    );
  if (ids.length > MAX_REPORTS)
    return NextResponse.json(
      {
        error: `This class has more than ${MAX_REPORTS} reports. Download them in smaller groups.`,
      },
      { status: 413 }
    );

  const { data, error } = await db.from("reports").select(STAFF_PDF_REPORT_SELECT).in("id", ids);
  if (error) return NextResponse.json({ error: "Could not load reports" }, { status: 500 });
  const loaded = ((data ?? []) as unknown as StaffPdfReportRow[]).filter(
    (row) => row.students?.school_id === auth.user.schoolId
  );
  const files: Array<{ name: string; data: Uint8Array }> = [];
  for (const row of loaded) {
    // One at a time: PDF rendering is memory hungry.
    const pdf = await renderStaffReportPdf(db, row, auth.user.schoolId);
    files.push({ name: `${pdf.studentName}.pdf`, data: new Uint8Array(pdf.buffer) });
  }
  files.sort((a, b) => a.name.localeCompare(b.name));
  const names = uniqueZipNames(files.map((file) => file.name));
  const zip = buildZip(files.map((file, index) => ({ name: names[index], data: file.data })));

  await auditLog({
    actor_id: auth.user.userId,
    actor_role: auth.user.role,
    action: "term_review.bulk_download",
    target_table: "reports",
    metadata: { classroom_id: classroomId, term_id: termId, count: files.length, publishedOnly },
  });

  const label = `${scope.classroom.name} ${scope.term.session ?? ""} ${scope.term.name} reports`
    .replace(/[^A-Za-z0-9 ._-]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  return new NextResponse(new Uint8Array(zip), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${label || "reports"}.zip"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
