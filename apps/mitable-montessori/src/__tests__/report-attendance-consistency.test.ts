import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { attendanceSnapshot } from "@/lib/reports/attendance-snapshot";
import { isGeneratedAttendanceHtml } from "@/lib/reports/end-of-term-header";

/** A tiny stand-in for the Supabase client: every query on a table resolves to its rows. */
function fakeDb(tables: Record<string, unknown[]>) {
  return {
    from(table: string) {
      const rows = tables[table] ?? [];
      const query = {
        select: () => query,
        eq: () => query,
        gte: () => query,
        lte: () => query,
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (resolve: (value: { data: unknown[]; error: null }) => unknown) =>
          resolve({ data: rows, error: null }),
      };
      return query;
    },
  } as unknown as SupabaseClient;
}

const term = {
  id: "t1",
  name: "Term I",
  start_date: "2026-09-01",
  end_date: "2026-12-18",
  sort_order: 0,
  session: "2026/2027",
  school_days: null,
};

function attendanceRows(present: number, absent: number) {
  return [
    ...Array.from({ length: present }, () => ({ status: "present", half_day: false })),
    ...Array.from({ length: absent }, () => ({ status: "absent", half_day: false })),
  ];
}

function report(attendanceHtml: string | null) {
  return {
    report_type: "major",
    term_id: "t1",
    student_id: "s1",
    classroom_id: "c1",
    sections: [
      ...(attendanceHtml === null
        ? []
        : [
            {
              id: "s-attendance-t1",
              heading: "Attendance",
              paragraphs: [{ id: "p-attendance-t1", html: attendanceHtml }],
            },
          ]),
      { id: "s2", heading: "Teacher's comment", paragraphs: [{ id: "p2", html: "Lovely term." }] },
    ],
  };
}

describe("attendance shown on an end-of-term report", () => {
  it("recognises the text the app writes, and not text a person rewrote", () => {
    expect(isGeneratedAttendanceHtml("Present: 42 days<br>Absent: 3 days")).toBe(true);
    expect(
      isGeneratedAttendanceHtml(
        "Present: 1 day<br>Absent: 0 days<br>School days this term: 62<br>Half days (counted as present): 2"
      )
    ).toBe(true);
    expect(isGeneratedAttendanceHtml("<p>Present: 42 days</p><p>Absent: 3 days</p>")).toBe(true);
    expect(isGeneratedAttendanceHtml("Ada was away for two weeks in October.")).toBe(false);
    expect(isGeneratedAttendanceHtml("Present: 42 days<br>Away on a family trip")).toBe(false);
    expect(isGeneratedAttendanceHtml("")).toBe(false);
  });

  it("updates a draft's Attendance section to the attendance marked since it was created", async () => {
    // Real pattern from TLP: drafted mid-November with 42 present / 3 absent, then six
    // more school days were marked present before review.
    const db = fakeDb({
      classrooms: [{ school_id: "school" }],
      school_terms: [term],
      attendance_records: attendanceRows(48, 3),
    });
    const result = await attendanceSnapshot(db, report("Present: 42 days<br>Absent: 3 days"));
    expect(result?.sections[0].paragraphs).toEqual([
      { id: "p-attendance-t1", html: "Present: 48 days<br>Absent: 3 days" },
    ]);
    expect(result?.sections[1].heading).toBe("Teacher's comment");
  });

  it("leaves rewritten text, removed sections and up-to-date sections alone", async () => {
    const db = fakeDb({
      classrooms: [{ school_id: "school" }],
      school_terms: [term],
      attendance_records: attendanceRows(48, 3),
    });
    expect(await attendanceSnapshot(db, report("Ada missed the first week."))).toBeNull();
    expect(await attendanceSnapshot(db, report(null))).toBeNull();
    expect(await attendanceSnapshot(db, report("Present: 48 days<br>Absent: 3 days"))).toBeNull();
    expect(
      await attendanceSnapshot(db, { ...report("Present: 1 day<br>Absent: 0 days"), term_id: null })
    ).toBeNull();
  });

  it("uses school days for absences when the school has set them", async () => {
    const db = fakeDb({
      classrooms: [{ school_id: "school" }],
      school_terms: [{ ...term, school_days: 55 }],
      attendance_records: attendanceRows(48, 3),
    });
    const result = await attendanceSnapshot(db, report("Present: 42 days<br>Absent: 3 days"));
    expect(result?.sections[0].paragraphs[0].html).toBe(
      "Present: 48 days<br>Absent: 7 days<br>School days this term: 55"
    );
  });
});
