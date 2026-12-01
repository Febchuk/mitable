export type ToddlerRoutineKind =
  | "mood"
  | "nap"
  | "participation"
  | "toileting"
  | "feeding"
  | "outdoor"
  | "activities"
  | "materials"
  | "notes";

export type ParsedToddlerDailyLogItem = {
  label: string;
  value: string;
  details: string[];
  illustration: ToddlerRoutineKind;
};

const ILLUSTRATION_FOR_LABEL: Array<[string, ToddlerRoutineKind]> = [
  ["mood", "mood"],
  ["nap", "nap"],
  ["class participation", "participation"],
  ["attendance", "participation"],
  ["potty", "toileting"],
  ["feeding", "feeding"],
  ["outdoor", "outdoor"],
  ["activities", "activities"],
  ["montessori materials", "materials"],
  ["other notes", "notes"],
  ["teacher comments", "notes"],
];

function illustrationFor(label: string): ToddlerRoutineKind {
  const normalized = label.toLowerCase();
  return ILLUSTRATION_FOR_LABEL.find(([prefix]) => normalized.startsWith(prefix))?.[1] ?? "notes";
}

export function parseToddlerDailyLogItems(text: string): ParsedToddlerDailyLogItem[] {
  const items: ParsedToddlerDailyLogItem[] = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("•")) {
      items.at(-1)?.details.push(line.replace(/^•\s*/, ""));
      continue;
    }
    const separator = line.indexOf(":");
    const label = separator >= 0 ? line.slice(0, separator).trim() : line;
    const value = separator >= 0 ? line.slice(separator + 1).trim() : "";
    items.push({ label, value, details: [], illustration: illustrationFor(label) });
  }
  return items;
}
