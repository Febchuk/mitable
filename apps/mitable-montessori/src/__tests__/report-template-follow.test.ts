import { describe, expect, it } from "vitest";
import type { SectionMeta } from "@/lib/report-templates/sections";
import { alignSectionsWithTemplate, rewriteReportsToTemplate } from "@/lib/reports/template-layout";
import { isSenSubjectName, separateSenSections } from "@/lib/reports/default-template";
import { encodeProgressTopic } from "@/lib/reports/progress-topic-payload";
import { buildReportPdfBlocks } from "@/lib/pdf/sections-to-pdf-sections";
import { findClassroomReportTemplate } from "@/lib/reports/configured-template";

const INCIDENTS = "Incident reports — term highlights";
const grid = encodeProgressTopic([
  { subtopicId: "a", name: "Counting", status: "mastered", comment: null, topicName: "Numbers" },
]);
const s = (id: string, heading: string, html = "") => ({
  id,
  heading,
  paragraphs: [{ id: `${id}-v`, html }],
});

describe("unsent reports follow their template", () => {
  const template = {
    sections: ["Curriculum progress", "Skills report", "Teacher's comment", "Director's comment"],
    section_meta: {
      "Curriculum progress": { type: "progress_summary" },
      "Skills report": { type: "term_skills" },
      "Teacher's comment": { type: "manual_text" },
      "Director's comment": { type: "director_comment" },
    } as SectionMeta,
    section_guidance: {},
  };
  const meta: SectionMeta = {
    Math: { type: "progress_topic", topicId: "m" },
    [INCIDENTS]: { type: "term_history", reportType: "incident" },
    "Specials report": { type: "manual_text" },
    "Teacher's comment": { type: "manual_text" },
    "Director's comment": { type: "director_comment" },
    Attendance: { type: "manual_text" },
  };

  it("drops sections the template no longer has, keeping written text and code-managed ones", () => {
    const aligned = alignSectionsWithTemplate(
      {
        sections: [
          s("s-attendance-t1", "Attendance", "Present: 50 days"),
          s("s-0-math", "Math", grid),
          s("template-2", "Teacher's comment", "Lovely term."),
          s("template-3", "Specials report", "Enjoyed music."),
          s("template-4", "Director's comment"),
          s("template-5", INCIDENTS, "<p>Bumped knee.</p>"),
          s("s-k3j2x9a", "Extra notes", ""),
        ],
        section_meta: meta,
      },
      template
    )!;
    const headings = aligned.sections.map((x) => x.heading);
    expect(headings).not.toContain(INCIDENTS);
    expect(headings).toContain("Specials report"); // a teacher wrote in it
    expect(headings).toContain("Attendance");
    expect(headings).toContain("Extra notes"); // added by a teacher
    expect(headings).toContain("Math");
    expect(aligned.section_meta[INCIDENTS]).toBeUndefined();
  });

  it("removes an empty section the template dropped", () => {
    const aligned = alignSectionsWithTemplate(
      {
        sections: [s("template-3", "Specials report", ""), s("template-2", "Teacher's comment")],
        section_meta: meta,
      },
      template
    )!;
    expect(aligned.sections.map((x) => x.heading)).not.toContain("Specials report");
  });

  it("adds sections the template gained, in template order", () => {
    const aligned = alignSectionsWithTemplate(
      {
        sections: [s("s-0-math", "Math", grid), s("template-4", "Director's comment")],
        section_meta: meta,
      },
      template,
      { add: "all" }
    )!;
    expect(aligned.sections.map((x) => x.heading)).toEqual([
      "Math",
      "Skills report",
      "Teacher's comment",
      "Director's comment",
    ]);
    expect(aligned.section_meta["Skills report"]).toEqual({ type: "term_skills" });
  });

  it("does not bring back a template section someone deleted when the report is read", () => {
    expect(
      alignSectionsWithTemplate(
        {
          sections: [s("s-0-math", "Math", grid), s("template-4", "Director's comment")],
          section_meta: meta,
        },
        template
      )
    ).toBeNull();
  });

  it("adds only the sections a template edit gained", () => {
    const aligned = alignSectionsWithTemplate(
      {
        sections: [s("s-0-math", "Math", grid), s("template-4", "Director's comment")],
        section_meta: meta,
      },
      template,
      { add: new Set(["Skills report"]) }
    )!;
    expect(aligned.sections.map((x) => x.heading)).toEqual([
      "Math",
      "Skills report",
      "Director's comment",
    ]);
  });

  it("leaves only the template's sections on a full rewrite, written ones included", () => {
    const aligned = alignSectionsWithTemplate(
      {
        sections: [
          s("s-attendance-t1", "Attendance", "Present: 50 days"),
          s("s-0-math", "Math", grid),
          s("template-3", "Specials report", "Enjoyed music."),
          s("template-5", INCIDENTS, "<p>Bumped knee.</p>"),
          s("s-k3j2x9a", "Extra notes", "Teacher added this"),
        ],
        section_meta: meta,
      },
      { ...template, sections: ["Teacher's comment"] },
      { add: "all" }
    )!;
    expect(aligned.sections.map((x) => x.heading)).toEqual([
      "Attendance",
      "Extra notes",
      "Teacher's comment",
    ]);
    expect(aligned.dropped.map((x) => x.heading).sort()).toEqual(
      [INCIDENTS, "Math", "Specials report"].sort()
    );
  });

  it("changes nothing when the report already matches", () => {
    expect(
      alignSectionsWithTemplate(
        {
          sections: [
            s("s-0-math", "Math", grid),
            s("template-1", "Skills report", "x"),
            s("template-2", "Teacher's comment"),
            s("template-3", "Director's comment"),
          ],
          section_meta: meta,
        },
        template
      )
    ).toBeNull();
  });
});

describe("rewriting a class's unsent reports", () => {
  it("saves the template layout, keeps a copy of what it took out and moves the report", async () => {
    const updates: Array<Record<string, unknown>> = [];
    const backups: unknown[] = [];
    const report = {
      id: "r1",
      status: "draft",
      updated_at: "2026-12-18T10:00:00Z",
      term_id: null,
      template_id: null,
      sections: [s("s-0-math", "Math", grid), s("template-5", INCIDENTS, "<p>Bumped knee.</p>")],
      section_meta: {
        Math: { type: "progress_topic", topicId: "m" },
        [INCIDENTS]: { type: "term_history", reportType: "incident" },
      } as SectionMeta,
    };
    const chain = () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "neq", "order"]) q[m] = () => q;
      q.range = async () => ({ data: [report], error: null });
      q.insert = async (rows: unknown[]) => {
        backups.push(...rows);
        return { error: null };
      };
      q.update = (patch: Record<string, unknown>) => {
        updates.push(patch);
        const u: Record<string, unknown> = {};
        u.eq = () => u;
        u.then = (resolve: (v: unknown) => void) => resolve({ error: null });
        return u;
      };
      return q;
    };
    const db = { from: () => chain() } as never;
    const result = await rewriteReportsToTemplate(db, {
      templateId: "t-new",
      template: {
        sections: ["Curriculum progress", "Teacher's comment"],
        section_meta: {
          "Curriculum progress": { type: "progress_summary" },
          "Teacher's comment": { type: "manual_text" },
        } as SectionMeta,
        section_guidance: {},
      },
      actorUserId: "admin",
      reason: "classroom_template_set",
      add: "all",
      where: { classroomId: "room", reportType: "major" },
      schoolId: "sch",
      moveTo: true,
    });
    expect(result).toEqual({ reportsUpdated: 1, sectionsRemoved: 1 });
    expect(updates[0].template_id).toBe("t-new");
    expect((updates[0].sections as Array<{ heading: string }>).map((x) => x.heading)).toEqual([
      "Math",
      "Teacher's comment",
    ]);
    expect(backups).toHaveLength(1);
  });
});

describe("data sections added by a rewrite", () => {
  it("fills a speech curriculum section with the child's targets", async () => {
    const updates: Array<Record<string, unknown>> = [];
    const report = {
      id: "r2",
      status: "draft",
      updated_at: null,
      term_id: null,
      template_id: "t-old",
      report_type: "daily",
      student_id: "kid",
      classroom_id: "room",
      period_start: null,
      period_end: null,
      reporting_period: null,
      sections: [s("template-0", "Teacher's comment", "Hi")],
      section_meta: { "Teacher's comment": { type: "manual_text" } } as SectionMeta,
    };
    const db = {
      from: (table: string) => {
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "neq", "is"]) q[m] = () => q;
        q.order = () =>
          table === "speech_targets"
            ? Promise.resolve({ data: [{ label: "Says /s/ sounds" }], error: null })
            : q;
        q.range = async () => ({ data: [report], error: null });
        q.insert = async () => ({ error: null });
        q.update = (patch: Record<string, unknown>) => {
          updates.push(patch);
          const u: Record<string, unknown> = {};
          u.eq = () => u;
          u.then = (resolve: (v: unknown) => void) => resolve({ error: null });
          return u;
        };
        return q;
      },
    } as never;
    await rewriteReportsToTemplate(db, {
      templateId: "t-old",
      template: {
        sections: ["Teacher's comment", "Speech targets"],
        section_meta: {
          "Teacher's comment": { type: "manual_text" },
          "Speech targets": { type: "curriculum", program: "speech" },
        } as SectionMeta,
        section_guidance: {},
      },
      actorUserId: "admin",
      reason: "template_section_removed",
      add: new Set(["Speech targets"]),
      where: { templateId: "t-old" },
      schoolId: "sch",
    });
    const sections = updates[0].sections as Array<{
      heading: string;
      paragraphs: Array<{ html: string }>;
    }>;
    expect(sections.map((x) => x.heading)).toEqual(["Teacher's comment", "Speech targets"]);
    expect(sections[1].paragraphs[0].html).toContain("Says /s/ sounds");
  });
});

describe("SEN is its own section", () => {
  it("recognises the SEN subject", () => {
    expect(isSenSubjectName("Special Educational Needs")).toBe(true);
    expect(isSenSubjectName("SEN")).toBe(true);
    expect(isSenSubjectName("Sensorial")).toBe(false);
  });

  it("moves SEN after the curriculum subjects and leaves it unnumbered", () => {
    const meta: SectionMeta = {
      Math: { type: "progress_topic", topicId: "m" },
      "Special Educational Needs": { type: "progress_topic", topicId: "sen" },
      Art: { type: "progress_topic", topicId: "a" },
    };
    const { sections, sectionMeta } = separateSenSections(
      [
        s("s-0-math", "Math", grid),
        s("s-1-sen", "Special Educational Needs", grid),
        s("s-2-sen-c", "Special Educational Needs — Comments", ""),
        s("s-3-art", "Art", grid),
        s("template-1", "Teacher's comment", ""),
      ],
      meta
    );
    expect(sections.map((x) => x.heading)).toEqual([
      "Math",
      "Art",
      "Special Educational Needs",
      "Special Educational Needs — Comments",
      "Teacher's comment",
    ]);
    const blocks = buildReportPdfBlocks(sections, sectionMeta).filter(
      (block) => block.kind === "subject"
    ) as Array<{ heading: string; index: number }>;
    expect(blocks.map((b) => [b.heading, b.index])).toEqual([
      ["Math", 1],
      ["Art", 2],
      ["Special Educational Needs", 0],
    ]);
  });
});

describe("classroom template choice", () => {
  function fakeDb(assigned: unknown, defaults: unknown[]) {
    const chain = (result: unknown) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: result, error: null });
      q.then = (resolve: (v: unknown) => void) => resolve({ data: result, error: null });
      return q;
    };
    return {
      from: (table: string) =>
        table === "classroom_report_templates" ? chain(assigned) : chain(defaults),
    } as never;
  }
  const groupDefault = {
    id: "group",
    sections: [],
    section_meta: {},
    section_guidance: {},
    default_for: "elementary",
  };

  it("uses the template set for the classroom", async () => {
    const picked = {
      id: "picked",
      sections: [],
      section_meta: {},
      section_guidance: {},
      school_id: "sch",
      is_active: true,
    };
    const db = fakeDb({ template_id: "picked", report_templates: picked }, [groupDefault]);
    expect(
      (await findClassroomReportTemplate(db, "sch", "Major", "Lower Elementary", "room"))?.id
    ).toBe("picked");
  });

  it("falls back to the class type default when none is set", async () => {
    const db = fakeDb(null, [groupDefault]);
    expect(
      (await findClassroomReportTemplate(db, "sch", "Major", "Lower Elementary", "room"))?.id
    ).toBe("group");
  });
});
