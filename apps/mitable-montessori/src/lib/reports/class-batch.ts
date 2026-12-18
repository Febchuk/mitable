/**
 * Whole-class report writing. Daily and end-of-term reports are written for
 * every child in a class: the editor shows a dropdown of the class, and each
 * child's entry opens the report that belongs to the same "batch" — the same
 * class, report type and day (Daily) or term (End-of-term).
 */

export type ClassBatchReportType = "daily" | "major";

export type ClassBatchAnchor = {
  classroomId: string;
  reportType: string;
  reportDate: string | null;
  termId: string | null;
  periodStart: string | null;
  periodEnd: string | null;
};

export type ClassBatchCandidate = {
  id: string;
  studentId: string;
  classroomId: string;
  reportType: string;
  reportDate: string | null;
  termId: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  status: string;
  createdByUserId: string | null;
  updatedAt: string;
};

export function isClassBatchReportType(type: string): type is ClassBatchReportType {
  return type === "daily" || type === "major";
}

/** True when `candidate` belongs to the same class batch as `anchor`. */
export function inSameClassBatch(anchor: ClassBatchAnchor, candidate: ClassBatchCandidate) {
  if (!isClassBatchReportType(anchor.reportType)) return false;
  if (candidate.classroomId !== anchor.classroomId) return false;
  if (candidate.reportType !== anchor.reportType) return false;
  if (anchor.reportType === "daily") return candidate.reportDate === anchor.reportDate;
  if (anchor.termId) return candidate.termId === anchor.termId;
  // Older end-of-term reports without a term: match on the period itself.
  return (
    candidate.termId === null &&
    candidate.periodStart === anchor.periodStart &&
    candidate.periodEnd === anchor.periodEnd
  );
}

const STATUS_RANK: Record<string, number> = {
  sent: 5,
  approved: 4,
  in_review: 3,
  submitted_for_review: 3,
  changes_requested: 2,
  draft: 1,
};

/**
 * One report per child: when a child somehow has several in the batch, prefer
 * the one furthest along (a sent report beats a stray draft), then the newest.
 */
export function pickReportPerChild<T extends ClassBatchCandidate>(
  anchor: ClassBatchAnchor,
  candidates: T[]
): Map<string, T> {
  const byChild = new Map<string, T>();
  for (const candidate of candidates) {
    if (!inSameClassBatch(anchor, candidate)) continue;
    const current = byChild.get(candidate.studentId);
    if (!current) {
      byChild.set(candidate.studentId, candidate);
      continue;
    }
    const rank = (STATUS_RANK[candidate.status] ?? 0) - (STATUS_RANK[current.status] ?? 0);
    if (rank > 0 || (rank === 0 && candidate.updatedAt > current.updatedAt)) {
      byChild.set(candidate.studentId, candidate);
    }
  }
  return byChild;
}

export type ClassChildEntry = {
  studentId: string;
  name: string;
  /** The child's report in this batch, when the caller may open it. */
  reportId: string | null;
  status: string | null;
  /** A report exists but belongs to another teacher, so it can't be opened here. */
  lockedByOtherTeacher: boolean;
};

export type ClassChildrenResponse = {
  kind: ClassBatchReportType;
  classroomId: string;
  classroomName: string | null;
  /** Teachers can start a missing child's report; reviewers only open existing ones. */
  canCreate: boolean;
  /** Body to POST to /api/v1/reports to start a missing child's report. */
  createRequest: {
    kind: "Daily" | "Major";
    templateId: string;
    termId?: string;
    reportDate?: string;
  };
  children: ClassChildEntry[];
};
