/* Type-only module (the consts moved to the server: see
   src/lib/queries/templates.ts and src/lib/queries/captured-today.ts). */

import type { SectionMeta } from "@/lib/report-templates/sections";

export type ReportTemplate = {
  id: string;
  name: string;
  description: string;
  /** What kind of report this template is meant for. */
  kind: "Daily" | "Major" | "Incident";
  sections: string[];
  /** Per-section field type + options (checklist / single_select / text).
   *  Sections missing from this map default to plain text. Drives the
   *  empty-template PDF preview so reviewers see real unchecked boxes /
   *  unselected radios, not just headings. */
  sectionMeta: SectionMeta;
  /** School-uploaded logo URL; printed at the top of the parent-facing
   *  PDF. Null when the admin hasn't uploaded one. */
  logoUrl: string | null;
  iconTone: "clay" | "butter" | "blue" | "sage";
};

export type ReportKind = "Daily" | "Major" | "Incident";

export type PickerReportKind = ReportKind | "SEN" | "Project";

/** Report types teachers write for the whole class from one editor. */
export function isClassReportKind(kind: PickerReportKind): kind is "Daily" | "Major" {
  return kind === "Daily" || kind === "Major";
}

/** Submitted to /api/v1/reports. Audio + handwritten notes are no longer part
 *  of the new-report flow — the assistant drafts from the empty template. The
 *  backend still accepts `transcripts/notes/tokenMap`, so the trigger sends
 *  empty arrays for those fields. */
export type NewReportPayload = {
  /** Null for a whole-class start (Daily / End-of-term): the editor opens on
   *  the first child and the teacher switches children from its dropdown. */
  childId: string | null;
  /** Whole-class start: the class to write for (first child opens). */
  classroomId?: string;
  /** Mirrors the chosen report type. */
  kind: PickerReportKind;
  /** Built-in sentinel or admin template uuid. */
  templateId: string;
  termId?: string;
  /** Incident flow — voice transcript for the "What happened" section. */
  incidentTranscript?: string;
};

/** Legacy — kept alive because `use-audio-recorder.ts` (consumed by the
 *  not-rendered-but-typechecked report chat-pane) still references it. The
 *  new-report flow itself no longer captures audio. */
export type AudioMemo = {
  /** Object URL of the recorded blob (playback / dedupe key). */
  url: string;
  /** Raw recording — used for decode/transcribe without re-fetching the URL. */
  blob: Blob;
  mimeType: string;
  /** Duration in seconds. */
  durationSec: number;
};

/** Legacy — same story as AudioMemo. */
export type CapturedNote = {
  id: string;
  url: string;
  name: string;
};

/** Legacy formatter — used by the not-rendered chat-pane only. */
export function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}
