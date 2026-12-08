import { redirect } from "next/navigation";
import Link from "next/link";
import { Suspense } from "react";
import { listReportsV2 } from "@/lib/queries/reports";
import { ReportsListView } from "@/app/app/reports/reports-list-view";
import { cardStyle } from "@/components/montessori/page-header";
import { getCurrentUserContext } from "@/lib/app/active-classroom";

// Future split-view workspace UI archived at ./PHASE_8_FUTURE_WORKSPACE.md
// (originally Phase 8 commit 49505b8f, dropped during the Supabase migration).

export default async function AdminReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ open?: string | string[] }>;
}) {
  const sp = await searchParams;
  const rawOpen = sp?.open;
  const openParam =
    typeof rawOpen === "string" ? rawOpen : Array.isArray(rawOpen) ? rawOpen[0] : undefined;

  const reports = await listReportsV2();
  const user = await getCurrentUserContext();
  const classrooms = [
    ...new Map(
      reports.map((report) => [
        report.classroomId,
        { id: report.classroomId, name: report.classroomName ?? "Classroom" },
      ])
    ).values(),
  ].sort((a, b) => a.name.localeCompare(b.name));

  if (openParam && reports.some((r) => r.id === openParam)) {
    redirect(`/admin/reports/${openParam}`);
  }

  return (
    <Suspense fallback={null}>
      {user?.role === "admin" && (
        <section
          style={{
            ...cardStyle,
            margin: 24,
            padding: 20,
            display: "flex",
            flexWrap: "wrap",
            gap: 16,
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ maxWidth: 620 }}>
            <h2 style={{ fontSize: 18, margin: 0 }}>End-of-term reports</h2>
            <p style={{ margin: "6px 0 0", fontSize: 14 }}>
              Review a whole class at once: open each child&apos;s report one after another, edit
              grades, comments and specials, download the class as PDFs, and publish it to parents.
            </p>
          </div>
          <Link
            href="/admin/reports/term-review"
            style={{
              padding: "10px 16px",
              borderRadius: 8,
              background: "var(--color-terracotta)",
              color: "white",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            Open end-of-term review
          </Link>
        </section>
      )}
      <ReportsListView reports={reports} classrooms={classrooms} variant="admin" />
    </Suspense>
  );
}
