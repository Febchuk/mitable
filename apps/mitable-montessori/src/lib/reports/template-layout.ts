import type { SupabaseClient } from "@supabase/supabase-js";
import type { SectionMeta } from "@/lib/report-templates/sections";
import { isTopicCommentsHeading } from "./default-classroom-report";
import { encodeTermSkills } from "./term-skills";
import { initialParagraphHtmlForTemplateSection } from "./template-field-payload";
import { sectionsRemovedByTemplate } from "./template-propagation";

type Section = { id: string; heading: string; paragraphs: Array<{ id: string; html: string }> };
type TemplateLayout = {
  sections: string[];
  section_meta: SectionMeta | null;
  section_guidance: Record<string, string> | null;
};

/** Ids given to sections copied from a template when a report was created. */
const TEMPLATE_SECTION_ID = /^(template-\d+|s-\d+-)/;

/**
 * Lines a report that has not been sent up with its template as it is now.
 * Sections the template no longer has leave the report (a written comment
 * stays until someone deletes it), and sections the template gained are added
 * empty in template order. Progress subjects follow the template's progress
 * block. Teacher-added sections and code-managed ones such as attendance are
 * left alone.
 */
export function alignSectionsWithTemplate(
  report: { sections: Section[]; section_meta: SectionMeta | null; term_id?: string | null },
  template: TemplateLayout
): { sections: Section[]; section_meta: SectionMeta } | null {
  const meta: SectionMeta = { ...(report.section_meta ?? {}) };
  const templateMeta = template.section_meta ?? {};
  const inTemplate = new Set(template.sections);
  const hasProgressBlock = template.sections.some(
    (heading) => templateMeta[heading]?.type === "progress_summary"
  );

  const stale = report.sections
    .filter(
      (section) =>
        !inTemplate.has(section.heading) &&
        TEMPLATE_SECTION_ID.test(section.id) &&
        meta[section.heading]?.type !== "progress_topic" &&
        !isTopicCommentsHeading(section.heading)
    )
    .map((section) => section.heading);
  const drop = new Set(
    sectionsRemovedByTemplate({ sections: report.sections, section_meta: meta }, stale, {
      progressRemoved: !hasProgressBlock,
    }).map((section) => section.id)
  );
  let sections = report.sections.filter((section) => !drop.has(section.id));

  let added = false;
  const present = new Set(sections.map((section) => section.heading));
  template.sections.forEach((heading, index) => {
    if (present.has(heading)) return;
    const entry = templateMeta[heading];
    // The progress block expands into subjects only when a report is built.
    if (entry?.type === "progress_summary") return;
    if (entry)
      meta[heading] =
        entry.type === "exam_grades" ? { ...entry, termId: report.term_id ?? null } : entry;
    const section: Section = {
      id: `template-${index}`,
      heading,
      paragraphs: [
        {
          id: `template-${index}-value`,
          html:
            entry?.type === "term_skills"
              ? encodeTermSkills({})
              : initialParagraphHtmlForTemplateSection(
                  heading,
                  template.section_guidance?.[heading] ?? "",
                  meta
                ),
        },
      ],
    };
    // Place it after the nearest earlier template section the report has.
    const before = template.sections
      .slice(0, index)
      .reverse()
      .find((earlier) => sections.some((s) => s.heading === earlier));
    let at = sections.length;
    if (before) {
      at = sections.findIndex((s) => s.heading === before) + 1;
    } else {
      const after = template.sections
        .slice(index + 1)
        .find((later) => sections.some((s) => s.heading === later));
      if (after) at = sections.findIndex((s) => s.heading === after);
    }
    sections = [...sections.slice(0, at), section, ...sections.slice(at)];
    present.add(heading);
    added = true;
  });

  if (!drop.size && !added) return null;
  const kept = new Set(sections.map((section) => section.heading));
  for (const heading of Object.keys(meta)) if (!kept.has(heading)) delete meta[heading];
  return { sections, section_meta: meta };
}

/** Reads the report's template and aligns an unsent report with it. */
export async function templateLayoutSnapshot(
  db: SupabaseClient,
  report: {
    status?: string | null;
    template_id?: string | null;
    term_id?: string | null;
    sections: Section[] | null;
    section_meta: SectionMeta | null;
  }
): Promise<{ sections: Section[]; section_meta: SectionMeta } | null> {
  if (!report.template_id || !report.sections || report.status === "sent") return null;
  const { data, error } = await db
    .from("report_templates")
    .select("sections, section_meta, section_guidance")
    .eq("id", report.template_id)
    .maybeSingle();
  if (error || !data) return null;
  const template = data as unknown as TemplateLayout;
  if (!template.sections?.length) return null;
  return alignSectionsWithTemplate(
    { sections: report.sections, section_meta: report.section_meta, term_id: report.term_id },
    template
  );
}
