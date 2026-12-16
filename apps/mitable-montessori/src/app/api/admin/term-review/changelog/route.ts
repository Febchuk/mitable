import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api/admin-auth";
import { createAdminClient } from "@/utils/supabase/admin";

const QuerySchema = z.object({
  reportId: z.string().uuid(),
  studentId: z.string().uuid(),
  termId: z.string().uuid(),
});

type Entry = { at: string; actor: string; summary: string };

type AuditRow = {
  actor_id: string | null;
  action: string;
  metadata: Record<string, unknown> | null;
  occurred_at: string;
};

const MAX_ENTRIES = 200;
const SITTING_MS = 20 * 60 * 1000;

/**
 * Saved changes for one report, assembled from the audit trail the app already
 * keeps: report saves, grade and overall-comment corrections, and publications.
 * Nothing is reconstructed — a child with no recorded change has an empty log.
 */
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const parsed = QuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Choose a report" }, { status: 400 });
  const { reportId, studentId, termId } = parsed.data;
  const db = createAdminClient();

  const report = await db
    .from("reports")
    .select("id, student_id, classroom_id, term_id, students!inner(school_id)")
    .eq("id", reportId)
    .maybeSingle();
  const schoolId = (report.data as unknown as { students?: { school_id?: string } } | null)
    ?.students?.school_id;
  if (
    !report.data ||
    schoolId !== auth.user.schoolId ||
    report.data.student_id !== studentId ||
    report.data.term_id !== termId
  )
    return NextResponse.json({ error: "Not in your school" }, { status: 403 });

  const [saves, grades, comments, publications] = await Promise.all([
    db
      .from("audit_log")
      .select("actor_id, action, metadata, occurred_at")
      .eq("action", "report.update")
      .eq("target_id", reportId)
      .order("occurred_at", { ascending: false })
      .limit(MAX_ENTRIES),
    db
      .from("audit_log")
      .select("actor_id, action, metadata, occurred_at")
      .eq("action", "elementary_grade.admin_update")
      .contains("metadata", {
        student_id: studentId,
        classroom_id: report.data.classroom_id,
        term_id: termId,
      })
      .order("occurred_at", { ascending: false })
      .limit(MAX_ENTRIES),
    db
      .from("audit_log")
      .select("actor_id, action, metadata, occurred_at")
      .eq("action", "elementary_term_comment.admin_update")
      .contains("metadata", {
        student_id: studentId,
        classroom_id: report.data.classroom_id,
        term_id: termId,
      })
      .order("occurred_at", { ascending: false })
      .limit(MAX_ENTRIES),
    db
      .from("report_publications")
      .select("published_at, published_by_user_id")
      .eq("report_id", reportId)
      .order("published_at", { ascending: false })
      .limit(10),
  ]);

  if ([saves, grades, comments, publications].some((query) => query.error)) {
    return NextResponse.json(
      { error: "Could not load the changelog. Try again." },
      { status: 500 }
    );
  }

  const rows: Entry[] = [];
  const actorIds = new Set<string>();
  const add = (row: AuditRow, summary: string | null) => {
    if (!summary) return;
    if (row.actor_id) actorIds.add(row.actor_id);
    rows.push({ at: row.occurred_at, actor: row.actor_id ?? "", summary });
  };

  for (const row of (saves.data ?? []) as AuditRow[]) {
    // Saves from before summaries were recorded still happened; name them plainly.
    const fields = (row.metadata?.fields as string[] | undefined) ?? [];
    add(
      row,
      typeof row.metadata?.change_summary === "string"
        ? row.metadata.change_summary
        : row.metadata?.change_summary === undefined &&
            (fields.includes("sections") || fields.includes("title"))
          ? "Saved edits"
          : null
    );
  }
  for (const row of (grades.data ?? []) as AuditRow[]) {
    add(row, "Updated a subject grade");
  }
  for (const row of (comments.data ?? []) as AuditRow[]) {
    add(row, "Updated the overall comment");
  }
  for (const row of (publications.data ?? []) as Array<{
    published_at: string;
    published_by_user_id: string | null;
  }>) {
    if (row.published_by_user_id) actorIds.add(row.published_by_user_id);
    rows.push({
      at: row.published_at,
      actor: row.published_by_user_id ?? "",
      summary: "Published to parents",
    });
  }

  const names = new Map<string, string>();
  if (actorIds.size) {
    const { data } = await db
      .from("users")
      .select("id, first_name, last_name")
      .in("id", [...actorIds]);
    for (const user of data ?? []) {
      const name =
        `${(user.first_name as string) ?? ""} ${(user.last_name as string) ?? ""}`.trim();
      if (name) names.set(user.id as string, name);
    }
  }

  // Autosave writes every pause in typing; one sitting reads as one change.
  const entries: Entry[] = [];
  for (const entry of rows
    .map((row) => ({ ...row, actor: names.get(row.actor) ?? "" }))
    .sort((a, b) => b.at.localeCompare(a.at))) {
    const newer = entries[entries.length - 1];
    if (
      newer &&
      newer.actor === entry.actor &&
      newer.summary === entry.summary &&
      Date.parse(newer.at) - Date.parse(entry.at) < SITTING_MS
    )
      continue;
    entries.push(entry);
  }

  return NextResponse.json({ entries: entries.slice(0, 40) });
}
