/**
 * Reports page "folders": Daily → each day → each class, and End-of-term →
 * each term → each class. A class folder holds that class's reports for the
 * day or term — the same batch the editor's class bar switches between.
 */

export type FolderReport = {
  id: string;
  studentName: string;
  classroomId: string;
  classroomName: string | null;
  reportType: string;
  reportDate: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  termId?: string | null;
  termName?: string | null;
  status: string;
  createdAt: string;
};

export type ClassFolder<T extends FolderReport> = {
  key: string;
  classroomId: string;
  classroomName: string;
  reports: T[];
};

export type PeriodFolder<T extends FolderReport> = {
  key: string;
  /** ISO date (Daily) or term id / period (End-of-term). */
  label: string;
  /** Newest first. */
  sortKey: string;
  classes: ClassFolder<T>[];
  reportCount: number;
};

export type ReportFolders<T extends FolderReport> = {
  daily: PeriodFolder<T>[];
  endOfTerm: PeriodFolder<T>[];
  /** Incident, SEN and Project letters: one child each, so no class batch. */
  other: T[];
};

function group<T extends FolderReport>(
  rows: T[],
  periodOf: (r: T) => { key: string; label: string; sortKey: string }
): PeriodFolder<T>[] {
  const periods = new Map<string, PeriodFolder<T>>();
  for (const row of rows) {
    const p = periodOf(row);
    let period = periods.get(p.key);
    if (!period) {
      period = { key: p.key, label: p.label, sortKey: p.sortKey, classes: [], reportCount: 0 };
      periods.set(p.key, period);
    }
    let room = period.classes.find((c) => c.classroomId === row.classroomId);
    if (!room) {
      room = {
        key: `${p.key}:${row.classroomId}`,
        classroomId: row.classroomId,
        classroomName: row.classroomName ?? "Class",
        reports: [],
      };
      period.classes.push(room);
    }
    room.reports.push(row);
    period.reportCount += 1;
  }
  const out = [...periods.values()].sort((a, b) => b.sortKey.localeCompare(a.sortKey));
  for (const period of out) {
    period.classes.sort((a, b) => a.classroomName.localeCompare(b.classroomName));
    for (const room of period.classes) {
      room.reports.sort((a, b) => a.studentName.localeCompare(b.studentName));
    }
  }
  return out;
}

export function buildReportFolders<T extends FolderReport>(rows: T[]): ReportFolders<T> {
  const daily = group(
    rows.filter((r) => r.reportType === "daily"),
    (r) => {
      const day = r.reportDate ?? r.createdAt.slice(0, 10);
      return { key: `daily:${day}`, label: day, sortKey: day };
    }
  );
  const endOfTerm = group(
    rows.filter((r) => r.reportType === "major"),
    (r) => {
      if (r.termId) {
        return {
          key: `term:${r.termId}`,
          label: r.termName ?? "Term",
          sortKey: r.periodStart ?? r.createdAt.slice(0, 10),
        };
      }
      const span = `${r.periodStart ?? "?"}…${r.periodEnd ?? "?"}`;
      return {
        key: `period:${span}`,
        label: span,
        sortKey: r.periodStart ?? r.createdAt.slice(0, 10),
      };
    }
  );
  const other = rows.filter((r) => r.reportType !== "daily" && r.reportType !== "major");
  return { daily, endOfTerm, other };
}
