import type {
  ClassroomProgressSubject,
  ClassroomProgressSubtopic,
  ClassroomProgressTopic,
} from "@/lib/queries/classroom-progress";

type SearchableForms = {
  folded: string;
  spaced: string;
  compact: string;
};

type IndexedSubtopicEntry = {
  subtopic: ClassroomProgressSubtopic;
  topicId: string;
  subjectId: string;
  baseForms: SearchableForms;
  fullForms: SearchableForms;
  aliasEntries: Array<{
    raw: string;
    withBaseForms: SearchableForms;
    ownForms: SearchableForms;
  }>;
};

export type CurriculumSearchIndex = {
  orderedSubjects: ClassroomProgressSubject[];
  orderedTopics: ClassroomProgressTopic[];
  orderedSubtopics: ClassroomProgressSubtopic[];
  entries: IndexedSubtopicEntry[];
  subjectById: Map<string, ClassroomProgressSubject>;
  topicById: Map<string, ClassroomProgressTopic>;
  totalSubtopicsByTopicId: Map<string, number>;
  totalSubtopicsBySubjectId: Map<string, number>;
};

export type CurriculumSearchResult = {
  isSearching: boolean;
  normalizedQuery: string;
  matchingSubtopics: ClassroomProgressSubtopic[];
  matchingSubtopicsByTopicId: Map<string, ClassroomProgressSubtopic[]>;
  matchedAliasBySubtopicId: Map<string, string>;
  matchingTopicIds: Set<string>;
  matchingSubjectIds: Set<string>;
  subtopicCountByTopicId: Map<string, number>;
  subtopicCountBySubjectId: Map<string, number>;
  totalMatchingSubtopics: number;
  totalMatchingTopics: number;
  totalMatchingSubjects: number;
};

export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function buildSearchableForms(parts: string[]): SearchableForms {
  const folded = parts.map(normalizeSearchText).join(" ");
  const spaced = folded.replace(/[^a-z0-9]+/g, " ").trim();
  const compact = folded
    .replace(/['\u2019.]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return { folded, spaced, compact };
}

function tokenMatchesForms(rawToken: string, forms: SearchableForms): boolean {
  const collapsed = rawToken.replace(/['\u2019.]/g, "");
  const alnumParts = collapsed.split(/[^a-z0-9]+/).filter(Boolean);
  if (alnumParts.length === 0) {
    return forms.folded.includes(rawToken);
  }
  return alnumParts.every((part) => forms.spaced.includes(part) || forms.compact.includes(part));
}

function allTokensMatchForms(rawTokens: string[], forms: SearchableForms): boolean {
  return rawTokens.every((token) => tokenMatchesForms(token, forms));
}

export function buildCurriculumSearchIndex(
  subjects: ClassroomProgressSubject[],
  topics: ClassroomProgressTopic[],
  subtopics: ClassroomProgressSubtopic[]
): CurriculumSearchIndex {
  const orderedSubjects = [...subjects].sort((a, b) => a.sortOrder - b.sortOrder);
  const subjectOrder = new Map(orderedSubjects.map((s, idx) => [s.id, idx] as const));
  const subjectById = new Map(orderedSubjects.map((s) => [s.id, s] as const));

  const orderedTopics = [...topics].sort((a, b) => {
    const sa = subjectOrder.get(a.subjectId) ?? Number.MAX_SAFE_INTEGER;
    const sb = subjectOrder.get(b.subjectId) ?? Number.MAX_SAFE_INTEGER;
    if (sa !== sb) return sa - sb;
    return a.sortOrder - b.sortOrder;
  });
  const topicOrder = new Map(orderedTopics.map((t, idx) => [t.id, idx] as const));
  const topicById = new Map(orderedTopics.map((t) => [t.id, t] as const));

  const orderedSubtopics = [...subtopics].sort((a, b) => {
    const ta = topicOrder.get(a.topicId) ?? Number.MAX_SAFE_INTEGER;
    const tb = topicOrder.get(b.topicId) ?? Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    return a.sortOrder - b.sortOrder;
  });

  const totalSubtopicsByTopicId = new Map<string, number>();
  const totalSubtopicsBySubjectId = new Map<string, number>();
  for (const s of orderedSubjects) totalSubtopicsBySubjectId.set(s.id, 0);
  for (const t of orderedTopics) totalSubtopicsByTopicId.set(t.id, 0);

  const entries: IndexedSubtopicEntry[] = [];
  for (const subtopic of orderedSubtopics) {
    const topic = topicById.get(subtopic.topicId);
    if (!topic) continue;
    const subject = subjectById.get(topic.subjectId);
    const subjectId = topic.subjectId;
    const baseParts = [subject?.name ?? "", topic.name, subtopic.name];
    const aliases = (subtopic.aliases ?? []).map((a) => a.trim()).filter(Boolean);
    const baseForms = buildSearchableForms(baseParts);
    const fullForms =
      aliases.length > 0 ? buildSearchableForms([...baseParts, ...aliases]) : baseForms;
    const aliasEntries = aliases.map((raw) => ({
      raw,
      withBaseForms: buildSearchableForms([...baseParts, raw]),
      ownForms: buildSearchableForms([raw]),
    }));

    entries.push({
      subtopic,
      topicId: topic.id,
      subjectId,
      baseForms,
      fullForms,
      aliasEntries,
    });

    totalSubtopicsByTopicId.set(topic.id, (totalSubtopicsByTopicId.get(topic.id) ?? 0) + 1);
    totalSubtopicsBySubjectId.set(subjectId, (totalSubtopicsBySubjectId.get(subjectId) ?? 0) + 1);
  }

  return {
    orderedSubjects,
    orderedTopics,
    orderedSubtopics,
    entries,
    subjectById,
    topicById,
    totalSubtopicsByTopicId,
    totalSubtopicsBySubjectId,
  };
}

export function searchCurriculumIndex(
  index: CurriculumSearchIndex,
  rawQuery: string
): CurriculumSearchResult {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    const matchingSubtopicsByTopicId = new Map<string, ClassroomProgressSubtopic[]>();
    for (const entry of index.entries) {
      const list = matchingSubtopicsByTopicId.get(entry.topicId) ?? [];
      list.push(entry.subtopic);
      matchingSubtopicsByTopicId.set(entry.topicId, list);
    }
    return {
      isSearching: false,
      normalizedQuery: "",
      matchingSubtopics: index.entries.map((e) => e.subtopic),
      matchingSubtopicsByTopicId,
      matchedAliasBySubtopicId: new Map(),
      matchingTopicIds: new Set(index.orderedTopics.map((t) => t.id)),
      matchingSubjectIds: new Set(index.orderedSubjects.map((s) => s.id)),
      subtopicCountByTopicId: new Map(index.totalSubtopicsByTopicId),
      subtopicCountBySubjectId: new Map(index.totalSubtopicsBySubjectId),
      totalMatchingSubtopics: index.entries.length,
      totalMatchingTopics: index.orderedTopics.length,
      totalMatchingSubjects: index.orderedSubjects.length,
    };
  }

  const normalizedQuery = normalizeSearchText(trimmed);
  const rawTokens = normalizedQuery.split(/\s+/).filter(Boolean);

  const matchingSubtopics: ClassroomProgressSubtopic[] = [];
  const matchingSubtopicsByTopicId = new Map<string, ClassroomProgressSubtopic[]>();
  const matchedAliasBySubtopicId = new Map<string, string>();
  const matchingTopicIds = new Set<string>();
  const matchingSubjectIds = new Set<string>();
  const subtopicCountByTopicId = new Map<string, number>();
  const subtopicCountBySubjectId = new Map<string, number>();

  for (const s of index.orderedSubjects) subtopicCountBySubjectId.set(s.id, 0);
  for (const t of index.orderedTopics) subtopicCountByTopicId.set(t.id, 0);

  for (const entry of index.entries) {
    if (!allTokensMatchForms(rawTokens, entry.fullForms)) continue;

    matchingSubtopics.push(entry.subtopic);
    const list = matchingSubtopicsByTopicId.get(entry.topicId) ?? [];
    list.push(entry.subtopic);
    matchingSubtopicsByTopicId.set(entry.topicId, list);

    matchingTopicIds.add(entry.topicId);
    matchingSubjectIds.add(entry.subjectId);
    subtopicCountByTopicId.set(entry.topicId, (subtopicCountByTopicId.get(entry.topicId) ?? 0) + 1);
    subtopicCountBySubjectId.set(
      entry.subjectId,
      (subtopicCountBySubjectId.get(subjectIdFor(entry)) ?? 0) + 1
    );

    if (entry.aliasEntries.length > 0 && !allTokensMatchForms(rawTokens, entry.baseForms)) {
      const singleAliasHit = entry.aliasEntries.find((alias) =>
        allTokensMatchForms(rawTokens, alias.withBaseForms)
      );
      const fallbackAliasHit =
        singleAliasHit ??
        entry.aliasEntries.find((alias) =>
          rawTokens.some(
            (token) =>
              !tokenMatchesForms(token, entry.baseForms) && tokenMatchesForms(token, alias.ownForms)
          )
        );
      if (fallbackAliasHit) {
        matchedAliasBySubtopicId.set(entry.subtopic.id, fallbackAliasHit.raw);
      }
    }
  }

  return {
    isSearching: true,
    normalizedQuery,
    matchingSubtopics,
    matchingSubtopicsByTopicId,
    matchedAliasBySubtopicId,
    matchingTopicIds,
    matchingSubjectIds,
    subtopicCountByTopicId,
    subtopicCountBySubjectId,
    totalMatchingSubtopics: matchingSubtopics.length,
    totalMatchingTopics: matchingTopicIds.size,
    totalMatchingSubjects: matchingSubjectIds.size,
  };
}

function subjectIdFor(entry: IndexedSubtopicEntry): string {
  return entry.subjectId;
}

export function filterCurriculumForSearch(params: {
  subjects: ClassroomProgressSubject[];
  topics: ClassroomProgressTopic[];
  subtopics: ClassroomProgressSubtopic[];
  query: string;
}): CurriculumSearchResult {
  const index = buildCurriculumSearchIndex(params.subjects, params.topics, params.subtopics);
  return searchCurriculumIndex(index, params.query);
}
