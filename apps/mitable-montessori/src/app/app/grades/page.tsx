import { notFound, redirect } from "next/navigation";
import { getCurrentUserContext } from "@/lib/app/active-classroom";
import { getElementaryGradesPageData } from "@/lib/queries/elementary-grades";
import GradesClient from "./grades-client";

export default async function GradesPage() {
  const ctx = await getCurrentUserContext();
  // Admins review grades read-only in the admin area; score entry stays with teachers.
  if (ctx?.role === "admin") redirect("/admin/grades");
  const data = await getElementaryGradesPageData();
  if (!data) notFound();
  return <GradesClient initialData={data} />;
}
