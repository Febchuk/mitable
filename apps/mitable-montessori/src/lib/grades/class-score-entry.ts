import type { ElementaryExamGrade } from "@/lib/queries/elementary-grades";

export const scoreColumns = [
  { key: "caScore", label: "CA", max: 40 },
  { key: "aflScore", label: "AFL", max: 40 },
  { key: "classParticipationScore", label: "Class participation", max: 20 },
] as const;

export type ScoreDraft = Record<(typeof scoreColumns)[number]["key"], string>;

export function scoreDraft(grade?: ElementaryExamGrade): ScoreDraft {
  return Object.fromEntries(
    scoreColumns.map(({ key }) => [key, grade?.[key] == null ? "" : String(grade[key])])
  ) as ScoreDraft;
}

export function parseScores(draft: ScoreDraft) {
  const entries = scoreColumns.map(({ key, label, max }) => {
    const raw = draft[key].trim();
    const value = Number(raw);
    if (
      !raw ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > max ||
      Math.abs(value * 100 - Math.round(value * 100)) > 0.000001
    ) {
      throw new Error(`Enter ${label} from 0 to ${max}, with at most two decimal places.`);
    }
    return [key, value] as const;
  });
  return {
    ...Object.fromEntries(entries),
    percentage: Math.round(entries.reduce((sum, [, value]) => sum + value, 0) * 100) / 100,
  };
}
