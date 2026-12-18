"use client";

import * as React from "react";
import { Check, MessageSquare, Plus, Trash2, X } from "lucide-react";
import type { ReportDetail, ReportSection } from "../data";
import type { SectionMetaEntry } from "@/lib/report-templates/sections";
import {
  decodeFieldPayload,
  encodeChecklist,
  encodeSingleSelect,
  fieldPayloadToReadableText,
  inferChecklistSelections,
  inferSingleSelect,
  plainTextToReportParagraphHtml,
} from "@/lib/reports/template-field-payload";
import { firstOpenParagraphIndex } from "@/lib/reports/section-paragraph-slots";
import { decodeProgressTopic, type ProgressTopicRow } from "@/lib/reports/progress-topic-payload";
import { decodeExamGrades } from "@/lib/reports/exam-grades-payload";
import { isTopicCommentsHeading } from "@/lib/reports/default-classroom-report";
import { STATUS_COLOR, STATUS_LABEL, statusToMark } from "@/components/montessori/data";
import { ToastBus } from "../primitives";
import { Bolt } from "./icons";
import { ToddlerDailyLogSummary } from "@/components/montessori/toddler-daily-log-summary";
import { TermSkillsField } from "./term-skills-field";
import { ExamGradeSummary } from "@/components/montessori/exam-grade-summary";
import { isDirectorComment } from "@/lib/reports/director-comment";
import { withoutEmptyDataSections } from "@/lib/reports/empty-data-sections";
import { getSchoolBranding } from "@/lib/branding/school";

const COMING_SOON = "Editing this section is coming soon — chat assistant will land first.";
const toast = (msg = COMING_SOON) => ToastBus.push({ message: msg });

type ReportPaneProps = {
  detail: ReportDetail;
  onChange: (next: ReportDetail) => void;
  studentName?: string;
  reportType?: string;
  periodLabel?: string | null;
  schoolName?: string | null;
  plainTextEditing?: boolean;
  canEditDirectorComment?: boolean;
  /** True while POST /draft is filling the report from capture — blocks edits on this pane only. */
  isDrafting?: boolean;
  /** Aborts the in-flight /draft request (client-side); optional for tests. */
  onCancelDrafting?: () => void;
  /** When the user clicks "Discuss" on a paragraph, scope the chat to it. */
  onDiscussParagraph?: (sectionId: string, paragraphId: string) => void;
  /**
   * Accept the ghostEdit attached to a section: appends ghost.html as a new
   * paragraph + clears the slot. The parent records the editorial action on
   * the originating chat message row.
   */
  onAcceptGhostEdit?: (sectionId: string) => void;
  /** Dismiss the ghostEdit attached to a section: clears the slot, no append. */
  onDismissGhostEdit?: (sectionId: string) => void;
  /** Present a finished report without letting anyone change it. */
  readOnly?: boolean;
  /**
   * The child has SEN support but no SEN progress marked for this report's
   * period. `href` links to where it can be marked (null hides the link).
   */
  senMarkingMissing?: { href: string | null; deadline: string | null } | null;
  /** Replaces the read-only results table, e.g. with an editor for the saved scores. */
  renderExamGrades?: (args: {
    heading: string;
    html: string;
    sectionId: string;
  }) => React.ReactNode;
};

function newId(prefix: string) {
  // Stable enough for in-session ids; persistence will assign real ones.
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function ReportPane({
  detail,
  onChange,
  studentName,
  reportType,
  periodLabel,
  schoolName,
  plainTextEditing = false,
  canEditDirectorComment = false,
  isDrafting = false,
  onCancelDrafting,
  onDiscussParagraph,
  onAcceptGhostEdit,
  onDismissGhostEdit,
  readOnly = false,
  renderExamGrades,
  senMarkingMissing = null,
}: ReportPaneProps) {
  const brand = getSchoolBranding(schoolName);
  const logoSrc = detail.templateLogoUrl || brand?.logoPath || null;
  const kindLabel = reportType
    ? reportType.trim().toLowerCase() === "project"
      ? "Project letter"
      : reportType.trim().toLowerCase() === "major"
        ? "Term report"
        : reportType.trim().toLowerCase() === "sen"
          ? "SEN report"
          : `${reportType} report`
    : null;
  const [addingSection, setAddingSection] = React.useState(false);
  // ID of a paragraph that should grab focus on next render (e.g. the empty
  // paragraph in a freshly-created section).
  const [pendingFocusParagraphId, setPendingFocusParagraphId] = React.useState<string | null>(null);

  const onTitleChange = (title: string) => onChange({ ...detail, title });

  const onParagraphCommit = React.useCallback(
    (sectionId: string, paragraphId: string, html: string) => {
      const sections = detail.sections.map((section) => {
        if (section.id !== sectionId) return section;
        const paragraphs = section.paragraphs.map((p) =>
          p.id === paragraphId ? { ...p, html } : p
        );
        return { ...section, paragraphs };
      });
      onChange({ ...detail, sections });
    },
    [detail, onChange]
  );

  const onCreateSection = (heading: string) => {
    const trimmed = heading.trim();
    if (!trimmed) {
      setAddingSection(false);
      return;
    }
    const paragraphId = newId("p");
    const section: ReportSection = {
      id: newId("s"),
      heading: trimmed,
      paragraphs: [{ id: paragraphId, html: "" }],
    };
    onChange({ ...detail, sections: [...detail.sections, section] });
    setAddingSection(false);
    setPendingFocusParagraphId(paragraphId);
  };

  const onDeleteSection = (...sectionIds: string[]) => {
    const sections = detail.sections.filter((s) => !sectionIds.includes(s.id));
    onChange({ ...detail, sections });
  };

  const onDeleteParagraph = (sectionId: string, paragraphId: string) => {
    const sections = detail.sections.map((section) => {
      if (section.id !== sectionId) return section;
      const paragraphs = section.paragraphs.filter((p) => p.id !== paragraphId);
      return { ...section, paragraphs };
    });
    onChange({ ...detail, sections });
  };

  const clearPendingFocus = React.useCallback(() => setPendingFocusParagraphId(null), []);

  const sectionMeta = detail.templateSectionMeta ?? {};

  const sectionGroups = React.useMemo(
    () => groupReportSections(withoutEmptyDataSections(detail.sections, sectionMeta), sectionMeta),
    [detail.sections, sectionMeta]
  );

  const pane = (
    <main className="rd-pane rd-report-pane">
      <div className="rd-report-scroll scroll-quiet">
        {senMarkingMissing && !readOnly ? (
          <div className="rd-sen-banner" role="note">
            <p>
              {studentName ? `${studentName} has` : "This child has"} SEN support, but no SEN
              progress has been marked for this term, so the report has no SEN section.
              {senMarkingMissing.deadline
                ? ` Only marks dated on or before ${senMarkingMissing.deadline}, the end of the term, appear on this report.`
                : null}
            </p>
            {senMarkingMissing.href ? (
              <a href={senMarkingMissing.href} className="rd-sen-banner-link">
                Mark SEN progress
              </a>
            ) : (
              <p className="rd-sen-banner-hint">
                The class teacher can mark it on the Progress page.
              </p>
            )}
          </div>
        ) : null}
        <article className="rd-report-paper">
          {logoSrc ? (
            <img src={logoSrc} alt={brand?.name || schoolName || ""} className="rd-report-logo" />
          ) : null}
          {kindLabel ? <p className="rd-label-cap rd-report-eyebrow">{kindLabel}</p> : null}
          <input
            className="rd-report-title-input"
            value={detail.title}
            onChange={(e) => onTitleChange(e.target.value)}
            spellCheck={false}
            readOnly={readOnly}
            aria-label="Report title"
          />
          <h1 className="rd-report-title-print" aria-hidden="true">
            {detail.title || "Report"}
          </h1>

          <div className="rd-report-identity">
            {studentName ? (
              <p className="rd-report-identity-line">
                <span className="rd-report-identity-label">Student: </span>
                {studentName}
              </p>
            ) : null}
            {periodLabel ? (
              <p className="rd-report-identity-line">
                <span className="rd-report-identity-label">Period: </span>
                {periodLabel}
              </p>
            ) : detail.dayLabel ? (
              <p className="rd-report-identity-line">
                <span className="rd-report-identity-label">Date: </span>
                {detail.dayLabel}
              </p>
            ) : null}
            {detail.classroom ? (
              <p className="rd-report-identity-line">
                <span className="rd-report-identity-label">Classroom: </span>
                {detail.classroom}
              </p>
            ) : null}
            <p className="rd-report-identity-line">
              <span className="rd-report-identity-label">Observed by: </span>
              {detail.observer}
            </p>
          </div>

          {sectionGroups.map((group) =>
            group.type === "subject" ? (
              <SubjectTopicBlock
                key={group.grid.id}
                index={group.index}
                readOnly={readOnly}
                gridSection={group.grid}
                commentsSection={group.comments}
                fieldMeta={sectionMeta[group.grid.heading]}
                pendingFocusParagraphId={pendingFocusParagraphId}
                onParagraphFocused={clearPendingFocus}
                onParagraphCommit={onParagraphCommit}
                onDeleteSection={onDeleteSection}
                onDeleteParagraph={onDeleteParagraph}
                onDiscussParagraph={onDiscussParagraph}
                onAcceptGhostEdit={onAcceptGhostEdit}
                onDismissGhostEdit={onDismissGhostEdit}
              />
            ) : (
              <SectionBlock
                key={group.section.id}
                section={group.section}
                readOnly={readOnly}
                renderExamGrades={renderExamGrades}
                plainTextEditing={plainTextEditing}
                fieldMeta={sectionMeta[group.section.heading]}
                canEditDirectorComment={canEditDirectorComment}
                pendingFocusParagraphId={pendingFocusParagraphId}
                onParagraphFocused={clearPendingFocus}
                onParagraphCommit={(paragraphId, html) =>
                  onParagraphCommit(group.section.id, paragraphId, html)
                }
                onDelete={() => onDeleteSection(group.section.id)}
                onDeleteParagraph={(paragraphId) =>
                  onDeleteParagraph(group.section.id, paragraphId)
                }
                onDiscussParagraph={
                  onDiscussParagraph
                    ? (paragraphId) => onDiscussParagraph(group.section.id, paragraphId)
                    : undefined
                }
                onAcceptGhostEdit={
                  onAcceptGhostEdit ? () => onAcceptGhostEdit(group.section.id) : undefined
                }
                onDismissGhostEdit={
                  onDismissGhostEdit ? () => onDismissGhostEdit(group.section.id) : undefined
                }
              />
            )
          )}

          {detail.media?.length ? (
            <section className="mt-8">
              <h2 className="text-lg font-semibold text-ink">Media</h2>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                {detail.media.map((item) => (
                  <figure
                    key={item.id}
                    className="overflow-hidden rounded-xl border border-border bg-canvas"
                  >
                    <div className="aspect-[4/3] bg-muted">
                      {item.url && item.kind === "photo" ? (
                        <img
                          src={item.url}
                          alt={item.caption || "Daily log media"}
                          className="h-full w-full object-cover"
                        />
                      ) : item.url ? (
                        <video
                          src={item.url}
                          controls
                          playsInline
                          className="h-full w-full object-cover"
                        />
                      ) : null}
                    </div>
                    {item.caption ? (
                      <figcaption className="px-3 py-2 text-sm text-ink-secondary">
                        {item.caption}
                      </figcaption>
                    ) : null}
                  </figure>
                ))}
              </div>
            </section>
          ) : null}

          {readOnly ? null : addingSection ? (
            <NewSectionPrompt onCreate={onCreateSection} onCancel={() => setAddingSection(false)} />
          ) : (
            <button type="button" className="rd-add-section" onClick={() => setAddingSection(true)}>
              <Plus size={13} strokeWidth={2} />
              Add section
            </button>
          )}

          <p className="rd-report-paper-footer">
            Prepared with Mitable
            {brand ? ` · Questions? ${brand.contactEmail}` : ""}
          </p>
        </article>
      </div>

      {isDrafting ? (
        <div
          className="rd-report-loading-overlay"
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label="Report loading"
        >
          <div className="rd-report-loading-card">
            <span className="rd-report-loading-spinner" aria-hidden />
            <p>Report loading</p>
            {onCancelDrafting ? (
              <button type="button" className="rd-report-loading-cancel" onClick={onCancelDrafting}>
                Stop drafting
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </main>
  );
  // A disabled fieldset stops every checkbox, radio and text box in a finished report.
  return readOnly ? (
    <fieldset disabled className="rd-readonly-scope">
      {pane}
    </fieldset>
  ) : (
    pane
  );
}

function NewSectionPrompt({
  onCreate,
  onCancel,
}: {
  onCreate: (heading: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = React.useState("");
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <div className="rd-new-section-prompt" role="group" aria-label="New section">
      <div className="rd-new-section-row">
        <span className="rd-section-heading">New section</span>
        <input
          ref={inputRef}
          className="rd-new-section-input"
          value={value}
          placeholder="e.g. Outdoor, Math, Practical life"
          aria-label="New section heading"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onCreate(value);
            } else if (e.key === "Escape") {
              e.preventDefault();
              onCancel();
            }
          }}
          onBlur={() => {
            // Blur cancels if nothing has been typed; otherwise commit.
            if (!value.trim()) onCancel();
            else onCreate(value);
          }}
        />
      </div>
      <div className="rd-new-section-hint">
        <span>
          <span className="rd-kbd">Enter</span> to create · <span className="rd-kbd">Esc</span> to
          cancel
        </span>
      </div>
    </div>
  );
}

function TemplateChecklistField({
  heading,
  options,
  html,
  onCommit,
}: {
  heading: string;
  options: string[];
  html: string;
  onCommit: (next: string) => void;
}) {
  const decoded = decodeFieldPayload(html);
  const selected =
    decoded.kind === "checklist"
      ? decoded.selected
      : decoded.kind === "legacy_prose"
        ? inferChecklistSelections(decoded.html, options)
        : [];

  const toggle = (opt: string) => {
    const nextSel = selected.includes(opt) ? selected.filter((x) => x !== opt) : [...selected, opt];
    onCommit(encodeChecklist(nextSel));
  };

  return (
    <fieldset className="rd-template-field">
      <legend className="sr-only">{heading} — checklist</legend>
      <ul className="rd-template-field-list">
        {options.map((opt) => (
          <li key={opt}>
            <label className="rd-template-field-row">
              <input
                type="checkbox"
                checked={selected.includes(opt)}
                onChange={() => toggle(opt)}
              />
              <span>{opt}</span>
            </label>
          </li>
        ))}
      </ul>
      <p className="rd-template-field-hint">
        Pick any that apply. Your choices save automatically.
      </p>
    </fieldset>
  );
}

function TemplateSingleSelectField({
  heading,
  options,
  html,
  radioName,
  onCommit,
}: {
  heading: string;
  options: string[];
  html: string;
  radioName: string;
  onCommit: (next: string) => void;
}) {
  const decoded = decodeFieldPayload(html);
  const value =
    decoded.kind === "single_select"
      ? decoded.value
      : decoded.kind === "legacy_prose"
        ? inferSingleSelect(decoded.html, options)
        : null;

  return (
    <fieldset className="rd-template-field">
      <legend className="sr-only">{heading} — choose one</legend>
      <ul className="rd-template-field-list">
        {options.map((opt) => (
          <li key={opt}>
            <label className="rd-template-field-row">
              <input
                type="radio"
                name={radioName}
                checked={value === opt}
                onChange={() => onCommit(encodeSingleSelect(opt))}
              />
              <span>{opt}</span>
            </label>
          </li>
        ))}
      </ul>
      <p className="rd-template-field-hint">Choose one option. Your choice saves automatically.</p>
    </fieldset>
  );
}

function ProgressTopicGrid({
  heading,
  html,
  variant = "table",
}: {
  heading: string;
  html: string;
  variant?: "table" | "subject";
}) {
  const rows = decodeProgressTopic(html) ?? [];
  if (variant === "subject") {
    return <SubjectProgressList heading={heading} rows={rows} />;
  }
  return (
    <div className="rd-template-field rd-progress-topic" aria-readonly>
      <p className="sr-only">{heading} — progress grid</p>
      {rows.length === 0 ? (
        <p
          className="rd-template-hardcoded-body"
          style={{ fontStyle: "italic", color: "var(--color-ink-muted)" }}
        >
          No materials were marked during this period.
        </p>
      ) : (
        <table className="rd-progress-topic-table">
          <thead>
            <tr>
              <th scope="col">Material</th>
              <th scope="col">Status</th>
              <th scope="col">Note</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <ProgressTopicTableRow key={row.subtopicId} row={row} />
            ))}
          </tbody>
        </table>
      )}
      <p className="rd-template-field-hint">
        Pulled from progress marks during this report&rsquo;s period — edit comments below each
        topic.
      </p>
    </div>
  );
}

/** Group flat rows by topicName for the Greenhouse-style subject layout. */
function groupRowsByTopic(
  rows: ProgressTopicRow[]
): Array<{ topicName: string; rows: ProgressTopicRow[] }> {
  const order: string[] = [];
  const map = new Map<string, ProgressTopicRow[]>();
  for (const row of rows) {
    const key = row.topicName?.trim() || "Uncategorized";
    if (!map.has(key)) {
      map.set(key, []);
      order.push(key);
    }
    map.get(key)!.push(row);
  }
  return order.map((topicName) => ({ topicName, rows: map.get(topicName)! }));
}

function SubjectProgressList({ heading, rows }: { heading: string; rows: ProgressTopicRow[] }) {
  const groups = groupRowsByTopic(rows);
  return (
    <div className="rd-subject-markings" aria-readonly>
      <p className="sr-only">{heading} — progress markings</p>
      {rows.length === 0 ? (
        <p className="rd-subject-empty">No materials were marked during this period.</p>
      ) : (
        groups.map((group) => (
          <div key={group.topicName} className="rd-subject-topic-group">
            <div className="rd-subject-topic-name">{group.topicName}</div>
            <ul className="rd-subject-row-list">
              {group.rows.map((row) => (
                <li key={row.subtopicId} className="rd-subject-row">
                  <div className="rd-subject-row-main">
                    <span className="rd-subject-row-name">{row.name}</span>
                    {row.comment?.trim() ? (
                      <span className="rd-subject-row-comment">{row.comment.trim()}</span>
                    ) : null}
                  </div>
                  <ProgressStatusBadge row={row} />
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </div>
  );
}

function ProgressStatusBadge({ row }: { row: ProgressTopicRow }) {
  const mark = statusToMark(row.status);
  return (
    <span
      className="rd-subject-badge"
      style={{
        background: STATUS_COLOR[mark],
        color: "var(--color-ink)",
        border: "1px solid var(--color-border)",
      }}
    >
      {STATUS_LABEL[mark]}
    </span>
  );
}

function ProgressTopicTableRow({ row }: { row: ProgressTopicRow }) {
  const mark = statusToMark(row.status);
  return (
    <tr>
      <td>{row.name}</td>
      <td>
        <span
          className="rd-progress-topic-badge"
          style={{
            background: STATUS_COLOR[mark],
            border: "1px solid var(--color-border)",
          }}
        >
          {STATUS_LABEL[mark]}
        </span>
      </td>
      <td>{row.comment?.trim() || "—"}</td>
    </tr>
  );
}

function ExamGradesTable({ html }: { html: string }) {
  const summary = decodeExamGrades(html);
  return (
    <div className="rd-template-field rd-progress-topic" aria-readonly>
      {summary ? (
        <ExamGradeSummary summary={summary} />
      ) : (
        <p style={{ margin: 0, color: "var(--color-ink-muted)", fontStyle: "italic" }}>
          No exam grades were recorded for this term.
        </p>
      )}
      <p className="rd-template-field-hint">Snapshot from Grades for this end-of-term report.</p>
    </div>
  );
}

type SectionGroup =
  | {
      type: "subject";
      index: number;
      grid: ReportSection;
      comments?: ReportSection;
    }
  | { type: "plain"; section: ReportSection };

function groupReportSections(
  sections: ReportSection[],
  sectionMeta: Record<string, SectionMetaEntry | undefined>
): SectionGroup[] {
  const groups: SectionGroup[] = [];
  let subjectIndex = 0;
  for (let i = 0; i < sections.length; i++) {
    const section = sections[i];
    const meta = sectionMeta[section.heading];
    if (meta?.type === "progress_topic") {
      const next = sections[i + 1];
      const comments = next && isTopicCommentsHeading(next.heading) ? next : undefined;
      if (comments) i++;
      if (!meta.sen) subjectIndex++;
      groups.push({ type: "subject", index: meta.sen ? 0 : subjectIndex, grid: section, comments });
      continue;
    }
    groups.push({ type: "plain", section });
  }
  return groups;
}

function SectionDeleteControl({ heading, onDelete }: { heading: string; onDelete: () => void }) {
  const [confirmingDelete, setConfirmingDelete] = React.useState(false);
  return (
    <div className="rd-section-actions">
      {confirmingDelete ? (
        <span className="rd-section-confirm" role="group" aria-label="Confirm delete section">
          <span className="rd-section-confirm-label">Delete this section?</span>
          <button
            type="button"
            className="rd-section-confirm-btn rd-section-confirm-yes"
            onClick={() => {
              onDelete();
              ToastBus.push({ message: `Deleted "${heading}" section` });
            }}
            aria-label="Confirm delete"
          >
            <Check size={12} strokeWidth={2.5} />
            Delete
          </button>
          <button
            type="button"
            className="rd-section-confirm-btn"
            onClick={() => setConfirmingDelete(false)}
            aria-label="Cancel delete"
          >
            <X size={12} strokeWidth={2.5} />
            Cancel
          </button>
        </span>
      ) : (
        <button
          type="button"
          className="rd-section-delete"
          onClick={() => setConfirmingDelete(true)}
          aria-label={`Delete ${heading} section`}
          title="Delete section"
        >
          <Trash2 size={12} strokeWidth={2} />
        </button>
      )}
    </div>
  );
}

function SubjectTopicBlock({
  index,
  gridSection,
  commentsSection,
  fieldMeta,
  pendingFocusParagraphId,
  onParagraphFocused,
  onParagraphCommit,
  onDeleteSection,
  onAcceptGhostEdit,
  onDismissGhostEdit,
  readOnly = false,
}: {
  index: number;
  gridSection: ReportSection;
  commentsSection?: ReportSection;
  fieldMeta?: SectionMetaEntry;
  pendingFocusParagraphId: string | null;
  onParagraphFocused: () => void;
  onParagraphCommit: (sectionId: string, paragraphId: string, html: string) => void;
  onDeleteSection: (...sectionIds: string[]) => void;
  onDeleteParagraph: (sectionId: string, paragraphId: string) => void;
  onDiscussParagraph?: (sectionId: string, paragraphId: string) => void;
  onAcceptGhostEdit?: (sectionId: string) => void;
  onDismissGhostEdit?: (sectionId: string) => void;
  readOnly?: boolean;
}) {
  const gridHtml = gridSection.paragraphs[0]?.html ?? "";
  const commentPara = commentsSection?.paragraphs[0];
  const commentHtml = commentPara?.html ?? "";
  const commentEmpty = !commentHtml.replace(/<[^>]+>/g, "").trim();

  return (
    <section className="rd-subject-block">
      <div className="rd-section-heading-row">
        <h2 className="rd-subject-heading">
          {index > 0 ? (
            <span className="rd-subject-index">{String(index).padStart(2, "0")}</span>
          ) : null}
          {gridSection.heading}
        </h2>
        {readOnly ? null : (
          <SectionDeleteControl
            heading={gridSection.heading}
            onDelete={() => {
              // The subject's comments belong to it, so they go too.
              onDeleteSection(gridSection.id, ...(commentsSection ? [commentsSection.id] : []));
            }}
          />
        )}
      </div>

      {fieldMeta?.type === "progress_topic" ? (
        <ProgressTopicGrid heading={gridSection.heading} html={gridHtml} variant="subject" />
      ) : null}

      {commentsSection && commentPara ? (
        <div className="rd-subject-comments">
          {readOnly ? (
            <div
              className="rd-comment-field rd-para-text"
              aria-label={`Comments for ${gridSection.heading}`}
              dangerouslySetInnerHTML={{ __html: commentHtml }}
            />
          ) : (
            <EditableParagraph
              html={commentHtml}
              ariaLabel={`Comments for ${gridSection.heading}`}
              placeholder={commentEmpty ? "Leave a comment" : undefined}
              className="rd-comment-field"
              autoFocus={pendingFocusParagraphId === commentPara.id}
              onAutoFocused={onParagraphFocused}
              onCommit={(next) => onParagraphCommit(commentsSection.id, commentPara.id, next)}
            />
          )}
          {commentsSection.ghostEdit ? (
            <GhostSuggestionBlock
              ghost={commentsSection.ghostEdit}
              onAcceptGhostEdit={
                onAcceptGhostEdit ? () => onAcceptGhostEdit(commentsSection.id) : undefined
              }
              onDismissGhostEdit={
                onDismissGhostEdit ? () => onDismissGhostEdit(commentsSection.id) : undefined
              }
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function TemplateHardcodedField({
  heading,
  html,
  hint,
}: {
  heading: string;
  html: string;
  /** When set, replaces the default “fixed school text” hint (e.g. curriculum blocks). */
  hint?: string;
}) {
  const trimmed = html.replace(/<[^>]+>/g, "").trim();
  return (
    <div className="rd-template-field rd-template-hardcoded" aria-readonly>
      <p className="sr-only">{heading} — fixed school text</p>
      {trimmed ? (
        <div
          className="rd-template-hardcoded-body"
          dangerouslySetInnerHTML={{ __html: html || "" }}
        />
      ) : (
        <p
          className="rd-template-hardcoded-body"
          style={{ fontStyle: "italic", color: "var(--color-ink-muted)" }}
        >
          No fixed text is stored for this section yet (check the template in admin).
        </p>
      )}
      <p className="rd-template-field-hint">
        {hint ?? "Fixed text from your school’s report template — not edited here."}
      </p>
    </div>
  );
}

function SectionBlock({
  section,
  plainTextEditing = false,
  fieldMeta,
  canEditDirectorComment = false,
  readOnly = false,
  renderExamGrades,
  pendingFocusParagraphId,
  onParagraphFocused,
  onParagraphCommit,
  onDelete,
  onDeleteParagraph,
  onDiscussParagraph,
  onAcceptGhostEdit,
  onDismissGhostEdit,
}: {
  section: ReportSection;
  plainTextEditing?: boolean;
  fieldMeta?: SectionMetaEntry;
  canEditDirectorComment?: boolean;
  readOnly?: boolean;
  renderExamGrades?: (args: {
    heading: string;
    html: string;
    sectionId: string;
  }) => React.ReactNode;
  pendingFocusParagraphId: string | null;
  onParagraphFocused: () => void;
  onParagraphCommit: (paragraphId: string, html: string) => void;
  onDelete: () => void;
  onDeleteParagraph: (paragraphId: string) => void;
  onDiscussParagraph?: (paragraphId: string) => void;
  onAcceptGhostEdit?: () => void;
  onDismissGhostEdit?: () => void;
}) {
  const [confirmingDeleteParagraphId, setConfirmingDeleteParagraphId] = React.useState<
    string | null
  >(null);
  const directorSection = isDirectorComment(section.heading, fieldMeta);
  const showGhost = !!section.ghostEdit && !directorSection;
  const ghostOpenParagraphIndex = showGhost
    ? firstOpenParagraphIndex(section.paragraphs, fieldMeta)
    : null;
  const radioGroupName = React.useId();
  const dailyLogSection = section.heading.trim().toLowerCase() === "daily log";
  // Any section can be removed from this report in edit mode, data-driven ones
  // included. The director's comment stays with whoever may edit it.
  const lockedSection = directorSection && !canEditDirectorComment;

  return (
    <div className="rd-section">
      <div className="rd-section-heading-row">
        <div className="rd-section-heading">{section.heading}</div>
        {!lockedSection && !readOnly ? (
          <SectionDeleteControl heading={section.heading} onDelete={onDelete} />
        ) : null}
      </div>

      {section.paragraphs.map((p, paraIndex) => {
        if (showGhost && ghostOpenParagraphIndex === paraIndex && section.ghostEdit) {
          return (
            <GhostSuggestionBlock
              key={`ghost-${p.id}`}
              ghost={section.ghostEdit}
              onAcceptGhostEdit={onAcceptGhostEdit}
              onDismissGhostEdit={onDismissGhostEdit}
            />
          );
        }

        const structuredFirst =
          paraIndex === 0 &&
          fieldMeta &&
          (fieldMeta.type === "checklist" ||
            fieldMeta.type === "single_select" ||
            fieldMeta.type === "term_skills");
        const serverFilledFirst =
          paraIndex === 0 &&
          (directorSection ||
            dailyLogSection ||
            fieldMeta?.type === "hardcoded" ||
            fieldMeta?.type === "curriculum" ||
            fieldMeta?.type === "progress_topic" ||
            fieldMeta?.type === "term_history" ||
            fieldMeta?.type === "exam_grades");
        const hideParagraphDelete = structuredFirst || serverFilledFirst || directorSection;

        return (
          <div className="rd-para-block" key={p.id}>
            <div className="rd-para-actions" hidden={readOnly}>
              {confirmingDeleteParagraphId === p.id ? (
                <span
                  className="rd-para-confirm"
                  role="group"
                  aria-label="Confirm delete paragraph"
                >
                  <span className="rd-para-confirm-label">Delete this paragraph?</span>
                  <button
                    type="button"
                    className="rd-para-action rd-para-confirm-yes"
                    onClick={() => {
                      onDeleteParagraph(p.id);
                      setConfirmingDeleteParagraphId(null);
                      ToastBus.push({ message: "Paragraph deleted" });
                    }}
                    aria-label="Confirm delete paragraph"
                  >
                    <Check size={11} strokeWidth={2.5} />
                    Delete
                  </button>
                  <button
                    type="button"
                    className="rd-para-action"
                    onClick={() => setConfirmingDeleteParagraphId(null)}
                    aria-label="Cancel delete paragraph"
                  >
                    <X size={11} strokeWidth={2.5} />
                    Cancel
                  </button>
                </span>
              ) : (
                <>
                  {!serverFilledFirst && !directorSection ? (
                    <button
                      type="button"
                      className="rd-para-action"
                      onClick={() =>
                        onDiscussParagraph
                          ? onDiscussParagraph(p.id)
                          : toast(
                              "Open the editing assistant on the left to discuss this paragraph."
                            )
                      }
                      title="Discuss this paragraph in the chat"
                    >
                      <MessageSquare size={11} strokeWidth={2} />
                      Discuss
                    </button>
                  ) : null}
                  {!hideParagraphDelete ? (
                    <button
                      type="button"
                      className="rd-para-action"
                      onClick={() => setConfirmingDeleteParagraphId(p.id)}
                      title="Delete this paragraph"
                      aria-label="Delete paragraph"
                    >
                      <Trash2 size={11} strokeWidth={2} />
                    </button>
                  ) : null}
                </>
              )}
            </div>
            {directorSection ? (
              canEditDirectorComment ? (
                <textarea
                  className="rd-para-text rd-para-textarea"
                  aria-label="Director's comment"
                  placeholder="Paste the director's comment for this report"
                  value={fieldPayloadToReadableText(p.html)}
                  maxLength={4000}
                  rows={5}
                  onChange={(event) =>
                    onParagraphCommit(p.id, plainTextToReportParagraphHtml(event.target.value))
                  }
                />
              ) : (
                <p className="rd-para-text whitespace-pre-wrap" aria-label="Director's comment">
                  {fieldPayloadToReadableText(p.html) ||
                    "This comment is added before the report is published."}
                </p>
              )
            ) : structuredFirst && fieldMeta.type === "term_skills" ? (
              <TermSkillsField html={p.html} onCommit={(next) => onParagraphCommit(p.id, next)} />
            ) : structuredFirst && fieldMeta.type === "checklist" ? (
              <TemplateChecklistField
                heading={section.heading}
                options={fieldMeta.options}
                html={p.html}
                onCommit={(next) => onParagraphCommit(p.id, next)}
              />
            ) : structuredFirst && fieldMeta.type === "single_select" ? (
              <TemplateSingleSelectField
                heading={section.heading}
                options={fieldMeta.options}
                html={p.html}
                radioName={radioGroupName}
                onCommit={(next) => onParagraphCommit(p.id, next)}
              />
            ) : serverFilledFirst && fieldMeta?.type === "progress_topic" ? (
              <ProgressTopicGrid heading={section.heading} html={p.html} />
            ) : serverFilledFirst && fieldMeta?.type === "exam_grades" ? (
              renderExamGrades ? (
                renderExamGrades({ heading: section.heading, html: p.html, sectionId: section.id })
              ) : (
                <ExamGradesTable html={p.html} />
              )
            ) : serverFilledFirst && dailyLogSection ? (
              <ToddlerDailyLogSummary text={fieldPayloadToReadableText(p.html)} />
            ) : serverFilledFirst ? (
              <TemplateHardcodedField
                heading={section.heading}
                html={p.html}
                hint={
                  section.heading === "Daily overview"
                    ? "Filled from this child’s saved Daily Log and Progress entries."
                    : fieldMeta?.type === "curriculum"
                      ? "Filled from this child’s speech targets. Admins edit them under Curriculum → Speech."
                      : fieldMeta?.type === "term_history"
                        ? "Compiled from reports shared with this family during the selected term. Repeated notes are grouped by date."
                        : undefined
                }
              />
            ) : readOnly ? (
              <div
                className="rd-para-text"
                aria-label={`${section.heading} paragraph`}
                dangerouslySetInnerHTML={{ __html: p.html }}
              />
            ) : plainTextEditing ? (
              <>
                <textarea
                  className="rd-para-text rd-para-textarea"
                  aria-label={`${section.heading} paragraph`}
                  value={fieldPayloadToReadableText(p.html)}
                  rows={Math.max(4, fieldPayloadToReadableText(p.html).split("\n").length)}
                  onChange={(event) =>
                    onParagraphCommit(p.id, plainTextToReportParagraphHtml(event.target.value))
                  }
                />
                <p
                  className="rd-para-text rd-para-print-mirror whitespace-pre-wrap"
                  aria-hidden="true"
                >
                  {fieldPayloadToReadableText(p.html)}
                </p>
              </>
            ) : (
              <EditableParagraph
                html={p.html}
                ariaLabel={`${section.heading} paragraph`}
                autoFocus={pendingFocusParagraphId === p.id}
                onAutoFocused={onParagraphFocused}
                onCommit={(next) => onParagraphCommit(p.id, next)}
              />
            )}
          </div>
        );
      })}

      {showGhost && ghostOpenParagraphIndex === null && section.ghostEdit ? (
        <GhostSuggestionBlock
          ghost={section.ghostEdit}
          onAcceptGhostEdit={onAcceptGhostEdit}
          onDismissGhostEdit={onDismissGhostEdit}
        />
      ) : null}
    </div>
  );
}

function GhostSuggestionBlock({
  ghost,
  onAcceptGhostEdit,
  onDismissGhostEdit,
}: {
  ghost: { id: string; html: string; sourceLabel: string };
  onAcceptGhostEdit?: () => void;
  onDismissGhostEdit?: () => void;
}) {
  return (
    <div className="rd-ghost-edit">
      <div className="rd-ghost-edit-label">
        <Bolt size={11} />
        Suggested addition · {ghost.sourceLabel}
      </div>
      <div className="rd-ghost-edit-text" dangerouslySetInnerHTML={{ __html: ghost.html }} />
      <div className="rd-ghost-edit-actions">
        <button
          type="button"
          className="rd-ghost-btn rd-accept"
          onClick={() => {
            if (onAcceptGhostEdit) onAcceptGhostEdit();
            else toast("Ghost suggestions need a chat thread to accept.");
          }}
        >
          Accept
        </button>
        <button
          type="button"
          className="rd-ghost-btn"
          onClick={() => {
            if (onDismissGhostEdit) onDismissGhostEdit();
            else toast("Ghost suggestions need a chat thread to dismiss.");
            ToastBus.push({ message: "Suggestion dismissed" });
          }}
        >
          Reject
        </button>
        <button
          type="button"
          className="rd-ghost-btn"
          style={{ marginLeft: "auto" }}
          onClick={() => toast("Edit-first lands with the inline ghost editor in a later phase.")}
        >
          Edit first
        </button>
      </div>
    </div>
  );
}

/**
 * A contenteditable <p> seeded with `html` once on mount, and re-seeded
 * from props only while it is NOT focused. Commits its current innerHTML
 * on every input and again on blur, so autosave never waits for focus to
 * leave. Pasted content is sanitized to plain text;
 * Enter inserts a <br>, not a new paragraph block. When `autoFocus` is
 * true, focuses on next render and calls `onAutoFocused` to clear the
 * upstream signal.
 */
function EditableParagraph({
  html,
  ariaLabel,
  autoFocus = false,
  onAutoFocused,
  onCommit,
  placeholder,
  className,
  id,
}: {
  html: string;
  ariaLabel: string;
  autoFocus?: boolean;
  onAutoFocused?: () => void;
  onCommit: (next: string) => void;
  placeholder?: string;
  className?: string;
  id?: string;
}) {
  const ref = React.useRef<HTMLParagraphElement>(null);
  const isEmpty = !html.replace(/<[^>]+>/g, "").trim();

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof document !== "undefined" && document.activeElement === el) return;
    if (el.innerHTML !== html) el.innerHTML = html;
  }, [html]);

  React.useEffect(() => {
    if (!autoFocus) return;
    const el = ref.current;
    if (!el) return;
    el.focus();
    onAutoFocused?.();
  }, [autoFocus, onAutoFocused]);

  return (
    <p
      ref={ref}
      id={id}
      className={`rd-para-text${className ? ` ${className}` : ""}${isEmpty && placeholder ? " rd-para-empty" : ""}`}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      role="textbox"
      aria-multiline="true"
      aria-label={ariaLabel}
      data-placeholder={placeholder}
      onFocus={(e) => {
        if (placeholder && !e.currentTarget.textContent?.trim()) {
          e.currentTarget.innerHTML = "";
        }
      }}
      onInput={(e) => {
        const next = (e.currentTarget as HTMLElement).innerHTML;
        if (next !== html) onCommit(next);
      }}
      onBlur={(e) => {
        const next = (e.currentTarget as HTMLElement).innerHTML;
        if (next !== html) onCommit(next);
      }}
      onPaste={(e) => {
        e.preventDefault();
        const text = e.clipboardData.getData("text/plain");
        // execCommand is deprecated but remains the simplest cross-browser
        // way to insert plain text at the caret without pulling in a
        // rich-text editor library. Replace if/when we adopt one.
        document.execCommand("insertText", false, text);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          document.execCommand("insertLineBreak");
        }
      }}
    />
  );
}
