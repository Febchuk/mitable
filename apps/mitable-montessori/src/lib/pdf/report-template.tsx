import React from "react";
import {
  Circle,
  Document,
  Image,
  Line,
  Page,
  Path,
  Rect,
  StyleSheet,
  Svg,
  Text,
  View,
} from "@react-pdf/renderer";
import { STATUS_LABEL, type ProgressMark } from "@/lib/progress/marking-schemas";
import type { ReportMediaItem } from "@/lib/media/report-media";
import type { termSkillsForDisplay } from "@/lib/reports/term-skills";
import { formatDaysAttended, type ExamGradeReportSummary } from "@/lib/reports/exam-grades-payload";
import {
  parseToddlerDailyLogItems,
  type ToddlerRoutineKind,
} from "@/lib/reports/toddler-daily-log-parser";
import { getSchoolBranding } from "@/lib/branding/school";

/* ------------------------------------------------------------------ */
/*  Palette — mirrors src/styles/globals.css theme tokens with clean   */
/*  white paper contrast for printing and soft semantic pill badges.   */
/* ------------------------------------------------------------------ */
const PAPER = "#ffffff";
const SURFACE = "#fffbf3";
const MUTED = "#f2ede0";
const INK = "#2a2723";
const INK_SECONDARY = "#5c544a";
const INK_MUTED = "#9c9285";
const BORDER = "#e0d8c8";
const BORDER_SUBTLE = "#efe8da";
const BORDER_STRONG = "#b89880";
const CLAY = "#b89880";

const MARK_STYLE: Record<ProgressMark, { bg: string; fg: string; border: string }> = {
  m: { bg: "#dde7da", fg: "#3f5c40", border: "#c4d6c0" }, // Mastered (sage)
  p: { bg: "#f6e8b8", fg: "#7a5c0f", border: "#e8d288" }, // Practicing (butter)
  i: { bg: "#e5d8c8", fg: "#5c544a", border: "#d3c1ad" }, // Introduced (clay)
  e: { bg: "#efe7ee", fg: "#8f5b86", border: "#ded0dc" }, // Excellent
  g: { bg: "#e4eee9", fg: "#3d745b", border: "#c7dfd3" }, // Good
  sat: { bg: "#e4eef2", fg: "#3d788d", border: "#c6dce4" }, // Satisfactory
  min: { bg: "#f8ebe7", fg: "#b55c3f", border: "#ecd1c8" }, // Minimum
  n: { bg: "#eeeaf2", fg: "#6c5b89", border: "#dad2e3" }, // None
  na: { bg: MUTED, fg: INK_SECONDARY, border: BORDER }, // N/A
  "-": { bg: MUTED, fg: INK_MUTED, border: BORDER }, // Not started
};

/* ------------------------------------------------------------------ */
/*  Data model                                                         */
/* ------------------------------------------------------------------ */

export type ReportPdfField =
  | { kind: "checklist"; options: string[]; selected: string[] }
  | { kind: "single_select"; options: string[]; value: string | null };

export interface ReportPdfParagraph {
  text: string;
  field?: ReportPdfField;
}

export interface ReportPdfProgressRow {
  name: string;
  statusMark: ProgressMark;
  comment: string | null;
}

export interface ReportPdfProgressGroup {
  topicName: string;
  rows: ReportPdfProgressRow[];
}

export type ReportPdfExamGradeSummary = ExamGradeReportSummary;

export type ReportPdfBlock =
  | {
      kind: "term_skills";
      heading: string;
      groups: ReturnType<typeof termSkillsForDisplay>;
      notes: string[];
    }
  | {
      kind: "subject";
      index: number;
      heading: string;
      groups: ReportPdfProgressGroup[];
      comment: string | null;
    }
  | {
      kind: "section";
      heading: string;
      paragraphs: ReportPdfParagraph[];
    }
  | {
      kind: "exam_grades";
      heading: string;
      summary: ReportPdfExamGradeSummary | null;
    };

export interface ReportPdfData {
  title: string;
  studentName: string;
  reportDate: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  periodLabel?: string | null;
  classroom: string;
  /** Teacher who wrote the report — shown on the PDF when present. */
  observedBy: string | null;
  reportType: string;
  schoolName?: string | null;
  /** Public URL or data URI for the template/school logo. Optional. */
  logoUrl: string | null;
  /** Optional server-extracted PNG data URIs for toddler daily routine sprites. */
  routineSprites?: Partial<Record<ToddlerRoutineKind, string>>;
  blocks: ReportPdfBlock[];
  media: ReportMediaItem[];
  /** Legacy fallback: raw "# heading\n\nprose" body used only when no blocks. */
  body: string | null;
}

/* ------------------------------------------------------------------ */
/*  Styles                                                             */
/* ------------------------------------------------------------------ */
const s = StyleSheet.create({
  page: {
    paddingTop: 46,
    paddingBottom: 56,
    paddingHorizontal: 50,
    backgroundColor: PAPER,
    fontFamily: "Helvetica",
    fontSize: 10.5,
    color: INK,
    lineHeight: 1.5,
  },
  headerBanner: {
    paddingBottom: 16,
    marginBottom: 22,
    borderBottomWidth: 1,
    borderBottomColor: BORDER,
  },
  logoWrap: {
    marginBottom: 12,
    alignItems: "flex-start",
  },
  logo: {
    maxHeight: 54,
    maxWidth: 190,
    objectFit: "contain",
  },
  schoolNameFallback: {
    fontSize: 10,
    fontFamily: "Helvetica-Bold",
    color: INK_SECONDARY,
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  eyebrow: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: INK_MUTED,
    textTransform: "uppercase",
    letterSpacing: 0.9,
    marginBottom: 5,
  },
  title: {
    fontSize: 22,
    fontFamily: "Helvetica-Bold",
    color: INK,
    letterSpacing: -0.3,
    marginBottom: 10,
    lineHeight: 1.22,
  },
  metaGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: 2,
  },
  metaItem: {
    marginRight: 18,
    marginBottom: 3,
    flexDirection: "row",
  },
  metaLabel: {
    fontSize: 9.5,
    fontFamily: "Helvetica-Bold",
    color: INK,
  },
  metaValue: {
    fontSize: 9.5,
    color: INK_SECONDARY,
  },

  /* Subject block (Greenhouse-style) */
  subjectBlock: {
    marginBottom: 22,
  },
  subjectHeadingRow: {
    flexDirection: "row",
    alignItems: "baseline",
    borderBottomWidth: 1,
    borderBottomColor: BORDER_STRONG,
    paddingBottom: 7,
    marginBottom: 11,
  },
  subjectIndex: {
    fontSize: 9,
    fontFamily: "Helvetica-Bold",
    color: INK_MUTED,
    letterSpacing: 0.5,
    marginRight: 8,
  },
  subjectHeading: {
    fontSize: 11.5,
    fontFamily: "Helvetica-Bold",
    color: INK,
    letterSpacing: 1.05,
    textTransform: "uppercase",
  },
  topicGroup: {
    marginBottom: 11,
  },
  topicName: {
    fontSize: 10.5,
    fontFamily: "Helvetica-Bold",
    color: INK,
    marginBottom: 3,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 6,
    paddingLeft: 8,
    borderBottomWidth: 1,
    borderBottomColor: BORDER_SUBTLE,
  },
  rowLeft: {
    flex: 1,
    paddingRight: 12,
  },
  rowName: {
    fontSize: 10,
    color: INK,
    lineHeight: 1.4,
  },
  rowComment: {
    fontSize: 9,
    color: INK_SECONDARY,
    marginTop: 2,
    lineHeight: 1.4,
  },
  badge: {
    flexShrink: 0,
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: 999,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
  },
  emptyProgress: {
    fontSize: 10,
    color: INK_MUTED,
    fontStyle: "italic",
  },
  commentBox: {
    marginTop: 11,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: BORDER,
  },
  commentText: {
    fontSize: 10.5,
    color: INK_SECONDARY,
    lineHeight: 1.55,
    marginBottom: 5,
  },

  /* Plain section */
  section: {
    marginBottom: 18,
  },
  sectionHeading: {
    fontSize: 12.5,
    fontFamily: "Helvetica-Bold",
    color: INK,
    marginBottom: 6,
  },
  paragraph: {
    fontSize: 10.5,
    color: INK_SECONDARY,
    marginBottom: 6,
    lineHeight: 1.58,
  },

  /* Toddler Daily Log structured routine cards */
  routineGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    marginTop: 4,
  },
  routineCard: {
    width: "48.6%",
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 10,
    backgroundColor: SURFACE,
    paddingVertical: 9,
    paddingHorizontal: 10,
    marginBottom: 8,
    minHeight: 64,
  },
  routineCardWide: {
    width: "100%",
  },
  routineIconSlot: {
    width: 42,
    height: 54,
    marginRight: 9,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  routineSprite: {
    width: 40,
    height: 54,
    objectFit: "contain",
  },
  routineVectorBox: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: MUTED,
    borderWidth: 1,
    borderColor: BORDER,
    alignItems: "center",
    justifyContent: "center",
  },
  routineBody: {
    flex: 1,
  },
  routineLabel: {
    fontSize: 7.8,
    fontFamily: "Helvetica-Bold",
    color: INK_MUTED,
    textTransform: "uppercase",
    letterSpacing: 0.55,
    marginBottom: 2,
  },
  routineValue: {
    fontSize: 10,
    fontFamily: "Helvetica-Bold",
    color: INK,
    lineHeight: 1.38,
  },
  routineDetailsList: {
    marginTop: 3,
  },
  routineDetailRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginTop: 1.5,
  },
  routineDetailDot: {
    width: 4,
    height: 4,
    borderRadius: 999,
    backgroundColor: CLAY,
    marginTop: 4.5,
    marginRight: 5,
    flexShrink: 0,
  },
  routineDetailText: {
    flex: 1,
    fontSize: 9,
    color: INK_SECONDARY,
    lineHeight: 1.38,
  },

  /* Term skills cards */
  skillGroupWrap: {
    marginBottom: 12,
  },
  skillGroupHeading: {
    fontSize: 10,
    fontFamily: "Helvetica-Bold",
    color: INK,
    marginBottom: 5,
  },
  skillTable: {
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 6,
    overflow: "hidden",
  },
  skillRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: BORDER_SUBTLE,
  },
  skillRowLast: {
    borderBottomWidth: 0,
  },
  skillLabel: {
    flex: 1,
    fontSize: 9.5,
    color: INK,
    paddingRight: 10,
  },
  skillValueRated: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: INK,
    backgroundColor: MUTED,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 999,
    paddingVertical: 2,
    paddingHorizontal: 8,
  },
  skillValueUnrated: {
    fontSize: 8.5,
    color: INK_MUTED,
  },

  /* Exam grades table & summary */
  examTable: {
    marginTop: 4,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 6,
    overflow: "hidden",
  },
  examRow: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: BORDER,
  },
  examRowLast: {
    borderBottomWidth: 0,
  },
  examHeader: {
    backgroundColor: MUTED,
  },
  examCell: {
    paddingVertical: 6,
    paddingHorizontal: 7,
    fontSize: 8.8,
    color: INK,
  },
  examHeaderText: {
    fontSize: 8,
    fontFamily: "Helvetica-Bold",
    color: INK_SECONDARY,
  },
  examSubjectTitle: {
    fontSize: 9.2,
    fontFamily: "Helvetica-Bold",
    color: INK,
  },
  examAssessmentSub: {
    fontSize: 8,
    color: INK_SECONDARY,
    marginTop: 1.5,
  },
  examSummaryCard: {
    marginTop: 9,
    padding: 10,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 6,
    backgroundColor: SURFACE,
  },
  examSummaryHeadline: {
    fontSize: 10,
    fontFamily: "Helvetica-Bold",
    color: INK,
    marginBottom: 4,
  },
  examSummaryComment: {
    fontSize: 9.5,
    color: INK_SECONDARY,
    lineHeight: 1.48,
  },

  /* Media gallery */
  mediaGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    marginTop: 6,
  },
  mediaCard: {
    width: "48.5%",
    marginBottom: 10,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 8,
    backgroundColor: SURFACE,
    overflow: "hidden",
  },
  mediaImage: {
    width: "100%",
    height: 155,
    objectFit: "cover",
  },
  mediaVideoPlaceholder: {
    height: 100,
    backgroundColor: MUTED,
    alignItems: "center",
    justifyContent: "center",
    padding: 12,
  },
  mediaCaption: {
    paddingVertical: 6,
    paddingHorizontal: 8,
    fontSize: 8.5,
    color: INK_SECONDARY,
  },

  /* Checklist / single-select controls */
  choiceList: {
    marginTop: 2,
    marginBottom: 4,
  },
  choiceRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 5,
    paddingLeft: 1,
  },
  box: {
    width: 11,
    height: 11,
    borderWidth: 1,
    borderColor: BORDER_STRONG,
    backgroundColor: SURFACE,
    borderRadius: 2.5,
    marginRight: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  boxChecked: {
    width: 11,
    height: 11,
    borderWidth: 1,
    borderColor: INK,
    backgroundColor: INK,
    borderRadius: 2.5,
    marginRight: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  radio: {
    width: 11,
    height: 11,
    borderWidth: 1,
    borderColor: BORDER_STRONG,
    backgroundColor: SURFACE,
    borderRadius: 999,
    marginRight: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  radioChecked: {
    width: 11,
    height: 11,
    borderWidth: 1,
    borderColor: INK,
    backgroundColor: INK,
    borderRadius: 999,
    marginRight: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  radioInnerDot: {
    width: 4.5,
    height: 4.5,
    borderRadius: 999,
    backgroundColor: SURFACE,
  },
  choiceLabel: {
    fontSize: 10,
    color: INK,
    flex: 1,
  },

  footer: {
    position: "absolute",
    top: 752,
    left: 50,
    width: 512,
    paddingTop: 7,
    borderTopWidth: 1,
    borderTopColor: BORDER_SUBTLE,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  footerText: {
    fontSize: 8,
    color: INK_MUTED,
    letterSpacing: 0.2,
  },
});

export function formatReportDate(raw: string): string {
  try {
    const isoDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw.trim());
    const d = new Date(isoDateOnly ? `${raw.trim()}T00:00:00Z` : raw);
    if (Number.isNaN(d.getTime())) return raw;
    return d.toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    });
  } catch {
    return raw;
  }
}

export function formatReportPeriodDisplay(data: {
  periodLabel?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  reportDate?: string | null;
}): { label: string; value: string } | null {
  if (data.periodLabel?.trim()) {
    const isRange = data.periodLabel.includes("–") || data.periodLabel.includes(" to ");
    return { label: isRange ? "Period: " : "Date: ", value: data.periodLabel.trim() };
  }
  if (data.periodStart && data.periodEnd && data.periodStart !== data.periodEnd) {
    return {
      label: "Period: ",
      value: `${formatReportDate(data.periodStart)} – ${formatReportDate(data.periodEnd)}`,
    };
  }
  if (data.reportDate) {
    return { label: "Date: ", value: formatReportDate(data.reportDate) };
  }
  if (data.periodStart) {
    return { label: "Date: ", value: formatReportDate(data.periodStart) };
  }
  return null;
}

function formatReportKindEyebrow(reportType: string): string {
  const normalized = reportType.trim().toLowerCase();
  if (normalized === "project") return "Project letter";
  if (normalized === "sen") return "SEN report";
  if (normalized === "major") return "Term report";
  if (normalized === "daily") return "Daily report";
  if (normalized === "incident") return "Incident report";
  return `${reportType} report`;
}

function StatusBadge({ mark }: { mark: ProgressMark }) {
  const palette = MARK_STYLE[mark] ?? MARK_STYLE["-"];
  return (
    <View style={[s.badge, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      <Text style={[s.badgeText, { color: palette.fg }]}>{STATUS_LABEL[mark] ?? "—"}</Text>
    </View>
  );
}

function ChoiceRow({
  checked,
  label,
  control,
}: {
  checked: boolean;
  label: string;
  control: "check" | "radio";
}) {
  return (
    <View style={s.choiceRow} wrap={false}>
      {control === "radio" ? (
        <View style={checked ? s.radioChecked : s.radio}>
          {checked ? <View style={s.radioInnerDot} /> : null}
        </View>
      ) : (
        <View style={checked ? s.boxChecked : s.box}>
          {checked ? (
            <Svg width={7} height={7} viewBox="0 0 12 12">
              <Path
                d="M2.2 6.3L4.8 8.9L9.8 3.3"
                stroke={SURFACE}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          ) : null}
        </View>
      )}
      <Text style={s.choiceLabel}>{label}</Text>
    </View>
  );
}

function RoutineVectorBadge({ kind }: { kind: ToddlerRoutineKind }) {
  return (
    <View style={s.routineVectorBox}>
      <Svg width={18} height={18} viewBox="0 0 24 24">
        {kind === "mood" ? (
          <>
            <Circle cx="12" cy="12" r="8.5" stroke="#c46a4f" strokeWidth={1.8} fill="#f6e8b8" />
            <Circle cx="9.2" cy="10.2" r="1.1" fill={INK} />
            <Circle cx="14.8" cy="10.2" r="1.1" fill={INK} />
            <Path
              d="M8.8 14.2C9.7 15.6 11 16.2 12 16.2C13 16.2 14.3 15.6 15.2 14.2"
              stroke={INK}
              strokeWidth={1.6}
              strokeLinecap="round"
            />
          </>
        ) : kind === "nap" ? (
          <Path
            d="M18.5 14.8A7.2 7.2 0 0 1 9.2 5.5a7.3 7.3 0 1 0 9.3 9.3Z"
            stroke="#6b8aa6"
            strokeWidth={1.8}
            fill="#d2dce5"
          />
        ) : kind === "toileting" ? (
          <Path
            d="M12 4.2C12 4.2 6.8 10.4 6.8 14.3a5.2 5.2 0 0 0 10.4 0C17.2 10.4 12 4.2 12 4.2Z"
            stroke="#6b8aa6"
            strokeWidth={1.8}
            fill="#d2dce5"
          />
        ) : kind === "feeding" ? (
          <>
            <Path
              d="M4.5 12h15a7.5 7.5 0 0 1-15 0Z"
              stroke="#c46a4f"
              strokeWidth={1.8}
              fill="#f4ddd2"
            />
            <Line
              x1="8"
              y1="8.5"
              x2="10"
              y2="5.5"
              stroke="#b89880"
              strokeWidth={1.6}
              strokeLinecap="round"
            />
            <Line
              x1="14"
              y1="8.5"
              x2="16.5"
              y2="5.5"
              stroke="#b89880"
              strokeWidth={1.6}
              strokeLinecap="round"
            />
          </>
        ) : kind === "outdoor" ? (
          <>
            <Circle cx="12" cy="10.5" r="5.2" stroke="#3f5c40" strokeWidth={1.7} fill="#dde7da" />
            <Line
              x1="12"
              y1="15.7"
              x2="12"
              y2="20"
              stroke="#7a5c0f"
              strokeWidth={2}
              strokeLinecap="round"
            />
          </>
        ) : kind === "activities" || kind === "materials" ? (
          <>
            <Rect
              x="5.5"
              y="13"
              width="13"
              height="5.5"
              rx="1.5"
              stroke="#7a5c0f"
              strokeWidth={1.6}
              fill="#f6e8b8"
            />
            <Rect
              x="7.5"
              y="7.5"
              width="9"
              height="5.5"
              rx="1.5"
              stroke="#3f5c40"
              strokeWidth={1.6}
              fill="#dde7da"
            />
          </>
        ) : kind === "participation" ? (
          <>
            <Circle cx="12" cy="8.5" r="3.2" stroke="#3f5c40" strokeWidth={1.7} fill="#dde7da" />
            <Path
              d="M6.5 18.8c0-3 2.5-5.2 5.5-5.2s5.5 2.2 5.5 5.2"
              stroke="#3f5c40"
              strokeWidth={1.8}
              strokeLinecap="round"
            />
          </>
        ) : (
          <>
            <Rect
              x="6"
              y="4.5"
              width="12"
              height="15"
              rx="2"
              stroke="#b89880"
              strokeWidth={1.7}
              fill="#fffbf3"
            />
            <Line
              x1="9"
              y1="9"
              x2="15"
              y2="9"
              stroke={INK_SECONDARY}
              strokeWidth={1.5}
              strokeLinecap="round"
            />
            <Line
              x1="9"
              y1="12.5"
              x2="15"
              y2="12.5"
              stroke={INK_SECONDARY}
              strokeWidth={1.5}
              strokeLinecap="round"
            />
            <Line
              x1="9"
              y1="16"
              x2="12.5"
              y2="16"
              stroke={INK_SECONDARY}
              strokeWidth={1.5}
              strokeLinecap="round"
            />
          </>
        )}
      </Svg>
    </View>
  );
}

function ToddlerDailyLogSection({
  heading,
  paragraphs,
  routineSprites,
}: {
  heading: string;
  paragraphs: ReportPdfParagraph[];
  routineSprites?: Partial<Record<ToddlerRoutineKind, string>>;
}) {
  const text = paragraphs
    .map((paragraph) => paragraph.text)
    .filter(Boolean)
    .join("\n");
  const items = parseToddlerDailyLogItems(text);

  return (
    <View style={s.section}>
      <View minPresenceAhead={96}>
        <Text style={s.sectionHeading}>{heading}</Text>
      </View>
      <View style={s.routineGrid}>
        {items.map((item, idx) => {
          const wide =
            item.label.toLowerCase() === "other notes" ||
            item.label.toLowerCase() === "teacher comments";
          const spriteUri = routineSprites?.[item.illustration];
          return (
            <View
              key={`${item.label}-${idx}`}
              style={wide ? [s.routineCard, s.routineCardWide] : s.routineCard}
              wrap={false}
            >
              <View style={s.routineIconSlot}>
                {spriteUri ? (
                  <Image src={spriteUri} style={s.routineSprite} />
                ) : (
                  <RoutineVectorBadge kind={item.illustration} />
                )}
              </View>
              <View style={s.routineBody}>
                <Text style={s.routineLabel}>{item.label}</Text>
                <Text style={s.routineValue}>
                  {item.value || (item.details.length ? "Recorded" : "Not recorded")}
                </Text>
                {item.details.length > 0 ? (
                  <View style={s.routineDetailsList}>
                    {item.details.map((detail, di) => (
                      <View key={`${detail}-${di}`} style={s.routineDetailRow}>
                        <View style={s.routineDetailDot} />
                        <Text style={s.routineDetailText}>{detail}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function SubjectBlock({ block }: { block: Extract<ReportPdfBlock, { kind: "subject" }> }) {
  const hasRows = block.groups.some((g) => g.rows.length > 0);
  return (
    <View style={s.subjectBlock}>
      <View style={s.subjectHeadingRow} wrap={false} minPresenceAhead={84}>
        {block.index > 0 ? (
          <Text style={s.subjectIndex}>{String(block.index).padStart(2, "0")}</Text>
        ) : null}
        <Text style={s.subjectHeading}>{block.heading}</Text>
      </View>

      {hasRows ? (
        block.groups.map((group, gi) => (
          <View key={gi} style={s.topicGroup}>
            <Text style={s.topicName} minPresenceAhead={32}>
              {group.topicName}
            </Text>
            {group.rows.map((row, ri) => (
              <View key={ri} style={s.row} wrap={false}>
                <View style={s.rowLeft}>
                  <Text style={s.rowName}>{row.name}</Text>
                  {row.comment && row.comment.trim() ? (
                    <Text style={s.rowComment}>{row.comment.trim()}</Text>
                  ) : null}
                </View>
                <StatusBadge mark={row.statusMark} />
              </View>
            ))}
          </View>
        ))
      ) : (
        <Text style={s.emptyProgress}>No materials were marked during this period.</Text>
      )}

      {block.comment && block.comment.trim() ? (
        <View style={s.commentBox}>
          {block.comment
            .trim()
            .split("\n")
            .filter((l) => l.trim().length > 0)
            .map((line, li) => (
              <Text key={li} style={s.commentText}>
                {line}
              </Text>
            ))}
        </View>
      ) : null}
    </View>
  );
}

function PlainSection({
  block,
  routineSprites,
}: {
  block: Extract<ReportPdfBlock, { kind: "section" }>;
  routineSprites?: Partial<Record<ToddlerRoutineKind, string>>;
}) {
  if (block.heading.trim().toLowerCase() === "daily log") {
    return (
      <ToddlerDailyLogSection
        heading={block.heading}
        paragraphs={block.paragraphs}
        routineSprites={routineSprites}
      />
    );
  }

  return (
    <View style={s.section}>
      {block.heading ? (
        <View minPresenceAhead={64}>
          <Text style={s.sectionHeading}>{block.heading}</Text>
        </View>
      ) : null}
      {block.paragraphs.map((p, pi) => {
        if (p.field) {
          if (p.field.kind === "checklist") {
            const selected = p.field.selected;
            return (
              <View key={pi} style={s.choiceList}>
                {p.field.options.map((opt) => (
                  <ChoiceRow
                    key={opt}
                    control="check"
                    checked={selected.includes(opt)}
                    label={opt}
                  />
                ))}
              </View>
            );
          }
          const value = p.field.value;
          return (
            <View key={pi} style={s.choiceList}>
              {p.field.options.map((opt) => (
                <ChoiceRow key={opt} control="radio" checked={value === opt} label={opt} />
              ))}
            </View>
          );
        }
        if (!p.text) return null;
        return (
          <Text key={pi} style={s.paragraph}>
            {p.text}
          </Text>
        );
      })}
    </View>
  );
}

function TermSkillGroupCard({ group }: { group: ReturnType<typeof termSkillsForDisplay>[number] }) {
  return (
    <View style={s.skillGroupWrap}>
      <Text style={s.skillGroupHeading}>{group.label}</Text>
      <View style={s.skillTable}>
        {group.rows.map((row, rowIndex) => {
          const isLast = rowIndex === group.rows.length - 1;
          return (
            <View
              key={row.id}
              style={isLast ? [s.skillRow, s.skillRowLast] : s.skillRow}
              wrap={false}
            >
              <Text style={s.skillLabel}>{row.label}</Text>
              <Text style={row.value ? s.skillValueRated : s.skillValueUnrated}>
                {row.value || "Not rated"}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function TermSkillsBlock({ block }: { block: Extract<ReportPdfBlock, { kind: "term_skills" }> }) {
  const [firstGroup, ...restGroups] = block.groups;
  return (
    <View style={s.section}>
      {firstGroup ? (
        <View wrap={firstGroup.rows.length > 14}>
          <Text style={s.sectionHeading}>{block.heading}</Text>
          <TermSkillGroupCard group={firstGroup} />
        </View>
      ) : (
        <Text style={s.sectionHeading}>{block.heading}</Text>
      )}
      {restGroups.map((group) => (
        <TermSkillGroupCard key={group.label} group={group} />
      ))}
      {block.notes.map((note, index) => (
        <Text key={index} style={s.paragraph}>
          {note}
        </Text>
      ))}
    </View>
  );
}

function ExamGradesBlock({ block }: { block: Extract<ReportPdfBlock, { kind: "exam_grades" }> }) {
  return (
    <View style={s.section}>
      <View minPresenceAhead={96}>
        <Text style={s.sectionHeading}>{block.heading}</Text>
      </View>
      {!block.summary ? (
        <Text style={s.emptyProgress}>No exam grades were recorded for this term.</Text>
      ) : (
        <View>
          {block.summary.rows?.length ? (
            <View style={s.examTable}>
              <View style={[s.examRow, s.examHeader]} wrap={false}>
                {["Subject", "CA /40", "Class participation /20", "AFL /40", "Total /100"].map(
                  (label, index) => (
                    <Text
                      key={label}
                      style={[
                        s.examCell,
                        s.examHeaderText,
                        { flex: index === 0 ? 2.1 : index === 2 ? 1.35 : 0.9 },
                      ]}
                    >
                      {label}
                    </Text>
                  )
                )}
              </View>
              {(block.summary.rows ?? []).map((row, index, rows) => {
                const isLast = index === rows.length - 1;
                return (
                  <View
                    key={`${row.subject}-${row.assessmentName}-${index}`}
                    style={isLast ? [s.examRow, s.examRowLast] : s.examRow}
                    wrap={false}
                  >
                    <View style={[s.examCell, { flex: 2.1 }]}>
                      <Text style={s.examSubjectTitle}>{row.subject}</Text>
                      {row.assessmentName?.trim() ? (
                        <Text style={s.examAssessmentSub}>{row.assessmentName.trim()}</Text>
                      ) : null}
                    </View>
                    {[
                      { val: row.caScore, flex: 0.9, bold: false },
                      { val: row.classParticipationScore, flex: 1.35, bold: false },
                      { val: row.aflScore, flex: 0.9, bold: false },
                      { val: row.total, flex: 0.9, bold: true },
                    ].map((cell, column) => (
                      <Text
                        key={column}
                        style={[
                          s.examCell,
                          {
                            flex: cell.flex,
                            fontFamily: cell.bold ? "Helvetica-Bold" : "Helvetica",
                          },
                        ]}
                      >
                        {cell.val ?? "—"}
                      </Text>
                    ))}
                  </View>
                );
              })}
            </View>
          ) : null}
          <View style={s.examSummaryCard} wrap={false}>
            <Text style={s.examSummaryHeadline}>
              Overall average: {block.summary.averagePercentage}%
              {block.summary.overallGradeLabel
                ? ` · Overall grade: ${block.summary.overallGradeLabel}`
                : ""}
            </Text>
            {formatDaysAttended(block.summary.attendance) ? (
              <Text style={s.examSummaryComment}>
                Days attended: {formatDaysAttended(block.summary.attendance)}
              </Text>
            ) : null}
            <Text style={s.examSummaryComment}>
              Comments: {block.summary.comment?.trim() || "—"}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

function MediaSection({ media }: { media: ReportMediaItem[] }) {
  if (media.length === 0) return null;
  return (
    <View style={s.section}>
      <Text style={s.sectionHeading} minPresenceAhead={60}>
        Media
      </Text>
      <View style={s.mediaGrid}>
        {media.map((item) => (
          <View key={item.id} style={s.mediaCard} wrap={false}>
            {item.kind === "photo" && item.url ? (
              <Image src={item.url} style={s.mediaImage} />
            ) : (
              <View style={s.mediaVideoPlaceholder}>
                <Text style={s.emptyProgress}>
                  {item.kind === "video"
                    ? "Video included in the online report"
                    : "Photo unavailable"}
                </Text>
              </View>
            )}
            {item.caption ? <Text style={s.mediaCaption}>{item.caption}</Text> : null}
          </View>
        ))}
      </View>
    </View>
  );
}

function LegacyBodyBlocks({ body }: { body: string }) {
  const chunks = body.split(/\n{2,}/).filter((chunk) => chunk.trim().length > 0);
  return (
    <View>
      {chunks.map((chunk, i) => {
        const cleaned = chunk.replace(/<[^>]+>/g, "").trim();
        if (!cleaned) return null;
        const headingMatch = cleaned.match(/^#\s+(.+?)(?:\n([\s\S]*))?$/);
        if (headingMatch) {
          const headingText = headingMatch[1].trim();
          const bodyRest = headingMatch[2]?.trim();
          return (
            <View key={i} style={s.section}>
              <Text style={s.sectionHeading} minPresenceAhead={32}>
                {headingText}
              </Text>
              {bodyRest ? <Text style={s.paragraph}>{bodyRest}</Text> : null}
            </View>
          );
        }
        return (
          <Text key={i} style={s.paragraph}>
            {cleaned}
          </Text>
        );
      })}
    </View>
  );
}

export function ReportDocument({ data }: { data: ReportPdfData }) {
  const hasBlocks =
    data.blocks.length > 0 &&
    data.blocks.some(
      (b) =>
        b.kind === "subject" ||
        b.kind === "exam_grades" ||
        b.kind === "term_skills" ||
        b.paragraphs.some((p) => p.field || p.text.length > 0) ||
        b.heading.length > 0
    );

  const periodMeta = formatReportPeriodDisplay(data);
  const observedBy = data.observedBy?.trim() || null;
  const brand = getSchoolBranding(data.schoolName);
  const footerBrandNote = brand ? ` · Questions? ${brand.contactEmail}` : "";

  return (
    <Document title={`${data.studentName} — ${data.title || "Report"}`} author="Mitable">
      <Page size="LETTER" style={s.page}>
        <View style={s.footer} fixed>
          <Text style={s.footerText} render={() => `Prepared with Mitable${footerBrandNote}`} />
          <Text
            style={s.footerText}
            render={({ pageNumber, totalPages }) =>
              totalPages > 1 ? `Page ${pageNumber} of ${totalPages}` : ""
            }
          />
        </View>

        <View style={s.headerBanner}>
          {data.logoUrl ? (
            <View style={s.logoWrap}>
              <Image src={data.logoUrl} style={s.logo} />
            </View>
          ) : data.schoolName?.trim() ? (
            <Text style={s.schoolNameFallback}>{data.schoolName.trim()}</Text>
          ) : null}

          <Text style={s.eyebrow}>{formatReportKindEyebrow(data.reportType)}</Text>
          <Text style={s.title}>{data.title?.trim() || "Report"}</Text>

          <View style={s.metaGrid}>
            <View style={s.metaItem}>
              <Text style={s.metaLabel}>Student: </Text>
              <Text style={s.metaValue}>{data.studentName}</Text>
            </View>
            {periodMeta ? (
              <View style={s.metaItem}>
                <Text style={s.metaLabel}>{periodMeta.label}</Text>
                <Text style={s.metaValue}>{periodMeta.value}</Text>
              </View>
            ) : null}
            {data.classroom?.trim() ? (
              <View style={s.metaItem}>
                <Text style={s.metaLabel}>Classroom: </Text>
                <Text style={s.metaValue}>{data.classroom.trim()}</Text>
              </View>
            ) : null}
            {observedBy ? (
              <View style={s.metaItem}>
                <Text style={s.metaLabel}>Observed by: </Text>
                <Text style={s.metaValue}>{observedBy}</Text>
              </View>
            ) : null}
          </View>
        </View>

        {hasBlocks ? (
          data.blocks.map((block, bi) =>
            block.kind === "subject" ? (
              <SubjectBlock key={`${block.index}-${block.heading}-${bi}`} block={block} />
            ) : block.kind === "term_skills" ? (
              <TermSkillsBlock key={`${block.heading}-${bi}`} block={block} />
            ) : block.kind === "exam_grades" ? (
              <ExamGradesBlock key={`${block.heading}-${bi}`} block={block} />
            ) : (
              <PlainSection
                key={`${block.heading}-${bi}`}
                block={block}
                routineSprites={data.routineSprites}
              />
            )
          )
        ) : data.body ? (
          <LegacyBodyBlocks body={data.body} />
        ) : null}

        <MediaSection media={data.media} />
      </Page>
    </Document>
  );
}
