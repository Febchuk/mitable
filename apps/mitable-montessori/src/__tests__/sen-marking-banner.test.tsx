// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ReportPane } from "@/components/montessori/report-detail/report-pane";
import type { ReportDetail } from "@/components/montessori/data";
import type { SectionMeta } from "@/lib/report-templates/sections";
import { withSenSection } from "@/lib/reports/default-template";
import { encodeProgressTopic } from "@/lib/reports/progress-topic-payload";

afterEach(cleanup);

const SEN = "Special Educational Needs";
const grid = encodeProgressTopic([
  { subtopicId: "s1", name: "Counting", status: "mastered", comment: null, topicName: "Numbers" },
]);
const senRows = [
  { subtopicId: "x1", name: "Focus", status: "good" as const, comment: null, topicName: "Skills" },
];
const subject = { id: "sen-subject", name: SEN, sort_order: 9, curriculum_topics: [] };

function section(id: string, heading: string, html: string) {
  return { id, heading, paragraphs: [{ id: `${id}-value`, html }] };
}

const meta: SectionMeta = {
  Math: { type: "progress_topic", topicId: "math" },
  "Teacher's comment": { type: "manual_text" },
};

function detail(): ReportDetail {
  return {
    title: "Term report",
    observer: "Teacher",
    classroom: "Elementary",
    dayLabel: "",
    savedMeta: "",
    sources: { voiceNotes: 0, photos: 0, worksheets: 0 },
    visibleTo: [],
    sections: [section("math", "Math", grid), section("teacher", "Teacher's comment", "")],
    templateSectionMeta: meta,
  };
}

describe("SEN marking banner", () => {
  it("tells the teacher SEN is unmarked, links to Progress and gives the term's last day", () => {
    render(
      <ReportPane
        detail={detail()}
        onChange={() => {}}
        studentName="Ada"
        senMarkingMissing={{ href: "/app/progress", deadline: "16 December 2026" }}
      />
    );
    expect(screen.getByRole("note").textContent).toContain(
      "Ada has SEN support, but no SEN progress has been marked for this term"
    );
    expect(screen.getByRole("note").textContent).toContain("on or before 16 December 2026");
    expect(screen.getByRole("link", { name: "Mark SEN progress" }).getAttribute("href")).toBe(
      "/app/progress"
    );
  });

  it("is not shown when SEN is marked or the report is finished", () => {
    const { rerender } = render(<ReportPane detail={detail()} onChange={() => {}} />);
    expect(screen.queryByRole("note")).toBeNull();
    rerender(
      <ReportPane
        detail={detail()}
        onChange={() => {}}
        readOnly
        senMarkingMissing={{ href: "/app/progress", deadline: null }}
      />
    );
    expect(screen.queryByRole("note")).toBeNull();
  });
});

describe("SEN section on a report built before SEN was marked", () => {
  it("adds SEN and its comments after the last progress subject", () => {
    const result = withSenSection(
      [
        section("math", "Math", grid),
        section("math-c", "Math — Comments", ""),
        section("teacher", "Teacher's comment", ""),
      ],
      meta,
      { subject, rows: senRows },
      "end_of_term"
    )!;
    expect(result.sections.map((s) => s.heading)).toEqual([
      "Math",
      "Math — Comments",
      SEN,
      `${SEN} — Comments`,
      "Teacher's comment",
    ]);
    expect(result.sectionMeta[SEN]).toEqual({
      type: "progress_topic",
      topicId: "sen-subject",
      sen: true,
    });
  });

  it("does nothing without marks or when SEN is already there", () => {
    expect(withSenSection([], meta, { subject, rows: [] }, "end_of_term")).toBeNull();
    expect(
      withSenSection(
        [section("sen", SEN, grid)],
        { ...meta, [SEN]: { type: "progress_topic", topicId: "sen-subject" } },
        { subject, rows: senRows },
        "end_of_term"
      )
    ).toBeNull();
  });
});
