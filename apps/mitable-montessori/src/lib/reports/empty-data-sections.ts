import type { SectionMeta, SectionMetaEntry } from "@/lib/report-templates/sections";
import { isTopicCommentsHeading } from "./default-classroom-report";
import { decodeExamGrades } from "./exam-grades-payload";
import { decodeProgressTopic } from "./progress-topic-payload";
import { fieldPayloadToReadableText } from "./template-field-payload";

type Paragraph = { html: string };
type Section = { heading: string; paragraphs: Paragraph[] };

/**
 * Section types whose content is pulled from what was recorded in the app
 * (progress marks, exam grades, shared reports, speech targets) rather than
 * written by a teacher.
 */
export function isDataDrivenSection(meta: SectionMetaEntry | undefined): boolean {
  return (
    meta?.type === "progress_topic" ||
    meta?.type === "exam_grades" ||
    meta?.type === "term_history" ||
    meta?.type === "curriculum"
  );
}

function paragraphsEmpty(paragraphs: Paragraph[]): boolean {
  return paragraphs.every((paragraph) => !fieldPayloadToReadableText(paragraph.html ?? "").trim());
}

/** True when a data-driven section has nothing to show, including teacher notes added to it. */
export function isEmptyDataSection(
  section: Section,
  meta: SectionMetaEntry | undefined,
  comments?: Section
): boolean {
  if (!isDataDrivenSection(meta)) return false;
  const [first, ...rest] = section.paragraphs;
  const firstHtml = first?.html ?? "";
  const extraEmpty = paragraphsEmpty(rest) && (!comments || paragraphsEmpty(comments.paragraphs));
  if (meta?.type === "progress_topic") {
    return (decodeProgressTopic(firstHtml) ?? []).length === 0 && extraEmpty;
  }
  if (meta?.type === "exam_grades") {
    return decodeExamGrades(firstHtml) === null && extraEmpty;
  }
  return paragraphsEmpty(section.paragraphs) && extraEmpty;
}

/**
 * Leaves out data-driven sections that have nothing to show. The sections stay
 * stored on the report, so they reappear as soon as there is data for them.
 * A progress subject's trailing "— Comments" section goes with it.
 */
export function withoutEmptyDataSections<T extends Section>(
  sections: T[],
  sectionMeta: SectionMeta | Record<string, SectionMetaEntry | undefined> | null | undefined
): T[] {
  const meta = sectionMeta ?? {};
  const kept: T[] = [];
  for (let i = 0; i < sections.length; i++) {
    const section = sections[i];
    const entry = meta[section.heading];
    if (entry?.type === "progress_topic") {
      const next = sections[i + 1];
      const comments = next && isTopicCommentsHeading(next.heading) ? next : undefined;
      if (isEmptyDataSection(section, entry, comments)) {
        if (comments) i++;
        continue;
      }
      kept.push(section);
      continue;
    }
    if (isEmptyDataSection(section, entry)) continue;
    kept.push(section);
  }
  return kept;
}
