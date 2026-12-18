import type { SupabaseClient } from "@supabase/supabase-js";
import type { SectionMeta, SectionMetaEntry } from "@/lib/report-templates/sections";
import { isTopicCommentsHeading } from "./default-classroom-report";
import { encodeTermSkills } from "./term-skills";
import { fieldPayloadToReadableText } from "./template-field-payload";

type Section = { id: string; heading: string; paragraphs: Array<{ id: string; html: string }> };
type TemplateLayout = { sections: string[]; section_meta: SectionMeta | null };

/** Types filled from the app or the template itself: removing them loses no one's writing. */
const GENERATED_TYPES = new Set<SectionMetaEntry["type"]>([
  "term_history",
  "exam_grades",
  "curriculum",
  "hardcoded",
  "progress_topic",
]);

function isBlank(section: Section, meta: SectionMetaEntry | undefined): boolean {
  return section.paragraphs.every((paragraph, index) => {
    const html = paragraph.html ?? "";
    if (index === 0 && meta?.type === "term_skills" && html === encodeTermSkills({})) return true;
    return !fieldPayloadToReadableText(html).trim();
  });
}

/**
 * Which sections of one report to drop after headings were removed from its
 * template. Generated sections always go. Sections people write in go only
 * when nothing has been written yet, so renaming a template heading can never
 * wipe a teacher's comment.
 */
export function sectionsRemovedByTemplate(
  report: { sections: Section[]; section_meta: SectionMeta | null },
  removedHeadings: string[],
  options: { progressRemoved: boolean }
): Section[] {
  const meta = report.section_meta ?? {};
  const removed = new Set(removedHeadings);
  const drop: Section[] = [];
  for (let i = 0; i < report.sections.length; i++) {
    const section = report.sections[i];
    const entry = meta[section.heading];
    if (entry?.type === "progress_topic" && options.progressRemoved) {
      drop.push(section);
      const next = report.sections[i + 1];
      if (next && isTopicCommentsHeading(next.heading)) {
        // A subject's comments go with it only when they are empty.
        if (isBlank(next, meta[next.heading])) drop.push(next);
        i++;
      }
      continue;
    }
    if (!removed.has(section.heading)) continue;
    if ((entry && GENERATED_TYPES.has(entry.type)) || isBlank(section, entry)) drop.push(section);
  }
  return drop;
}

export function removedTemplateHeadings(before: TemplateLayout, after: TemplateLayout) {
  const kept = new Set(after.sections);
  const headings = before.sections.filter((heading) => !kept.has(heading));
  const hadProgress = Object.values(before.section_meta ?? {}).some(
    (entry) => entry.type === "progress_summary"
  );
  const hasProgress = Object.values(after.section_meta ?? {}).some(
    (entry) => entry.type === "progress_summary"
  );
  return { headings, progressRemoved: hadProgress && !hasProgress };
}

/**
 * Carries section removals from a template to every report built from it that
 * has not been sent. Sent reports are frozen: what parents received stays as
 * it was, and empty data sections are already hidden when shown. Each removed
 * section is kept in `report_section_removals` so it can be put back.
 */
export async function propagateTemplateRemovals(
  db: SupabaseClient,
  args: {
    templateId: string;
    actorUserId: string;
    before: TemplateLayout;
    after: TemplateLayout;
  }
): Promise<{ reportsUpdated: number; sectionsRemoved: number }> {
  const { headings, progressRemoved } = removedTemplateHeadings(args.before, args.after);
  if (!headings.length && !progressRemoved) return { reportsUpdated: 0, sectionsRemoved: 0 };

  let reportsUpdated = 0;
  let sectionsRemoved = 0;
  const size = 200;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await db
      .from("reports")
      .select("id, status, updated_at, sections, section_meta")
      .eq("template_id", args.templateId)
      .neq("status", "sent")
      .order("id")
      .range(offset, offset + size - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as Array<{
      id: string;
      status: string;
      updated_at: string | null;
      sections: Section[] | null;
      section_meta: SectionMeta | null;
    }>;
    for (const report of page) {
      const sections = report.sections ?? [];
      const drop = sectionsRemovedByTemplate(
        { sections, section_meta: report.section_meta },
        headings,
        { progressRemoved }
      );
      if (!drop.length) continue;
      const dropIds = new Set(drop.map((section) => section.id));
      const { error: backupError } = await db.from("report_section_removals").insert(
        drop.map((section) => ({
          report_id: report.id,
          section,
          section_meta: report.section_meta?.[section.heading] ?? null,
          reason: "template_section_removed",
          template_id: args.templateId,
          removed_by_user_id: args.actorUserId,
        }))
      );
      if (backupError) throw new Error(backupError.message);
      // updated_at is left alone so an editor open on this report keeps saving.
      let mutation = db
        .from("reports")
        .update({ sections: sections.filter((section) => !dropIds.has(section.id)) })
        .eq("id", report.id)
        .eq("status", report.status);
      if (report.updated_at) mutation = mutation.eq("updated_at", report.updated_at);
      const { error: updateError } = await mutation;
      if (updateError) throw new Error(updateError.message);
      reportsUpdated++;
      sectionsRemoved += drop.length;
    }
    if (page.length < size) break;
  }
  return { reportsUpdated, sectionsRemoved };
}
