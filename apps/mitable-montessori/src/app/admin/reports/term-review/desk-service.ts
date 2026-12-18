import type { ReportDetail } from "@/lib/queries/reports";
import type { TermReviewClass, TermReviewGrade } from "@/lib/reports/term-review";
import { fieldPayloadToReadableText } from "@/lib/reports/template-field-payload";

/** Everything the review desk reads or writes, so a preview can run without the database. */
export type DeskReportPatch = {
  title: string;
  sections: Array<{
    id: string;
    heading: string;
    paragraphs: Array<{ id: string; html: string }>;
  }>;
  body: string;
  baseUpdatedAt?: string;
};

export type DeskGradeSave = {
  grade: TermReviewGrade;
  caScore: number;
  aflScore: number;
  classParticipationScore: number;
  comments: string | null;
};

export type DeskChangelogEntry = { at: string; actor: string; summary: string };

export type DeskPublishPreview = {
  classroom: string;
  term: string;
  reports: Array<{ id: string; updatedAt: string; status: string; studentName: string }>;
};

/** A save or load the desk could not complete, with the HTTP status when there is one. */
export class DeskError extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
  get conflict() {
    return this.status === 409;
  }
}

export type TermReviewService = {
  loadClass(classroomId: string, termId: string): Promise<TermReviewClass>;
  saveReport(
    reportId: string,
    patch: DeskReportPatch,
    options?: { keepalive?: boolean }
  ): Promise<{ updatedAt?: string }>;
  loadReport(reportId: string): Promise<ReportDetail>;
  saveGrade(input: DeskGradeSave & { expectedUpdatedAt: string }): Promise<TermReviewGrade>;
  saveTermComment(input: {
    classroomId: string;
    studentId: string;
    termId: string;
    comment: string | null;
  }): Promise<void>;
  refreshHeader(
    classroomId: string,
    termId: string
  ): Promise<{ updated: number; skipped: number; keptEdited?: number }>;
  loadChangelog(input: {
    reportId: string;
    studentId: string;
    termId: string;
  }): Promise<DeskChangelogEntry[]>;
  preparePublish(classroomId: string, termId: string): Promise<DeskPublishPreview>;
  publish(input: {
    classroomId: string;
    termId: string;
    reports: Array<{ id: string; updatedAt: string }>;
  }): Promise<{ outcomes: Array<{ id: string; ok: boolean; error?: string }> }>;
  downloadUrl(classroomId: string, termId: string): string;
};

export function sectionsToBody(sections: DeskReportPatch["sections"]): string {
  return sections
    .map((section) => {
      const body = section.paragraphs
        .map((paragraph) => fieldPayloadToReadableText(paragraph.html))
        .filter(Boolean)
        .join("\n\n");
      return `${section.heading ? `# ${section.heading}\n\n` : ""}${body}`;
    })
    .filter((block) => block.trim())
    .join("\n\n");
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = (result as { error?: string }).error;
    throw new DeskError(message || "Something went wrong. Try again.", response.status);
  }
  return result as Record<string, unknown>;
}

export const httpTermReviewService: TermReviewService = {
  async loadClass(classroomId, termId) {
    const response = await fetch(
      `/api/admin/term-review?${new URLSearchParams({ classroomId, termId })}`,
      { cache: "no-store" }
    );
    return (await readJson(response)) as unknown as TermReviewClass;
  },

  async saveReport(reportId, patch, options) {
    const body = JSON.stringify(patch);
    const response = await fetch(`/api/v1/reports/${reportId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      // Browsers cap keepalive bodies at 64 KB; larger saves go as a normal request.
      ...(options?.keepalive && body.length < 60_000 ? { keepalive: true } : {}),
      body,
    });
    const result = await readJson(response);
    return { updatedAt: result.updatedAt as string | undefined };
  },

  async loadReport(reportId) {
    const response = await fetch(`/api/v1/reports/${reportId}`, { cache: "no-store" });
    const result = await readJson(response);
    return result.report as ReportDetail;
  },

  async saveGrade(input) {
    const response = await fetch("/api/admin/term-review/grades", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        gradeId: input.grade.id,
        expectedUpdatedAt: input.expectedUpdatedAt,
        caScore: input.caScore,
        aflScore: input.aflScore,
        classParticipationScore: input.classParticipationScore,
        comments: input.comments,
      }),
    });
    const result = await readJson(response);
    return result.grade as TermReviewGrade;
  },

  async saveTermComment(input) {
    const response = await fetch("/api/admin/term-review/grades", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    await readJson(response);
  },

  async refreshHeader(classroomId, termId) {
    const response = await fetch("/api/admin/term-review/refresh-header", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ classroomId, termId }),
    });
    const result = await readJson(response);
    return {
      updated: Number(result.updated ?? 0),
      skipped: Number(result.skipped ?? 0),
      keptEdited: Number(result.keptEdited ?? 0),
    };
  },

  async loadChangelog(input) {
    const response = await fetch(`/api/admin/term-review/changelog?${new URLSearchParams(input)}`, {
      cache: "no-store",
    });
    const result = await readJson(response);
    return (result.entries ?? []) as DeskChangelogEntry[];
  },

  async preparePublish(classroomId, termId) {
    const response = await fetch(
      `/api/v1/reports/publish-team?${new URLSearchParams({ classroomId, termId })}`,
      { cache: "no-store" }
    );
    return (await readJson(response)) as unknown as DeskPublishPreview;
  },

  async publish(input) {
    const response = await fetch("/api/v1/reports/publish-team", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const result = await readJson(response);
    return {
      outcomes: (result.outcomes ?? []) as Array<{ id: string; ok: boolean; error?: string }>,
    };
  },

  downloadUrl(classroomId, termId) {
    return `/api/admin/term-review/download?${new URLSearchParams({ classroomId, termId })}`;
  },
};
