import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { attendanceSnapshot } from "@/lib/reports/attendance-snapshot";
import { attendanceMetaAfterSave } from "@/lib/reports/attendance-snapshot";
import { withAttendanceSection } from "@/lib/reports/end-of-term-header";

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

function report(attendanceHtml: string | null, autoHtml?: string | null) {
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
    section_meta: {
      Attendance: {
        type: "manual_text" as const,
        ...(autoHtml === null ? {} : { autoHtml: autoHtml ?? attendanceHtml ?? "" }),
      },
    },
  };
}

const db = (schoolDays: number | null = null) =>
  fakeDb({
    classrooms: [{ school_id: "school" }],
    school_terms: [{ ...term, school_days: schoolDays }],
    attendance_records: attendanceRows(48, 3),
  });

describe("attendance shown on an end-of-term report", () => {
  it("remembers the text it writes when the report is created", () => {
    const made = withAttendanceSection([], {}, "t1", "Present: 42 days\nAbsent: 3 days");
    expect(made.sectionMeta.Attendance).toEqual({
      type: "manual_text",
      autoHtml: "Present: 42 days<br>Absent: 3 days",
    });
  });

  it("updates attendance the app wrote to what has been marked since", async () => {
    // Real pattern from TLP: drafted mid-November with 42 present / 3 absent, then six
    // more school days were marked present before review.
    const result = await attendanceSnapshot(db(), report("Present: 42 days<br>Absent: 3 days"));
    expect(result?.sections[0].paragraphs).toEqual([
      { id: "p-attendance-t1", html: "Present: 48 days<br>Absent: 3 days" },
    ]);
    expect(result?.section_meta.Attendance).toEqual({
      type: "manual_text",
      autoHtml: "Present: 48 days<br>Absent: 3 days",
    });
    expect(result?.sections[1].heading).toBe("Teacher's comment");
  });

  it("never overwrites attendance a teacher corrected, even in the app's own format", async () => {
    const corrected = report(
      "Present: 45 days<br>Absent: 3 days",
      "Present: 42 days<br>Absent: 3 days"
    );
    expect(await attendanceSnapshot(db(), corrected)).toBeNull();
    const rewritten = report("Ada missed the first week.", "Present: 42 days<br>Absent: 3 days");
    expect(await attendanceSnapshot(db(), rewritten)).toBeNull();
  });

  it("leaves reports made before the app recorded its text alone", async () => {
    expect(
      await attendanceSnapshot(db(), report("Present: 42 days<br>Absent: 3 days", null))
    ).toBeNull();
  });

  it("leaves removed and up-to-date sections alone", async () => {
    expect(await attendanceSnapshot(db(), report(null))).toBeNull();
    expect(await attendanceSnapshot(db(), report("Present: 48 days<br>Absent: 3 days"))).toBeNull();
    expect(
      await attendanceSnapshot(db(), {
        ...report("Present: 1 day<br>Absent: 0 days"),
        term_id: null,
      })
    ).toBeNull();
  });

  it("uses school days for absences when the school has set them", async () => {
    const result = await attendanceSnapshot(db(55), report("Present: 42 days<br>Absent: 3 days"));
    expect(result?.sections[0].paragraphs[0].html).toBe(
      "Present: 48 days<br>Absent: 7 days<br>School days this term: 55"
    );
  });
});

describe("saving a report from the editor", () => {
  const saved = report("Present: 42 days<br>Absent: 3 days");
  const withAttendance = (html: string) =>
    saved.sections.map((section) =>
      section.heading === "Attendance"
        ? { ...section, paragraphs: [{ id: "p-attendance-t1", html }] }
        : section
    );

  it("keeps refreshing when the save carries the app's own refreshed attendance", async () => {
    const meta = await attendanceMetaAfterSave(
      db(),
      saved,
      withAttendance("Present: 48 days<br>Absent: 3 days")
    );
    expect(meta?.Attendance).toEqual({
      type: "manual_text",
      autoHtml: "Present: 48 days<br>Absent: 3 days",
    });
  });

  it("treats any other change as the teacher's, so it stops refreshing", async () => {
    expect(
      await attendanceMetaAfterSave(
        db(),
        saved,
        withAttendance("Present: 50 days<br>Absent: 1 day")
      )
    ).toBeNull();
    const after = { ...saved, sections: withAttendance("Present: 50 days<br>Absent: 1 day") };
    expect(await attendanceSnapshot(db(), after)).toBeNull();
  });

  it("does not take back a section a teacher already edited", async () => {
    const edited = report(
      "Present: 45 days<br>Absent: 3 days",
      "Present: 42 days<br>Absent: 3 days"
    );
    expect(
      await attendanceMetaAfterSave(
        db(),
        edited,
        withAttendance("Present: 48 days<br>Absent: 3 days")
      )
    ).toBeNull();
  });
});
