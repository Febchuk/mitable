import type { SupabaseClient } from "@supabase/supabase-js";
import type { SectionMeta } from "@/lib/report-templates/sections";
import { isTopicCommentsHeading } from "./default-classroom-report";
import { encodeTermSkills } from "./term-skills";
import { initialParagraphHtmlForTemplateSection } from "./template-field-payload";
import { sectionsRemovedByTemplate } from "./template-propagation";
import { refreshConfiguredTermHistory } from "./term-history";
import { buildDefaultReportSections } from "./default-template";
import { fetchSpeechTargetLabels } from "@/lib/queries/speech-targets";
import type { ReportingPeriod } from "@/lib/report-templates/admin-dto";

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
 * stays until someone deletes it). Progress subjects follow the template's
 * progress block. Teacher-added sections and code-managed ones such as
 * attendance are left alone.
 *
 * Template sections the report lacks are added empty, in template order, only
 * when `add` asks for them: "all" when the report is rewritten to a template
 * (which also takes out stale sections that have writing in them),
 * or just the headings a template edit added. Reading a report never adds
 * them, so a section someone deleted from a report stays deleted.
 */
export function alignSectionsWithTemplate(
  report: { sections: Section[]; section_meta: SectionMeta | null; term_id?: string | null },
  template: TemplateLayout,
  options: { add?: "all" | ReadonlySet<string> } = {}
): {
  sections: Section[];
  section_meta: SectionMeta;
  dropped: Section[];
  added: string[];
} | null {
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
  // A full rewrite leaves only the template's sections, written ones included
  // (the caller keeps a copy of each).
  if (options.add === "all") {
    const staleHeadings = new Set(stale);
    for (const section of report.sections) {
      const progress =
        meta[section.heading]?.type === "progress_topic" || isTopicCommentsHeading(section.heading);
      if (staleHeadings.has(section.heading) || (progress && !hasProgressBlock))
        drop.add(section.id);
    }
  }
  let sections = report.sections.filter((section) => !drop.has(section.id));

  const addedHeadings: string[] = [];
  const present = new Set(sections.map((section) => section.heading));
  const add = options.add;
  template.sections.forEach((heading, index) => {
    if (present.has(heading) || !add) return;
    if (add !== "all" && !add.has(heading)) return;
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
    addedHeadings.push(heading);
  });

  if (!drop.size && !addedHeadings.length) return null;
  const kept = new Set(sections.map((section) => section.heading));
  for (const heading of Object.keys(meta)) if (!kept.has(heading)) delete meta[heading];
  return {
    sections,
    section_meta: meta,
    dropped: report.sections.filter((section) => drop.has(section.id)),
    added: addedHeadings,
  };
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
  const aligned = alignSectionsWithTemplate(
    { sections: report.sections, section_meta: report.section_meta, term_id: report.term_id },
    template
  );
  return aligned && { sections: aligned.sections, section_meta: aligned.section_meta };
}

type StoredReport = {
  id: string;
  status: string;
  updated_at: string | null;
  term_id: string | null;
  template_id: string | null;
  report_type: string;
  student_id: string;
  classroom_id: string;
  period_start: string | null;
  period_end: string | null;
  reporting_period: ReportingPeriod | null;
  sections: Section[] | null;
  section_meta: SectionMeta | null;
};

/**
 * Saves unsent reports laid out as a template, keeping a copy of every section
 * it takes out in report_section_removals. `where` picks the reports (by the
 * template they use, or by class and report type); `moveTo` also points them
 * at the template. Returns how many changed.
 */
export async function rewriteReportsToTemplate(
  db: SupabaseClient,
  args: {
    templateId: string;
    template: TemplateLayout;
    actorUserId: string;
    reason: string;
    add: "all" | ReadonlySet<string>;
    where: { templateId: string } | { classroomId: string; reportType: string };
    moveTo?: boolean;
    schoolId: string;
  }
): Promise<{ reportsUpdated: number; sectionsRemoved: number }> {
  let reportsUpdated = 0;
  let sectionsRemoved = 0;
  const size = 200;
  // Ids already handled, so a report moved to the template is not paged twice.
  const seen = new Set<string>();
  for (let offset = 0; ; offset += size) {
    let query = db
      .from("reports")
      .select(
        "id, status, updated_at, term_id, template_id, report_type, student_id, classroom_id, period_start, period_end, reporting_period, sections, section_meta"
      );
    query =
      "templateId" in args.where
        ? query.eq("template_id", args.where.templateId)
        : query.eq("classroom_id", args.where.classroomId).eq("report_type", args.where.reportType);
    const { data, error } = await query
      .neq("status", "sent")
      .order("id")
      .range(offset, offset + size - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as unknown as StoredReport[];
    for (const report of page) {
      if (seen.has(report.id)) continue;
      seen.add(report.id);
      let aligned = report.sections
        ? alignSectionsWithTemplate(
            {
              sections: report.sections,
              section_meta: report.section_meta,
              term_id: report.term_id,
            },
            args.template,
            { add: args.add }
          )
        : null;
      if (aligned) aligned = await fillAddedDataSections(db, report, args, aligned);
      const moving = args.moveTo && report.template_id !== args.templateId;
      if (!aligned && !moving) continue;
      if (aligned?.dropped.length) {
        const { error: backupError } = await db.from("report_section_removals").insert(
          aligned.dropped.map((section) => ({
            report_id: report.id,
            section,
            section_meta: report.section_meta?.[section.heading] ?? null,
            reason: args.reason,
            template_id: args.templateId,
            removed_by_user_id: args.actorUserId,
          }))
        );
        if (backupError) throw new Error(backupError.message);
      }
      const patch: Record<string, unknown> = {};
      if (aligned) {
        patch.sections = aligned.sections;
        patch.section_meta = aligned.section_meta;
      }
      if (moving) patch.template_id = args.templateId;
      // updated_at is left alone so an editor open on this report keeps saving.
      let mutation = db
        .from("reports")
        .update(patch)
        .eq("id", report.id)
        .eq("status", report.status);
      if (report.updated_at) mutation = mutation.eq("updated_at", report.updated_at);
      const { error: updateError } = await mutation;
      if (updateError) throw new Error(updateError.message);
      reportsUpdated++;
      sectionsRemoved += aligned?.dropped.length ?? 0;
    }
    if (page.length < size) break;
  }
  return { reportsUpdated, sectionsRemoved };
}

/**
 * Fills the data sections a rewrite just added: term highlights, the child's
 * speech targets, and the progress subjects when the template has a progress
 * block the report lacks. Exam grades and attendance refresh when the report
 * is opened, so they need nothing here.
 */
async function fillAddedDataSections(
  db: SupabaseClient,
  report: StoredReport,
  args: { template: TemplateLayout; add: "all" | ReadonlySet<string>; schoolId: string },
  aligned: NonNullable<ReturnType<typeof alignSectionsWithTemplate>>
): Promise<NonNullable<ReturnType<typeof alignSectionsWithTemplate>>> {
  let { sections } = aligned;
  const meta = { ...aligned.section_meta };
  const added = new Set(aligned.added);
  const typeOf = (heading: string) => meta[heading]?.type;
  const periodStart = report.period_start;
  const periodEnd = report.period_end;

  if (aligned.added.some((h) => typeOf(h) === "term_history") && periodStart && periodEnd) {
    const refreshed = await refreshConfiguredTermHistory(
      db,
      { schoolId: args.schoolId, studentId: report.student_id, periodStart, periodEnd },
      sections,
      meta
    );
    sections = sections.map((section, i) => (added.has(section.heading) ? refreshed[i] : section));
  }

  if (aligned.added.some((h) => typeOf(h) === "curriculum")) {
    const speechLabels = await fetchSpeechTargetLabels(db, report.student_id);
    sections = sections.map((section) =>
      added.has(section.heading) && typeOf(section.heading) === "curriculum"
        ? {
            ...section,
            paragraphs: [
              {
                id: section.paragraphs[0]?.id ?? `${section.id}-value`,
                html: initialParagraphHtmlForTemplateSection(
                  section.heading,
                  args.template.section_guidance?.[section.heading] ?? "",
                  meta,
                  { speechLabels }
                ),
              },
            ],
          }
        : section
    );
  }

  const templateMeta = args.template.section_meta ?? {};
  const progressIndex = args.template.sections.findIndex(
    (heading) => templateMeta[heading]?.type === "progress_summary"
  );
  const hasSubjects = sections.some((section) => typeOf(section.heading) === "progress_topic");
  const progressWanted =
    progressIndex >= 0 &&
    (args.add === "all" || args.add.has(args.template.sections[progressIndex]));
  if (progressWanted && !hasSubjects && periodStart && periodEnd) {
    const built = await buildDefaultReportSections(db, {
      classroomId: report.classroom_id,
      studentId: report.student_id,
      periodStart,
      periodEnd,
      reportingPeriod:
        report.reporting_period ?? (report.report_type === "major" ? "end_of_term" : "daily"),
    });
    const fresh = built.sections.filter(
      (section) => !sections.some((s) => s.heading === section.heading)
    );
    if (fresh.length) {
      // Subjects go where the template puts its progress block.
      const next = args.template.sections
        .slice(progressIndex + 1)
        .find((heading) => sections.some((s) => s.heading === heading));
      const at = next ? sections.findIndex((s) => s.heading === next) : sections.length;
      sections = [...sections.slice(0, at), ...fresh, ...sections.slice(at)];
      for (const section of fresh) {
        const entry = built.sectionMeta[section.heading];
        if (entry) meta[section.heading] = entry;
      }
    }
  }

  return { ...aligned, sections, section_meta: meta };
}
