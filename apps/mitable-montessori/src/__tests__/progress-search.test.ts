import { describe, expect, it } from "vitest";
import {
  buildCurriculumSearchIndex,
  filterCurriculumForSearch,
  normalizeSearchText,
  searchCurriculumIndex,
} from "@/lib/progress/search";
import type {
  ClassroomProgressSubject,
  ClassroomProgressSubtopic,
  ClassroomProgressTopic,
} from "@/lib/queries/classroom-progress";

const subjects: ClassroomProgressSubject[] = [
  { id: "subj-prac", name: "Practical Life", sortOrder: 1 },
  { id: "subj-sens", name: "Sensorial", sortOrder: 2 },
  { id: "subj-math", name: "Mathematics", sortOrder: 3 },
  { id: "subj-lang", name: "Language", sortOrder: 4 },
];

const topics: ClassroomProgressTopic[] = [
  {
    id: "t-pour",
    name: "Pouring & Transfer",
    subjectId: "subj-prac",
    sortOrder: 1,
    markingSchema: "ipm",
  },
  {
    id: "t-visual",
    name: "Visual Sense — Dimension",
    subjectId: "subj-sens",
    sortOrder: 1,
    markingSchema: "ipm",
  },
  {
    id: "t-photos",
    name: "Photographs/Illustrations of building using Montessori materials",
    subjectId: "subj-sens",
    sortOrder: 2,
    markingSchema: "ipm",
  },
  { id: "t-num", name: "Numbers 1–10", subjectId: "subj-math", sortOrder: 1, markingSchema: "ipm" },
  {
    id: "t-phonics",
    name: "Phonics & Pre-writing",
    subjectId: "subj-lang",
    sortOrder: 1,
    markingSchema: "five_level",
  },
];

const subtopics: ClassroomProgressSubtopic[] = [
  { id: "st-dry-pour", name: "Grain to Grain", topicId: "t-pour", sortOrder: 1 },
  { id: "st-sponge", name: "Sponge Water Transfer", topicId: "t-pour", sortOrder: 2 },
  { id: "st-pink-std", name: "Pink Tower", topicId: "t-visual", sortOrder: 1 },
  {
    id: "st-binomial",
    name: "Binomial Cube",
    topicId: "t-visual",
    sortOrder: 2,
    aliases: ["Algebraic Cube", "Cube of Two"],
  },
  { id: "st-pink-photo", name: "Pink Tower", topicId: "t-photos", sortOrder: 1 },
  { id: "st-brown-photo", name: "Brown Stair", topicId: "t-photos", sortOrder: 2 },
  {
    id: "st-rods",
    name: "Red and Blue Rods",
    topicId: "t-num",
    sortOrder: 1,
    aliases: ["Number Rods", "Numerical Rods"],
  },
  { id: "st-cvc", name: "C.V.C. Word Building", topicId: "t-phonics", sortOrder: 1 },
  { id: "st-name", name: "Child’s Own Name & Café Cards", topicId: "t-phonics", sortOrder: 2 },
];

describe("progress curriculum search", () => {
  it("returns inactive state and full totals when query is empty or whitespace", () => {
    const res = filterCurriculumForSearch({ subjects, topics, subtopics, query: "   " });
    expect(res.isSearching).toBe(false);
    expect(res.totalMatchingSubtopics).toBe(subtopics.length);
    expect(res.totalMatchingTopics).toBe(topics.length);
    expect(res.totalMatchingSubjects).toBe(subjects.length);
    expect(res.subtopicCountBySubjectId.get("subj-sens")).toBe(4);
    expect(res.subtopicCountByTopicId.get("t-visual")).toBe(2);
  });

  it("matches case-insensitively across subject, topic, and subtopic names", () => {
    // Subject match surfaces every subtopic in that subject
    const bySubject = filterCurriculumForSearch({
      subjects,
      topics,
      subtopics,
      query: "PRACTICAL",
    });
    expect(bySubject.matchingSubtopics.map((s) => s.id)).toEqual(["st-dry-pour", "st-sponge"]);
    expect(Array.from(bySubject.matchingSubjectIds)).toEqual(["subj-prac"]);

    // Topic match surfaces subtopics whose own name lacks the topic word ("Grain to Grain" under "Pouring")
    const byTopic = filterCurriculumForSearch({ subjects, topics, subtopics, query: "pouring" });
    expect(byTopic.matchingSubtopics.map((s) => s.id)).toEqual(["st-dry-pour", "st-sponge"]);

    // Duplicate subtopic names across two topics both surface in curriculum order
    const bySubtopic = filterCurriculumForSearch({
      subjects,
      topics,
      subtopics,
      query: "pink tower",
    });
    expect(bySubtopic.matchingSubtopics.map((s) => s.id)).toEqual(["st-pink-std", "st-pink-photo"]);
    expect(bySubtopic.totalMatchingTopics).toBe(2);
    expect(bySubtopic.totalMatchingSubjects).toBe(1);
  });

  it("supports multi-word cross-level disambiguation (e.g. Photographs + Pink Tower)", () => {
    const res = filterCurriculumForSearch({
      subjects,
      topics,
      subtopics,
      query: "photographs pink",
    });
    expect(res.matchingSubtopics.map((s) => s.id)).toEqual(["st-pink-photo"]);
    expect(Array.from(res.matchingTopicIds)).toEqual(["t-photos"]);
  });

  it("matches subtopic aliases and attributes the matched alias only when needed", () => {
    const aliasHit = filterCurriculumForSearch({
      subjects,
      topics,
      subtopics,
      query: "algebraic",
    });
    expect(aliasHit.matchingSubtopics.map((s) => s.id)).toEqual(["st-binomial"]);
    expect(aliasHit.matchedAliasBySubtopicId.get("st-binomial")).toBe("Algebraic Cube");

    // Direct name match should not show redundant alias attribution
    const directHit = filterCurriculumForSearch({
      subjects,
      topics,
      subtopics,
      query: "binomial",
    });
    expect(directHit.matchingSubtopics.map((s) => s.id)).toEqual(["st-binomial"]);
    expect(directHit.matchedAliasBySubtopicId.has("st-binomial")).toBe(false);

    // Cross-hierarchy subject + alias ("math numerical")
    const crossAlias = filterCurriculumForSearch({
      subjects,
      topics,
      subtopics,
      query: "math numerical",
    });
    expect(crossAlias.matchingSubtopics.map((s) => s.id)).toEqual(["st-rods"]);
    expect(crossAlias.matchedAliasBySubtopicId.get("st-rods")).toBe("Numerical Rods");
  });

  it("handles slashes, hyphens, abbreviations, apostrophes, diacritics, and non-matching punctuation", () => {
    expect(normalizeSearchText("Café Pre-Writing")).toBe("cafe pre-writing");

    expect(
      filterCurriculumForSearch({
        subjects,
        topics,
        subtopics,
        query: "photographs/illustrations brown",
      }).matchingSubtopics.map((s) => s.id)
    ).toEqual(["st-brown-photo"]);

    expect(
      filterCurriculumForSearch({
        subjects,
        topics,
        subtopics,
        query: "cvc",
      }).matchingSubtopics.map((s) => s.id)
    ).toEqual(["st-cvc"]);

    expect(
      filterCurriculumForSearch({
        subjects,
        topics,
        subtopics,
        query: "childs cafe",
      }).matchingSubtopics.map((s) => s.id)
    ).toEqual(["st-name"]);

    // Pure punctuation that matches nothing stays active with 0 matches
    const punct = filterCurriculumForSearch({ subjects, topics, subtopics, query: "???" });
    expect(punct.isSearching).toBe(true);
    expect(punct.totalMatchingSubtopics).toBe(0);
  });

  it("indexes and searches a packed 660-subtopic Montessori curriculum quickly", () => {
    const bigSubjects: ClassroomProgressSubject[] = Array.from({ length: 6 }, (_, si) => ({
      id: `s-${si}`,
      name: `Subject ${si}`,
      sortOrder: si,
    }));
    const bigTopics: ClassroomProgressTopic[] = [];
    const bigSubtopics: ClassroomProgressSubtopic[] = [];
    for (let si = 0; si < 6; si++) {
      for (let ti = 0; ti < 11; ti++) {
        const topicId = `t-${si}-${ti}`;
        bigTopics.push({
          id: topicId,
          name: `Topic ${si}-${ti}`,
          subjectId: `s-${si}`,
          sortOrder: ti,
          markingSchema: "ipm",
        });
        for (let subi = 0; subi < 10; subi++) {
          bigSubtopics.push({
            id: `st-${si}-${ti}-${subi}`,
            name:
              si === 4 && ti === 9 && subi === 7
                ? "Golden Bead Stamp Game"
                : `Material ${si}-${ti}-${subi}`,
            topicId,
            sortOrder: subi,
          });
        }
      }
    }
    expect(bigSubtopics.length).toBe(660);
    const index = buildCurriculumSearchIndex(bigSubjects, bigTopics, bigSubtopics);
    const start = performance.now();
    const res = searchCurriculumIndex(index, "stamp bead");
    const elapsedMs = performance.now() - start;
    expect(res.matchingSubtopics.map((s) => s.id)).toEqual(["st-4-9-7"]);
    expect(elapsedMs).toBeLessThan(50);
  });
});
