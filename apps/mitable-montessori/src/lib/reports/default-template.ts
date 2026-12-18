import { activeCurriculumTree } from "@/lib/curriculum/active-tree";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReportTemplate, ReportKind } from "@/components/montessori/new-report/mock-data";
import type { SectionMeta, SectionMetaEntry } from "@/lib/report-templates/sections";
import { type ReportingPeriod } from "@/lib/report-templates/admin-dto";
import type { CurriculumStatus } from "@/lib/queries/curriculum";
import { REPORTABLE_PROGRESS_STATUSES } from "@/lib/progress/marking-schemas";
import { schemaForStatus, PROGRESS_LEVELS } from "@/lib/progress/marking-schemas";
import { encodeProgressTopic, type ProgressTopicRow } from "@/lib/reports/progress-topic-payload";
import { TERM_FEEDBACK_FIELDS } from "@/lib/reports/term-feedback";
import { isTopicCommentsHeading as isCommentsHeading } from "@/lib/reports/default-classroom-report";

/** Legacy sentinel — still accepted when creating reports from old clients. */
export const DEFAULT_REPORT_TEMPLATE_ID = "__default__";

const DEFAULT_ID_PREFIX = "__default:";
const BUILTIN_ID_PREFIX = "__builtin:";

export type DefaultTemplateClassroom = { id: string; name: string };

export type ParsedDefaultReportTemplate = {
  classroomId: string | null;
  kind: ReportKind;
  reportingPeriod: ReportingPeriod;
};

const DEFAULT_KIND_META: Record<
  ReportKind,
  { reportingPeriod: ReportingPeriod; iconTone: ReportTemplate["iconTone"] }
> = {
  Daily: { reportingPeriod: "daily", iconTone: "butter" },
  Major: { reportingPeriod: "end_of_term", iconTone: "sage" },
  Incident: { reportingPeriod: "daily", iconTone: "blue" },
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Built-in picker id — classroom is resolved from the child at create time. */
export function buildBuiltinReportTemplateId(kind: ReportKind): string {
  return `${BUILTIN_ID_PREFIX}${kind.toLowerCase()}`;
}

export function buildDefaultReportTemplateId(classroomId: string, kind: ReportKind): string {
  return `${DEFAULT_ID_PREFIX}${kind.toLowerCase()}:${classroomId}`;
}

export function isBuiltinReportTemplateId(id: string | null | undefined): boolean {
  return !!id && id.startsWith(BUILTIN_ID_PREFIX);
}

export function isDefaultReportTemplateId(id: string | null | undefined): boolean {
  if (!id) return false;
  if (id === DEFAULT_REPORT_TEMPLATE_ID) return true;
  if (id.startsWith(BUILTIN_ID_PREFIX)) return true;
  return id.startsWith(DEFAULT_ID_PREFIX);
}

export function parseBuiltinReportTemplateId(
  id: string | null | undefined
): (Omit<ParsedDefaultReportTemplate, "classroomId"> & { classroomId: null }) | null {
  if (!id?.startsWith(BUILTIN_ID_PREFIX)) return null;
  const kindRaw = id.slice(BUILTIN_ID_PREFIX.length);
  const kind =
    kindRaw === "daily"
      ? "Daily"
      : kindRaw === "major"
        ? "Major"
        : kindRaw === "incident"
          ? "Incident"
          : null;
  if (!kind) return null;
  return { classroomId: null, kind, reportingPeriod: DEFAULT_KIND_META[kind].reportingPeriod };
}

export function parseDefaultReportTemplateId(
  id: string | null | undefined
): ParsedDefaultReportTemplate | null {
  const builtin = parseBuiltinReportTemplateId(id);
  if (builtin) return builtin;
  if (!id || id === DEFAULT_REPORT_TEMPLATE_ID) return null;
  const match = id.match(/^__default:(daily|major|incident):(.+)$/i);
  if (!match) return null;
  const classroomId = match[2];
  if (!UUID_RE.test(classroomId)) return null;
  const kind = (match[1][0].toUpperCase() + match[1].slice(1)) as ReportKind;
  if (kind !== "Daily" && kind !== "Major" && kind !== "Incident") return null;
  return {
    classroomId,
    kind,
    reportingPeriod: DEFAULT_KIND_META[kind].reportingPeriod,
  };
}

export function reportingPeriodForDefaultKind(kind: ReportKind): ReportingPeriod {
  return DEFAULT_KIND_META[kind].reportingPeriod;
}

function defaultKindLabelInName(kind: ReportKind): string {
  if (kind === "Major") return "End-of-term";
  return kind;
}

export function defaultReportTemplateName(className: string, kind: ReportKind): string {
  const label = className.trim() || "Classroom";
  return `${label} — ${defaultKindLabelInName(kind)}`;
}

export function defaultReportTemplateDescription(kind: ReportKind): string {
  if (kind === "Daily") return "Progress marked in the last day";
  if (kind === "Major") return "Progress and grades for a school term";
  return "Describe what happened — we'll draft the incident report";
}

/** Virtual template for the new-report type picker (one row per kind). */
export function buildBuiltinReportTemplate(kind: ReportKind): ReportTemplate {
  const meta = DEFAULT_KIND_META[kind];
  return {
    id: buildBuiltinReportTemplateId(kind),
    name: kind === "Major" ? "End-of-term" : kind,
    description: defaultReportTemplateDescription(kind),
    kind,
    sections: [
      "Practical Life",
      "Practical Life — Comments",
      ...(kind === "Major" ? TERM_FEEDBACK_FIELDS.map((field) => field.heading) : []),
    ],
    sectionMeta: {
      "Practical Life": { type: "progress_topic", topicId: "__preview__" },
      "Practical Life — Comments": { type: "text" },
      ...(kind === "Major"
        ? Object.fromEntries(
            TERM_FEEDBACK_FIELDS.map((field) => [field.heading, { type: "manual_text" as const }])
          )
        : {}),
    },
    logoUrl: null,
    iconTone: meta.iconTone,
  };
}

export const BUILTIN_REPORT_TEMPLATES: ReportTemplate[] = (
  ["Daily", "Major", "Incident"] as ReportKind[]
).map((kind) => buildBuiltinReportTemplate(kind));

export function defaultReportTemplateForClassroom(
  _classrooms: DefaultTemplateClassroom[],
  _classroomId: string | null | undefined,
  kind: ReportKind = "Daily"
): ReportTemplate {
  return buildBuiltinReportTemplate(kind);
}

export function withDefaultReportTemplates(
  templates: ReportTemplate[],
  _classrooms: DefaultTemplateClassroom[]
): ReportTemplate[] {
  const rest = templates.filter((t) => !isDefaultReportTemplateId(t.id));
  return [...BUILTIN_REPORT_TEMPLATES, ...rest];
}

/** @deprecated Use withDefaultReportTemplates */
export function withDefaultReportTemplate(
  templates: ReportTemplate[],
  className: string
): ReportTemplate[] {
  return withDefaultReportTemplates(templates, [{ id: "unknown", name: className }]);
}

export function topicCommentsHeading(topicName: string): string {
  return `${topicName} — Comments`;
}

export { isTopicCommentsHeading } from "@/lib/reports/default-classroom-report";

export function commentSectionGuidance(topicName: string): string {
  return `Write 1–2 warm paragraphs about ${topicName} for this child during the report period. Use progress marks and teacher notes from the read tools. Reference specific materials by token when you can. If nothing was captured for this area, say so in one honest sentence.`;
}

type ReportSection = {
  id: string;
  heading: string;
  paragraphs: { id: string; html: string }[];
};

type TopicDbRow = {
  id: string;
  name: string;
  sort_order: number;
  curriculum_subtopics: Array<{ id: string; name: string; sort_order: number }>;
};

type SubjectDbRow = {
  id: string;
  name: string;
  sort_order: number;
  curriculum_topics: TopicDbRow[];
};

type HistoryRow = {
  curriculum_subtopic_id: string;
  new_status: string | null;
  comment: string | null;
  changed_at: string;
};

const REPORTABLE_STATUSES = new Set<CurriculumStatus>(REPORTABLE_PROGRESS_STATUSES);

function sectionSlug(heading: string, i: number): string {
  return (
    heading
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || `section-${i}`
  );
}

/** Pull the classroom curriculum tree (subjects → topics → subtopics) in display order. */
async function loadClassroomSubjects(
  supabase: SupabaseClient,
  classroomId: string
): Promise<SubjectDbRow[]> {
  const { data: classroom, error: classroomError } = await supabase
    .from("classrooms")
    .select("curriculum_id")
    .eq("id", classroomId)
    .maybeSingle();
  if (classroomError) throw new Error(classroomError.message);
  const curriculumId = (classroom?.curriculum_id as string | null) ?? null;
  if (!curriculumId) return [];

  const { data, error } = await supabase
    .from("curriculum_subjects")
    .select(
      "id, name, sort_order, is_active, curriculum_topics(id, name, sort_order, is_active, curriculum_subtopics(id, name, sort_order, is_active))"
    )
    .eq("curriculum_id", curriculumId);
  if (error) throw new Error(error.message);

  return [...activeCurriculumTree((data ?? []) as unknown as SubjectDbRow[])]
    .sort((a, b) => ((a.sort_order as number) ?? 0) - ((b.sort_order as number) ?? 0))
    .map((subj) => ({
      id: subj.id as string,
      name: subj.name as string,
      sort_order: (subj.sort_order as number) ?? 0,
      curriculum_topics: [...((subj.curriculum_topics as TopicDbRow[]) ?? [])]
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((t) => ({
          ...t,
          curriculum_subtopics: [...(t.curriculum_subtopics ?? [])].sort(
            (a, b) => a.sort_order - b.sort_order
          ),
        })),
    }));
}

/** Daily views use the latest mark; term views retain the furthest level since the last clear. */
async function loadPeriodProgressBySubtopic(
  supabase: SupabaseClient,
  studentId: string,
  periodStart: string,
  periodEnd: string,
  exactWindow?: { start: string; end: string },
  furthest = false
): Promise<Map<string, { status: CurriculumStatus; comment: string | null }>> {
  const periodStartTime = exactWindow?.start ?? periodStart;
  const periodEndTime = exactWindow?.end ?? `${periodEnd}T23:59:59.999`;
  const rows: HistoryRow[] = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await supabase
      .from("student_progress_history")
      .select("curriculum_subtopic_id, new_status, comment, changed_at")
      .eq("student_id", studentId)
      .gte("changed_at", periodStartTime)
      .lte("changed_at", periodEndTime)
      .order("changed_at", { ascending: true })
      .order("id")
      .range(offset, offset + size - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as HistoryRow[];
    rows.push(...page);
    if (page.length < size) break;
  }

  const out = new Map<string, { status: CurriculumStatus; comment: string | null }>();
  for (const row of rows) {
    const status = row.new_status;
    if (!status) continue;
    if (!REPORTABLE_STATUSES.has(status as CurriculumStatus)) {
      out.delete(row.curriculum_subtopic_id);
      continue;
    }
    const comment = row.comment?.trim() || null;
    const previous = out.get(row.curriculum_subtopic_id);
    const schema = schemaForStatus(status as CurriculumStatus);
    const keepPrevious =
      furthest &&
      previous &&
      schema &&
      schemaForStatus(previous.status) === schema &&
      PROGRESS_LEVELS[schema].findIndex((level) => level.status === previous.status) <
        PROGRESS_LEVELS[schema].findIndex((level) => level.status === status);
    out.set(row.curriculum_subtopic_id, {
      status: keepPrevious ? previous.status : (status as CurriculumStatus),
      comment,
    });
  }
  return out;
}

function rowsForSubject(
  subject: SubjectDbRow,
  bySubtopic: Map<string, { status: CurriculumStatus; comment: string | null }>
): ProgressTopicRow[] {
  const rows: ProgressTopicRow[] = [];
  for (const topic of subject.curriculum_topics) {
    for (const st of topic.curriculum_subtopics) {
      const hit = bySubtopic.get(st.id);
      if (!hit || hit.status === "na") continue;
      rows.push({
        subtopicId: st.id,
        name: st.name,
        topicName: topic.name,
        status: hit.status as ProgressTopicRow["status"],
        comment: hit.comment,
      });
    }
  }
  return rows;
}

function rowsForTopic(
  topic: TopicDbRow,
  bySubtopic: Map<string, { status: CurriculumStatus; comment: string | null }>
): ProgressTopicRow[] {
  const rows: ProgressTopicRow[] = [];
  for (const st of topic.curriculum_subtopics) {
    const hit = bySubtopic.get(st.id);
    if (!hit || hit.status === "na") continue;
    rows.push({
      subtopicId: st.id,
      name: st.name,
      status: hit.status as ProgressTopicRow["status"],
      comment: hit.comment,
    });
  }
  return rows;
}

/** The special educational needs subject is marked on the progress page but reported on its own. */
export function isSenSubjectName(name: string): boolean {
  return /\bspecial educational needs\b/i.test(name) || /^\s*sen\s*$/i.test(name);
}

/** A child gets an SEN section only when they are in an SEN group or have SEN reports. */
export async function studentHasSenSupport(
  supabase: SupabaseClient,
  studentId: string
): Promise<boolean> {
  const today = new Date().toISOString().slice(0, 10);
  const [groups, reports] = await Promise.all([
    supabase.from("sen_report_group_members").select("left_on").eq("student_id", studentId),
    supabase.from("sen_daily_reports").select("id").eq("student_id", studentId).limit(1),
  ]);
  if (groups.error) throw new Error(groups.error.message);
  if (reports.error) throw new Error(reports.error.message);
  const activeGroup = ((groups.data ?? []) as Array<{ left_on: string | null }>).some(
    (row) => !row.left_on || row.left_on >= today
  );
  return activeGroup || (reports.data ?? []).length > 0;
}

/**
 * Marks SEN progress sections as their own block and moves them, with their
 * comments, after the curriculum subjects.
 */
export function separateSenSections(
  sections: ReportSection[],
  sectionMeta: SectionMeta
): { sections: ReportSection[]; sectionMeta: SectionMeta } {
  const meta = { ...sectionMeta };
  const sen: ReportSection[] = [];
  const rest: ReportSection[] = [];
  for (let i = 0; i < sections.length; i++) {
    const section = sections[i];
    const entry = meta[section.heading];
    if (entry?.type === "progress_topic" && isSenSubjectName(section.heading)) {
      meta[section.heading] = { ...entry, sen: true };
      sen.push(section);
      const next = sections[i + 1];
      if (next && isCommentsHeading(next.heading)) {
        sen.push(next);
        i++;
      }
      continue;
    }
    rest.push(section);
  }
  if (!sen.length) return { sections, sectionMeta };
  let lastSubject = -1;
  rest.forEach((section, index) => {
    if (meta[section.heading]?.type === "progress_topic") {
      lastSubject = index;
      if (isCommentsHeading(rest[index + 1]?.heading ?? "")) lastSubject = index + 1;
    }
  });
  const at = lastSubject + 1;
  return { sections: [...rest.slice(0, at), ...sen, ...rest.slice(at)], sectionMeta: meta };
}

export type DefaultTemplateBuildResult = {
  sections: ReportSection[];
  sectionMeta: SectionMeta;
  sectionGuidance: Record<string, string>;
  reportingPeriod: ReportingPeriod;
};

/**
 * Build report sections for the classroom default report template.
 * Grid sections are filled from progress history; comment sections start empty
 * for the drafting agent.
 */
export async function buildDefaultReportSections(
  supabase: SupabaseClient,
  args: {
    classroomId: string;
    studentId: string;
    periodStart: string;
    periodEnd: string;
    reportingPeriod?: ReportingPeriod;
    /** Exact instants for date-based experiences whose day is not UTC. */
    exactWindow?: { start: string; end: string };
  }
): Promise<DefaultTemplateBuildResult> {
  const reportingPeriod = args.reportingPeriod ?? "daily";
  const [subjects, bySubtopic] = await Promise.all([
    loadClassroomSubjects(supabase, args.classroomId),
    loadPeriodProgressBySubtopic(
      supabase,
      args.studentId,
      args.periodStart,
      args.periodEnd,
      args.exactWindow,
      reportingPeriod === "end_of_term"
    ),
  ]);
  const senSupport = subjects.some((s) => isSenSubjectName(s.name))
    ? await studentHasSenSupport(supabase, args.studentId)
    : false;

  const sections: ReportSection[] = [];
  const sectionMeta: SectionMeta = {};
  const sectionGuidance: Record<string, string> = {};
  let idx = 0;

  // SEN comes last and only for children receiving SEN support.
  const subjectsWithActivity = [
    ...subjects.filter((s) => !isSenSubjectName(s.name)),
    ...(senSupport ? subjects.filter((s) => isSenSubjectName(s.name)) : []),
  ].filter((s) => rowsForSubject(s, bySubtopic).length > 0);

  if (subjectsWithActivity.length === 0) {
    const heading = "Curriculum progress";
    const slug = sectionSlug(heading, idx);
    sectionMeta[heading] = { type: "progress_topic", topicId: "__none__" };
    sections.push({
      id: `s-${idx}-${slug}`,
      heading,
      paragraphs: [{ id: `p-${idx}-1`, html: encodeProgressTopic([]) }],
    });
    idx++;
  } else {
    for (const subject of subjectsWithActivity) {
      const gridHeading = subject.name;
      const gridSlug = sectionSlug(gridHeading, idx);
      const rows = rowsForSubject(subject, bySubtopic);
      sectionMeta[gridHeading] = isSenSubjectName(subject.name)
        ? { type: "progress_topic", topicId: subject.id, sen: true }
        : { type: "progress_topic", topicId: subject.id };
      sections.push({
        id: `s-${idx}-${gridSlug}`,
        heading: gridHeading,
        paragraphs: [{ id: `p-${idx}-1`, html: encodeProgressTopic(rows) }],
      });
      idx++;

      // Daily reports share the teacher's progress marks and notes directly.
      // Narrative comments remain available for longer reporting periods.
      if (reportingPeriod !== "daily") {
        const commentsHeading = topicCommentsHeading(subject.name);
        const commentsSlug = sectionSlug(commentsHeading, idx);
        sectionGuidance[commentsHeading] = commentSectionGuidance(subject.name);
        sections.push({
          id: `s-${idx}-${commentsSlug}`,
          heading: commentsHeading,
          paragraphs: [{ id: `p-${idx}-1`, html: "" }],
        });
        idx++;
      }
    }
  }

  return {
    sections,
    sectionMeta,
    sectionGuidance,
    reportingPeriod,
  };
}

/** Re-query progress history and refresh grid section paragraphs in-place. */
export async function refreshDefaultTemplateProgressSections(
  supabase: SupabaseClient,
  args: {
    classroomId: string;
    studentId: string;
    periodStart: string;
    periodEnd: string;
    sections: ReportSection[];
    sectionMeta: SectionMeta;
    reportingPeriod?: ReportingPeriod;
  }
): Promise<ReportSection[]> {
  const subjects = await loadClassroomSubjects(supabase, args.classroomId);
  const senSupport = subjects.some((s) => isSenSubjectName(s.name))
    ? await studentHasSenSupport(supabase, args.studentId)
    : false;
  const subjectById = new Map(subjects.map((s) => [s.id, s] as const));
  const bySubtopic = await loadPeriodProgressBySubtopic(
    supabase,
    args.studentId,
    args.periodStart,
    args.periodEnd,
    undefined,
    args.reportingPeriod === "end_of_term"
  );

  return args.sections.map((section) => {
    const meta = args.sectionMeta[section.heading] as SectionMetaEntry | undefined;
    if (meta?.type !== "progress_topic") return section;
    if (meta.topicId === "__none__") {
      return {
        ...section,
        paragraphs: section.paragraphs.map((p, i) =>
          i === 0 ? { ...p, html: encodeProgressTopic([]) } : p
        ),
      };
    }
    const subject = subjectById.get(meta.topicId);
    if (!subject) {
      // Legacy: section keyed to a topic id instead of subject
      const topics = subjects.flatMap((s) => s.curriculum_topics);
      const topic = topics.find((t) => t.id === meta.topicId);
      if (!topic) return section;
      const rows = rowsForTopic(topic, bySubtopic);
      return {
        ...section,
        paragraphs: section.paragraphs.map((p, i) =>
          i === 0 ? { ...p, html: encodeProgressTopic(rows) } : p
        ),
      };
    }
    // Marks on the SEN subject stay off the report of a child without SEN support.
    const rows =
      isSenSubjectName(subject.name) && !senSupport ? [] : rowsForSubject(subject, bySubtopic);
    return {
      ...section,
      paragraphs: section.paragraphs.map((p, i) =>
        i === 0 ? { ...p, html: encodeProgressTopic(rows) } : p
      ),
    };
  });
}

/**
 * The class's SEN subject and this child's SEN rows for the window, or null
 * when the class has no SEN subject or the child has no SEN support.
 */
export async function senProgressForChild(
  supabase: SupabaseClient,
  args: {
    classroomId: string;
    studentId: string;
    periodStart: string;
    periodEnd: string;
    reportingPeriod?: ReportingPeriod;
  }
): Promise<{ subject: SubjectDbRow; rows: ProgressTopicRow[] } | null> {
  const subjects = await loadClassroomSubjects(supabase, args.classroomId);
  const subject = subjects.find((s) => isSenSubjectName(s.name));
  if (!subject) return null;
  if (!(await studentHasSenSupport(supabase, args.studentId))) return null;
  const bySubtopic = await loadPeriodProgressBySubtopic(
    supabase,
    args.studentId,
    args.periodStart,
    args.periodEnd,
    undefined,
    args.reportingPeriod === "end_of_term"
  );
  return { subject, rows: rowsForSubject(subject, bySubtopic) };
}

/**
 * Adds the SEN section (and its comments) to a report built before the child
 * had SEN marks. It goes after the last progress subject.
 */
export function withSenSection(
  sections: ReportSection[],
  sectionMeta: SectionMeta,
  sen: { subject: SubjectDbRow; rows: ProgressTopicRow[] },
  reportingPeriod: ReportingPeriod
): { sections: ReportSection[]; sectionMeta: SectionMeta } | null {
  if (!sen.rows.length) return null;
  const has = sections.some((section) => {
    const meta = sectionMeta[section.heading];
    return (
      section.heading === sen.subject.name ||
      (meta?.type === "progress_topic" && meta.topicId === sen.subject.id)
    );
  });
  if (has) return null;
  const meta: SectionMeta = {
    ...sectionMeta,
    [sen.subject.name]: { type: "progress_topic", topicId: sen.subject.id, sen: true },
  };
  const added: ReportSection[] = [
    {
      id: `s-90-${sectionSlug(sen.subject.name, 90)}`,
      heading: sen.subject.name,
      paragraphs: [{ id: "p-90-1", html: encodeProgressTopic(sen.rows) }],
    },
  ];
  if (reportingPeriod !== "daily") {
    const commentsHeading = topicCommentsHeading(sen.subject.name);
    added.push({
      id: `s-91-${sectionSlug(commentsHeading, 91)}`,
      heading: commentsHeading,
      paragraphs: [{ id: "p-91-1", html: "" }],
    });
  }
  let at = -1;
  sections.forEach((section, i) => {
    if (
      sectionMeta[section.heading]?.type === "progress_topic" ||
      isCommentsHeading(section.heading)
    )
      at = i;
  });
  const insertAt = at >= 0 ? at + 1 : sections.length;
  return {
    sections: [...sections.slice(0, insertAt), ...added, ...sections.slice(insertAt)],
    sectionMeta: meta,
  };
}
