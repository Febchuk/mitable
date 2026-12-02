import zlib from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { parseToddlerDailyLogSummary } from "@/components/montessori/toddler-daily-log-summary";
import { parseToddlerDailyLogItems } from "@/lib/reports/toddler-daily-log-parser";
import { toddlerDailyLogReportText, type ToddlerDailyLog } from "@/lib/toddler-routines";
import {
  encodeChecklist,
  encodeSingleSelect,
  plainTextToReportParagraphHtml,
  speechLabelsToReportHtml,
} from "@/lib/reports/template-field-payload";
import { encodeProgressTopic } from "@/lib/reports/progress-topic-payload";
import { encodeExamGrades } from "@/lib/reports/exam-grades-payload";
import { encodeTermSkills } from "@/lib/reports/term-skills";
import { buildSenReportSections } from "@/lib/reports/sen-sections";
import { buildReportPdfBlocks } from "@/lib/pdf/sections-to-pdf-sections";
import { localDetailToPdfData } from "@/lib/pdf/local-detail-to-pdf-data";
import { publishedReportToPdfData } from "@/lib/pdf/published-report-to-pdf-data";
import { buildReportPdfFilename, generateReportPdf } from "@/lib/pdf/generate-report-pdf";
import type { ReportDetail } from "@/lib/queries/reports";

/** Decompress only PDF page content streams (BT...ET) and reconstruct glyph runs cleanly without kerning splits. */
function extractPdfText(pdfBuffer: Buffer): string {
  const raw = pdfBuffer.toString("latin1");
  const streamRegex = /<<([^>]*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
  const lines: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(raw)) !== null) {
    const dict = match[1];
    if (dict.includes("/Subtype /Image")) continue;
    let content = match[2];
    if (dict.includes("/FlateDecode")) {
      try {
        content = zlib.inflateSync(Buffer.from(match[2], "latin1")).toString("latin1");
      } catch {
        continue;
      }
    }
    if (!content.includes("BT")) continue;
    const btRegex = /BT([\s\S]*?)ET/g;
    let bt: RegExpExecArray | null;
    while ((bt = btRegex.exec(content)) !== null) {
      const block = bt[1];
      let text = "";
      const tokenRe =
        /<([0-9A-Fa-f]+)>|\(([^()\\]*(?:\\.[^()\\]*)*)\)|(-?\d+(?:\.\d+)?)\s*(?=\[|<|\(|TJ)/g;
      let tok: RegExpExecArray | null;
      while ((tok = tokenRe.exec(block)) !== null) {
        if (tok[1]) {
          const hex = tok[1];
          for (let i = 0; i + 1 < hex.length; i += 2) {
            const c = parseInt(hex.slice(i, i + 2), 16);
            if (c >= 32 && c <= 126) text += String.fromCharCode(c);
          }
        } else if (tok[2] !== undefined) {
          text += tok[2].replace(/\\(.)/g, "$1");
        } else if (tok[3] !== undefined) {
          const kern = parseFloat(tok[3]);
          if (kern < -120) text += " ";
        }
      }
      if (text.trim()) lines.push(text.trim());
    }
  }
  return lines.join(" ").replace(/\s+/g, " ");
}

const SAMPLE_TODDLER_LOG: ToddlerDailyLog = {
  id: "log-1",
  studentId: "stu-toddler",
  classroomId: "cls-toddler",
  logDate: "2026-11-30",
  mood: "Cheerful",
  nap: "Slept (12:45 - 14:10)",
  participation: "Engaged",
  toiletingEntries: [
    { id: "t1", time: "09:30", outcome: "Wee" },
    { id: "t2", time: "13:50", outcome: "Dry" },
  ],
  feedingEntries: [
    { id: "f1", time: "11:45", outcome: "Ate well", detail: "Jollof rice and steamed carrots" },
  ],
  outdoorPlayEntries: [{ id: "o1", time: "10:15", outcome: "Enjoyed" }],
  activityOptionIds: [],
  activityLabels: ["Painting", "Music & Movement"],
  materialOptionIds: [],
  materialLabels: ["Stacking", "Stringing"],
  otherNotes: "Brought extra water bottle today.",
  teacherComments: "Settled happily into morning circle.",
};

describe("PDF generation & UI formatting parity across all report types", () => {
  it("keeps the PDF toddler daily log parser 100% identical to the UI ToddlerDailyLogSummary parser", () => {
    const reportText = toddlerDailyLogReportText(SAMPLE_TODDLER_LOG, "present · arrived 08:25");
    expect(parseToddlerDailyLogItems(reportText)).toEqual(parseToddlerDailyLogSummary(reportText));
  });

  it("builds clean, human-readable filenames across daily, titled, and term-range reports", () => {
    expect(
      buildReportPdfFilename({
        title: "First Term Progress Report",
        studentName: "Amara Okafor",
        reportDate: null,
        periodStart: "2026-09-07",
        periodEnd: "2026-12-11",
        classroom: "Lower Elementary",
        observedBy: "Ms. Tunde",
        reportType: "major",
        logoUrl: null,
        blocks: [],
        media: [],
        body: null,
      })
    ).toBe("Amara-Okafor-First-Term-Progress-Report.pdf");

    expect(
      buildReportPdfFilename({
        title: "Report",
        studentName: "Chidi Nwosu",
        reportDate: "2026-11-30",
        classroom: "Toddler House",
        observedBy: null,
        reportType: "daily",
        logoUrl: null,
        blocks: [],
        media: [],
        body: null,
      })
    ).toBe("Chidi-Nwosu-daily-Report-2026-11-30.pdf");
  });

  it("renders Toddler Daily Reports with structured routine cards, timed entries, sprite assets, school branding, and media", async () => {
    const logText = toddlerDailyLogReportText(SAMPLE_TODDLER_LOG, "present · arrived 08:25");
    const sections = [
      {
        id: "s-overview",
        heading: "Daily overview",
        paragraphs: [
          {
            id: "p-overview",
            html: plainTextToReportParagraphHtml(
              "Zuri had a joyful morning exploring stacking rings and outdoor water play."
            ),
          },
        ],
      },
      {
        id: "s-log",
        heading: "Daily log",
        paragraphs: [{ id: "p-log", html: plainTextToReportParagraphHtml(logText) }],
      },
      {
        id: "s-prac",
        heading: "Practical Life",
        paragraphs: [
          {
            id: "p-prac",
            html: encodeProgressTopic([
              {
                subtopicId: "sub-1",
                name: "Spoon transfer",
                topicName: "Pouring & Spooning",
                status: "practicing",
                comment: "Used a steady three-finger grip",
              },
            ]),
          },
        ],
      },
      {
        id: "s-prac-c",
        heading: "Practical Life — Comments",
        paragraphs: [
          { id: "p-c1", html: plainTextToReportParagraphHtml("Concentrated for ten minutes.") },
          { id: "p-c2", html: plainTextToReportParagraphHtml("Repeated independently twice.") },
        ],
      },
    ];

    const blocks = buildReportPdfBlocks(sections, {
      "Daily overview": { type: "hardcoded" },
      "Daily log": { type: "hardcoded" },
      "Practical Life": { type: "progress_topic", topicId: "topic-prac" },
    });

    const subjectBlock = blocks.find((b) => b.kind === "subject");
    expect(subjectBlock?.kind === "subject" && subjectBlock.comment).toBe(
      "Concentrated for ten minutes.\n\nRepeated independently twice."
    );

    const { buffer, filename } = await generateReportPdf({
      title: "Zuri Daily Report",
      studentName: "Zuri Adeyemi",
      reportDate: "2026-11-30",
      classroom: "Toddler House",
      observedBy: "Ms. Kemi",
      reportType: "daily",
      schoolName: "The Learning Place",
      logoUrl: null,
      blocks,
      media: [
        {
          id: "m1",
          kind: "photo",
          mimeType: "image/jpeg",
          url: "/school-brands/the-learning-place.png",
          caption: "Morning spooning work",
        },
        {
          id: "m2",
          kind: "video",
          mimeType: "video/mp4",
          url: "https://example.com/clip.mp4",
          caption: "Music circle clip",
        },
      ],
      body: null,
    });

    expect(filename).toBe("Zuri-Adeyemi-Zuri-Daily-Report.pdf");
    expect(buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(buffer.byteLength).toBeGreaterThan(15_000);

    const text = extractPdfText(buffer);
    expect(text).toContain("Zuri Daily Report");
    expect(text).toContain("Zuri Adeyemi");
    expect(text).toContain("Toddler House");
    expect(text).toContain("Cheerful");
    expect(text).toContain("Jollof rice and steamed carrots");
    expect(text).toContain("Spoon transfer");
    expect(text).toContain("Used a steady three-finger grip");
    expect(text).toContain("Practicing");
    expect(text).toContain("Concentrated for ten minutes.");
    expect(text).toContain("Repeated independently twice.");
    expect(text).toContain("Morning spooning work");
    expect(text).toContain("academics@thelearningplaceng.com");
  });

  it("renders Elementary Term Reports with 5-level mastery marks, exam assessment names, overall grades, term skills, checklists, and period banner", async () => {
    const sections = [
      {
        id: "s-math",
        heading: "Mathematics",
        paragraphs: [
          {
            id: "p-math",
            html: encodeProgressTopic([
              {
                subtopicId: "m-1",
                name: "Stamp Game Dynamic Division",
                topicName: "Operations",
                status: "excellent",
                comment: "Solved 4-digit dividends accurately",
              },
              {
                subtopicId: "m-2",
                name: "Equivalent Fractions",
                topicName: "Fractions",
                status: "good",
                comment: null,
              },
            ]),
          },
        ],
      },
      {
        id: "s-grades",
        heading: "Exam Grades",
        paragraphs: [
          {
            id: "p-grades",
            html: encodeExamGrades({
              rows: [
                {
                  subject: "Mathematics",
                  assessmentName: "Autumn Term Benchmark",
                  caScore: 37,
                  classParticipationScore: 19,
                  aflScore: 36,
                  total: 92,
                },
                {
                  subject: "Language Arts",
                  assessmentName: "Comprehension & Composition",
                  caScore: 35,
                  classParticipationScore: 18,
                  aflScore: 35,
                  total: 88,
                },
              ],
              averagePercentage: 90,
              overallGradeLabel: "A",
              comment: "Consistent analytical reasoning across all assessments.",
            }),
          },
        ],
      },
      {
        id: "s-skills",
        heading: "Skills report",
        paragraphs: [
          {
            id: "p-skills",
            html: encodeTermSkills({
              "0-0": "Excellent",
              "1-0": "Always",
              "2-0": "Mature",
              "3-0": "Yes",
            }),
          },
          {
            id: "p-skills-note",
            html: plainTextToReportParagraphHtml("Demonstrates strong peer leadership."),
          },
        ],
      },
      {
        id: "s-check",
        heading: "Learning Dispositions",
        paragraphs: [
          {
            id: "p-check",
            html: encodeChecklist(["Self-directed", "Collaborative"]),
          },
        ],
      },
      {
        id: "s-radio",
        heading: "Reading Readiness",
        paragraphs: [
          {
            id: "p-radio",
            html: encodeSingleSelect("Independent reader"),
          },
        ],
      },
      {
        id: "s-speech",
        heading: "Speech Targets",
        paragraphs: [
          {
            id: "p-speech",
            html: speechLabelsToReportHtml([
              "Articulate /r/ blends",
              "Project voice in group share",
            ]),
          },
        ],
      },
      {
        id: "s-director",
        heading: "Head of School's Comment",
        paragraphs: [
          {
            id: "p-director",
            html: plainTextToReportParagraphHtml("A wonderful term of growth for Tobi."),
          },
        ],
      },
    ];

    const reportDetail: ReportDetail = {
      id: "rep-term-1",
      studentId: "stu-elem",
      studentName: "Tobi Balogun",
      classroomId: "cls-elem",
      classroomName: "Upper Elementary",
      reportType: "major",
      reportDate: null,
      periodStart: "2026-09-07",
      periodEnd: "2026-12-11",
      status: "approved",
      title: "Autumn Term Report",
      body: null,
      sections,
      templateId: "tpl-elem",
      templateSectionMeta: {
        Mathematics: { type: "progress_topic", topicId: "topic-math" },
        "Exam Grades": { type: "exam_grades", termId: "term-1" },
        "Skills report": { type: "term_skills" },
        "Learning Dispositions": {
          type: "checklist",
          options: ["Self-directed", "Collaborative", "Needs reminders"],
        },
        "Reading Readiness": {
          type: "single_select",
          options: ["Emerging reader", "Developing reader", "Independent reader"],
        },
        "Speech Targets": { type: "curriculum", program: "speech" },
        "Head of School's Comment": { type: "director_comment" },
      },
      templateLogoUrl: null,
      authorName: "Mr. Adewale",
      createdByUserId: "u-teacher",
      approvedByUserId: "u-admin",
      approvedAt: "2026-11-30T10:00:00Z",
      sentAt: null,
      aiScore: null,
      aiFlags: null,
      aiReasoning: null,
      aiScoredAt: null,
      createdAt: "2026-11-30T09:00:00Z",
      updatedAt: "2026-11-30T10:00:00Z",
      hasBeenSubmitted: true,
    };

    const pdfData = localDetailToPdfData(
      { title: reportDetail.title!, sections },
      reportDetail,
      "The Learning Place"
    );

    const { buffer } = await generateReportPdf(pdfData);
    const text = extractPdfText(buffer);

    expect(text).toContain("Autumn Term Report");
    expect(text).toContain("Tobi Balogun");
    expect(text).toContain("September 7, 2026");
    expect(text).toContain("December 11, 2026");
    expect(text).toContain("Upper Elementary");
    expect(text).toContain("Mr. Adewale");
    expect(text).toContain("Stamp Game Dynamic Division");
    expect(text).toContain("Solved 4-digit dividends accurately");
    expect(text).toContain("Autumn Term Benchmark");
    expect(text).toContain("Class participation /20");
    expect(text).toContain("Overall grade: A");
    expect(text).toContain("Consistent analytical reasoning across all assessments.");
    expect(text).toContain("Stays on task");
    expect(text).toContain("Demonstrates strong peer leadership.");
    expect(text).toContain("Self-directed");
    expect(text).toContain("Independent reader");
    expect(text).toContain("Articulate /r/ blends");
    expect(text).toContain("A wonderful term of growth for Tobi.");
  });

  it("renders SEN reports, Project letters, and legacy markdown-body reports cleanly and survives broken image URLs", async () => {
    const senSections = buildSenReportSections(
      [
        {
          id: "m1",
          label: "Joint attention",
          section: "skill",
          score_labels: ["Emerging", "Prompted", "Developing", "Consistent", "Independent"],
        },
      ],
      [{ metric_id: "m1", score: 4 }],
      "Responded warmly to visual schedule cues."
    );

    const senPdf = publishedReportToPdfData({
      report: {
        id: "rep-sen",
        student_id: "stu-1",
        report_type: "sen",
        period_start: "2026-11-30",
        period_end: "2026-11-30",
        title: "SEN Daily Progress",
        body: null,
        sections: senSections,
        section_meta: {},
        toddler_daily_log_id: null,
        school_name: "The Learning Place",
        sent_at: "2026-11-30T14:00:00Z",
      },
      studentName: "Kofi Mensah",
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(
      async () => new Response("Not found", { status: 404 })
    ) as unknown as typeof fetch;
    try {
      const { buffer: senBuf } = await generateReportPdf({
        ...senPdf,
        logoUrl: "/../outside-public-secret.png",
        media: [
          {
            id: "broken-photo",
            kind: "photo",
            mimeType: "image/webp",
            url: "https://unreachable.invalid/missing.webp",
            caption: "Activity photo",
          },
        ],
      });
      const senText = extractPdfText(senBuf);
      expect(senText).toContain("Joint attention: 4/5");
      expect(senText).toContain("Responded warmly to visual schedule cues.");

      const { buffer: legacyBuf } = await generateReportPdf({
        title: "Project Letter",
        studentName: "Kofi Mensah",
        reportDate: "2026-11-30",
        classroom: "Casa 2",
        observedBy: "Ms. Bola",
        reportType: "project",
        logoUrl: null,
        blocks: [],
        media: [],
        body: "# Botany Exploration\nDear Parents, this week our class studied leaf venation.\n\n# Next Week\nWe will visit the school garden.",
      });
      const legacyText = extractPdfText(legacyBuf);
      expect(legacyText).toContain("Botany Exploration");
      expect(legacyText).toContain("Dear Parents, this week our class studied leaf venation.");
      expect(legacyText).toContain("Next Week");
      expect(legacyText).toContain("We will visit the school garden.");
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
