import type { SupabaseClient } from "@supabase/supabase-js";

export type SchoolTerm = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  sortOrder: number;
  /** Academic session, e.g. "2026/2027". Null until an admin sets it. */
  session?: string | null;
  /** Official school days in the term. Null until an admin sets it. */
  schoolDays?: number | null;
};

export type SchoolTermPeriod = {
  termId: string;
  termName: string;
  periodStart: string;
  periodEnd: string;
};

/** Match report defaults: current term, then latest started, then first future term. */
export function defaultSchoolTermId(terms: SchoolTerm[], asOf: Date = new Date()): string | null {
  const day = asOf.toISOString().slice(0, 10);
  const ordered = [...terms].sort((a, b) => b.startDate.localeCompare(a.startDate));
  return (
    ordered.find((term) => term.startDate <= day && day <= term.endDate)?.id ??
    ordered.find((term) => term.startDate <= day)?.id ??
    ordered.at(-1)?.id ??
    null
  );
}

export async function getSchoolTerm(
  supabase: SupabaseClient,
  schoolId: string,
  termId: string
): Promise<SchoolTerm | null> {
  const { data, error } = await supabase
    .from("school_terms")
    .select("*")
    .eq("school_id", schoolId)
    .eq("id", termId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToTerm(data as Record<string, unknown>) : null;
}

export function rowToTerm(row: Record<string, unknown>): SchoolTerm {
  return {
    id: row.id as string,
    name: row.name as string,
    startDate: row.start_date as string,
    endDate: row.end_date as string,
    sortOrder: (row.sort_order as number) ?? 0,
    session: typeof row.session === "string" && row.session.trim() ? row.session.trim() : null,
    schoolDays:
      typeof row.school_days === "number" &&
      Number.isInteger(row.school_days) &&
      row.school_days > 0
        ? row.school_days
        : null,
  };
}

export async function listSchoolTerms(
  supabase: SupabaseClient,
  schoolId: string
): Promise<SchoolTerm[]> {
  const { data, error } = await supabase
    .from("school_terms")
    .select("*")
    .eq("school_id", schoolId)
    .order("start_date", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => rowToTerm(r as Record<string, unknown>));
}

/**
 * Resolve the reporting window for an end-of-term report.
 * Prefers the term that contains `asOf`; otherwise the most recent term that
 * has already started. Returns null when the school has no terms configured.
 */
export async function resolveEndOfTermPeriod(
  supabase: SupabaseClient,
  schoolId: string,
  asOf: Date = new Date()
): Promise<SchoolTermPeriod | null> {
  const day = asOf.toISOString().slice(0, 10);

  const { data: active } = await supabase
    .from("school_terms")
    .select("id, name, start_date, end_date")
    .eq("school_id", schoolId)
    .lte("start_date", day)
    .gte("end_date", day)
    .order("start_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (active) {
    const end = day < (active.end_date as string) ? day : (active.end_date as string);
    return {
      termId: active.id as string,
      termName: active.name as string,
      periodStart: active.start_date as string,
      periodEnd: end,
    };
  }

  const { data: latest } = await supabase
    .from("school_terms")
    .select("id, name, start_date, end_date")
    .eq("school_id", schoolId)
    .lte("start_date", day)
    .order("start_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!latest) return null;

  const end = day < (latest.end_date as string) ? day : (latest.end_date as string);
  return {
    termId: latest.id as string,
    termName: latest.name as string,
    periodStart: latest.start_date as string,
    periodEnd: end,
  };
}
