type Section = {
  heading: string;
  paragraphs: Array<{ html: string }>;
};

export type ReportChangeSet = {
  title: boolean;
  added: string[];
  removed: string[];
  edited: string[];
};

const paragraphText = (section: Section) =>
  section.paragraphs.map((paragraph) => paragraph.html).join("\n");

/**
 * What an edit actually changed, in the report's own words: which sections were
 * added, removed or rewritten. Kept short because it is read back in the report's
 * changelog.
 */
export function summarizeReportChanges(
  before: Section[],
  after: Section[],
  titleChanged: boolean
): ReportChangeSet {
  const previous = new Map(before.map((section) => [section.heading, section]));
  const next = new Map(after.map((section) => [section.heading, section]));
  const added: string[] = [];
  const removed: string[] = [];
  const edited: string[] = [];
  for (const [heading, section] of next) {
    const old = previous.get(heading);
    if (!old) {
      added.push(heading);
      continue;
    }
    if (paragraphText(old) !== paragraphText(section)) edited.push(heading);
  }
  for (const heading of previous.keys()) if (!next.has(heading)) removed.push(heading);
  return { title: titleChanged, added, removed, edited };
}

/** One plain sentence for the changelog, or null when nothing reportable changed. */
export function describeReportChanges(changes: ReportChangeSet): string | null {
  const parts: string[] = [];
  if (changes.title) parts.push("Retitled the report");
  if (changes.edited.length) parts.push(`Edited ${list(changes.edited)}`);
  if (changes.added.length) parts.push(`Added ${list(changes.added)}`);
  if (changes.removed.length) parts.push(`Removed ${list(changes.removed)}`);
  return parts.length ? parts.join(". ") : null;
}

const AUDIT_SECTION_LABELS = [
  "Attendance",
  "Director's comment",
  "Teacher's comment",
  "Exam grades",
  "Skills report",
];

export function describeAuditedReportChanges(changes: ReportChangeSet): string | null {
  const safeLabels = (headings: string[]) => {
    const labels = AUDIT_SECTION_LABELS.filter((label) => headings.includes(label));
    return headings.length > labels.length ? [...labels, "report sections"] : labels;
  };
  return describeReportChanges({
    title: changes.title,
    added: safeLabels(changes.added),
    edited: safeLabels(changes.edited),
    removed: safeLabels(changes.removed),
  });
}

function list(values: string[]) {
  const quoted = values.map((value) => `“${value}”`);
  if (quoted.length === 1) return quoted[0];
  if (quoted.length === 2) return `${quoted[0]} and ${quoted[1]}`;
  return `${quoted.slice(0, -1).join(", ")} and ${quoted[quoted.length - 1]}`;
}
