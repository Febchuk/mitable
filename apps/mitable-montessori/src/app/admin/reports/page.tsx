import { redirect } from "next/navigation";
import { Suspense } from "react";
import { listReportsV2 } from "@/lib/queries/reports";
import { ReportsListView } from "@/app/app/reports/reports-list-view";
import { PublishTeam } from "./publish-team";
import { getCurrentUserContext } from "@/lib/app/active-classroom";
import { listSchoolTerms } from "@/lib/queries/school-terms";
import { createAdminClient } from "@/utils/supabase/admin";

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
  const terms =
    user?.role === "admin" ? await listSchoolTerms(createAdminClient(), user.schoolId) : [];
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
        <PublishTeam
          classrooms={classrooms}
          terms={terms}
          previewOnly={process.env.NODE_ENV === "development"}
        />
      )}
      <ReportsListView reports={reports} classrooms={classrooms} variant="admin" />
    </Suspense>
  );
}
