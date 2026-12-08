import { getElementaryGradesPageData } from "@/lib/queries/elementary-grades";
import AdminGradesClient from "./admin-grades-client";

export default async function AdminGradesPage() {
  const data = await getElementaryGradesPageData();
  return <AdminGradesClient initialData={data} />;
}
