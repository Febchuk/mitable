// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReportPane } from "@/components/montessori/report-detail/report-pane";
import type { ReportDetail } from "@/components/montessori/data";
import type { SectionMeta } from "@/lib/report-templates/sections";
import { DIRECTOR_COMMENT_HEADING } from "@/lib/reports/director-comment";
import { withoutEmptyDataSections } from "@/lib/reports/empty-data-sections";
import { encodeExamGrades } from "@/lib/reports/exam-grades-payload";
import { encodeProgressTopic } from "@/lib/reports/progress-topic-payload";
import { buildReportPdfBlocks } from "@/lib/pdf/sections-to-pdf-sections";
import { encodeTermSkills } from "@/lib/reports/term-skills";
import {
  removedTemplateHeadings,
  sectionsRemovedByTemplate,
} from "@/lib/reports/template-propagation";

afterEach(cleanup);

const INCIDENTS = "Incident reports — term highlights";
const grid = encodeProgressTopic([
  { subtopicId: "s1", name: "Counting", status: "mastered", comment: null, topicName: "Numbers" },
]);

function section(id: string, heading: string, html: string) {
  return { id, heading, paragraphs: [{ id: `${id}-value`, html }] };
}

const meta: SectionMeta = {
  Math: { type: "progress_topic", topicId: "math" },
  Art: { type: "progress_topic", topicId: "art" },
  [INCIDENTS]: { type: "term_history", reportType: "incident" },
  "Exam grades": { type: "exam_grades", termId: null },
  "Teacher's comment": { type: "manual_text" },
  [DIRECTOR_COMMENT_HEADING]: { type: "director_comment" },
};

function sections() {
  return [
    section("math", "Math", grid),
    section("math-c", "Math — Comments", ""),
    section("art", "Art", encodeProgressTopic([])),
    section("art-c", "Art — Comments", ""),
    section("inc", INCIDENTS, ""),
    section("exam", "Exam grades", encodeExamGrades(null)),
    section("teacher", "Teacher's comment", ""),
    section("director", DIRECTOR_COMMENT_HEADING, ""),
  ];
}

function detail(): ReportDetail {
  return {
    title: "Term report",
    observer: "Teacher",
    classroom: "Elementary",
    dayLabel: "",
    savedMeta: "",
    sources: { voiceNotes: 0, photos: 0, worksheets: 0 },
    visibleTo: [],
    sections: [...sections(), section("inc2", "Project letters", "")].map((s) =>
      s.id === "inc" ? { ...s, paragraphs: [{ id: "inc-value", html: "<p>Bumped knee.</p>" }] } : s
    ),
    templateSectionMeta: meta,
  };
}

describe("empty data-driven sections", () => {
  it("leaves out data sections with nothing recorded and keeps written ones", () => {
    const kept = withoutEmptyDataSections(sections(), meta).map((s) => s.heading);
    expect(kept).toEqual([
      "Math",
      "Math — Comments",
      "Teacher's comment",
      DIRECTOR_COMMENT_HEADING,
    ]);
  });

  it("keeps an empty subject when its comment has been written", () => {
    const list = sections().map((s) =>
      s.id === "art-c" ? { ...s, paragraphs: [{ id: "x", html: "Loves painting." }] } : s
    );
    expect(withoutEmptyDataSections(list, meta).map((s) => s.heading)).toContain("Art");
  });

  it("drops them from the PDF and parent view too", () => {
    const headings = buildReportPdfBlocks(sections(), meta).map((block) => block.heading);
    expect(headings).not.toContain("Art");
    expect(headings).not.toContain(INCIDENTS);
    expect(headings).not.toContain("Exam grades");
    expect(headings).toContain("Math");
  });
});

describe("deleting sections in edit mode", () => {
  it("offers delete on data-driven sections and progress subjects", () => {
    const changed = vi.fn();
    render(<ReportPane detail={detail()} onChange={changed} />);
    fireEvent.click(screen.getByRole("button", { name: `Delete ${INCIDENTS} section` }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
    const next = changed.mock.calls[0][0] as ReportDetail;
    expect(next.sections.some((s) => s.heading === INCIDENTS)).toBe(false);
  });

  it("removes a subject together with its comments", () => {
    const changed = vi.fn();
    render(<ReportPane detail={detail()} onChange={changed} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete Math section" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
    const next = changed.mock.calls[0][0] as ReportDetail;
    expect(next.sections.map((s) => s.heading)).not.toContain("Math");
    expect(next.sections.map((s) => s.heading)).not.toContain("Math — Comments");
    expect(next.sections.map((s) => s.heading)).toContain("Teacher's comment");
  });

  it("only lets someone who may edit the director's comment delete it", () => {
    render(<ReportPane detail={detail()} onChange={vi.fn()} />);
    expect(
      screen.queryByRole("button", { name: `Delete ${DIRECTOR_COMMENT_HEADING} section` })
    ).toBeNull();
    cleanup();
    render(<ReportPane detail={detail()} onChange={vi.fn()} canEditDirectorComment />);
    expect(
      screen.getByRole("button", { name: `Delete ${DIRECTOR_COMMENT_HEADING} section` })
    ).toBeTruthy();
  });

  it("shows no delete buttons when read-only", () => {
    render(<ReportPane detail={detail()} onChange={vi.fn()} readOnly />);
    expect(screen.queryByRole("button", { name: /^Delete .* section$/ })).toBeNull();
  });
});

describe("carrying template removals to existing reports", () => {
  const before = {
    sections: ["Curriculum progress", INCIDENTS, "Teacher's comment", "Skills report"],
    section_meta: {
      "Curriculum progress": { type: "progress_summary" },
      [INCIDENTS]: { type: "term_history", reportType: "incident" },
      "Teacher's comment": { type: "manual_text" },
      "Skills report": { type: "term_skills" },
    } as SectionMeta,
  };

  it("finds removed headings and whether progress went", () => {
    expect(removedTemplateHeadings(before, { ...before, sections: ["Teacher's comment"] })).toEqual(
      {
        headings: ["Curriculum progress", INCIDENTS, "Skills report"],
        progressRemoved: false,
      }
    );
    expect(
      removedTemplateHeadings(before, { sections: ["Teacher's comment"], section_meta: {} })
        .progressRemoved
    ).toBe(true);
  });

  it("always drops generated sections but never a written comment", () => {
    const report = {
      sections: [
        section("inc", INCIDENTS, "<p>Bumped knee.</p>"),
        section("teacher", "Teacher's comment", "A wonderful term."),
        section("skills", "Skills report", encodeTermSkills({})),
      ],
      section_meta: {
        ...meta,
        "Skills report": { type: "term_skills" },
      } as SectionMeta,
    };
    const drop = sectionsRemovedByTemplate(
      report,
      [INCIDENTS, "Teacher's comment", "Skills report"],
      { progressRemoved: false }
    ).map((s) => s.id);
    expect(drop).toEqual(["inc", "skills"]);
  });

  it("drops every progress subject when the progress block is removed, keeping written comments", () => {
    const list = sections().map((s) =>
      s.id === "math-c" ? { ...s, paragraphs: [{ id: "x", html: "Great counting." }] } : s
    );
    const drop = sectionsRemovedByTemplate({ sections: list, section_meta: meta }, [], {
      progressRemoved: true,
    }).map((s) => s.id);
    expect(drop).toEqual(["math", "art", "art-c"]);
  });
});
