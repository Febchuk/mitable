"use client";

import * as React from "react";
import { STATUS_LABEL, type ProgressMark } from "@/components/montessori/data";
import { Avatar } from "@/components/montessori/primitives";
import type { ProgressByTopic } from "@/components/montessori/store";
import type {
  ClassroomProgressStudent,
  ClassroomProgressSubtopic,
} from "@/lib/queries/classroom-progress";
import styles from "./progress.module.css";

const initialsFor = (name: string) =>
  name
    .split(" ")
    .map((w) => w[0])
    .join("");

const TONES = ["clay", "sage", "butter", "blue", "terracotta"] as const;
function toneFor(id: string): (typeof TONES)[number] {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return TONES[h % TONES.length];
}

export type SelectionApi = {
  isSelected: (studentId: string, subtopicId: string) => boolean;
  toggle: (studentId: string, subtopicId: string) => void;
  selectRow: (subtopicId: string) => void;
  selectColumn: (studentId: string, subtopicIds: string[]) => void;
  selectSubtopics: (subtopicIds: string[]) => void;
};

export type MatrixSection = {
  topicId: string;
  topicName: string;
  subjectId?: string;
  subjectName?: string;
  subtopics: ClassroomProgressSubtopic[];
};

const InfoIcon = ({ size = 11 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.6" />
    <path d="M12 11 V17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="12" cy="7.6" r="1.1" fill="currentColor" />
  </svg>
);

type ProgressMatrixProps = {
  sections: MatrixSection[];
  showSectionHeaders: boolean;
  showSubjectInHeaders?: boolean;
  matchedAliasBySubtopicId?: ReadonlyMap<string, string>;
  gridRef?: React.RefObject<HTMLDivElement | null>;
  students: ClassroomProgressStudent[];
  progressByTopic: ProgressByTopic;
  sel: SelectionApi;
  mobile?: boolean;
  onInfoOpen?: (subtopicId: string, anchorRect: DOMRect) => void;
  openInfoId?: string | null;
};

type FlatRow = {
  sub: ClassroomProgressSubtopic;
  topicId: string;
  topicName: string;
  subjectName?: string;
  aboveId: string | null;
  belowId: string | null;
};

export function ProgressMatrix({
  sections,
  showSectionHeaders,
  showSubjectInHeaders = false,
  matchedAliasBySubtopicId,
  gridRef,
  students,
  progressByTopic,
  sel,
  mobile = false,
  onInfoOpen,
  openInfoId,
}: ProgressMatrixProps) {
  const flatRows = React.useMemo<FlatRow[]>(() => {
    const out: FlatRow[] = [];
    for (const section of sections) {
      const subs = section.subtopics;
      subs.forEach((sub, i) => {
        out.push({
          sub,
          topicId: section.topicId,
          topicName: section.topicName,
          subjectName: section.subjectName,
          aboveId: i > 0 ? subs[i - 1].id : null,
          belowId: i < subs.length - 1 ? subs[i + 1].id : null,
        });
      });
    }
    return out;
  }, [sections]);

  const duplicateNameInfo = React.useMemo(() => {
    const counts = new Map<string, number>();
    const subjectsByName = new Map<string, Set<string>>();
    for (const row of flatRows) {
      const key = row.sub.name.trim().toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
      if (row.subjectName) {
        const s = subjectsByName.get(key) ?? new Set<string>();
        s.add(row.subjectName);
        subjectsByName.set(key, s);
      }
    }
    return { counts, subjectsByName };
  }, [flatRows]);

  const allSubtopicIds = React.useMemo(() => flatRows.map((r) => r.sub.id), [flatRows]);

  const colSize = 44;
  const rowH = colSize;
  const labelColW = mobile ? 136 : 228;
  const headerH = mobile ? 108 : 110;
  const sectionH = mobile ? 32 : 36;
  const labelFontSize = mobile ? 12 : 13.5;

  const gridTemplateRows = React.useMemo(() => {
    const tracks: string[] = [`${headerH}px`];
    for (const section of sections) {
      if (showSectionHeaders) tracks.push(`minmax(${sectionH}px, auto)`);
      for (let i = 0; i < section.subtopics.length; i++) tracks.push(`minmax(${rowH}px, auto)`);
    }
    return tracks.join(" ");
  }, [sections, showSectionHeaders, headerH, sectionH, rowH]);

  const draggingRef = React.useRef(false);

  const handlePointerDown = (studentId: string, subtopicId: string) => {
    draggingRef.current = true;
    sel.toggle(studentId, subtopicId);
  };
  const handlePointerEnter = (studentId: string, subtopicId: string) => {
    if (!draggingRef.current) return;
    if (!sel.isSelected(studentId, subtopicId)) sel.toggle(studentId, subtopicId);
  };

  React.useEffect(() => {
    const up = () => {
      draggingRef.current = false;
    };
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, []);

  const renderSubtopicRow = (row: FlatRow) => {
    const { sub } = row;
    const topicProgress = progressByTopic[row.topicId] ?? {};
    const isHotRow = students.length > 0 && students.every((s) => sel.isSelected(s.id, sub.id));
    const isInfoOpen = openInfoId === sub.id;
    const nameKey = sub.name.trim().toLowerCase();
    const isDuplicateName = (duplicateNameInfo.counts.get(nameKey) ?? 0) > 1;
    const spansMultipleSubjects = (duplicateNameInfo.subjectsByName.get(nameKey)?.size ?? 0) > 1;
    const matchedAlias = matchedAliasBySubtopicId?.get(sub.id);
    const distinctSubjectName =
      row.subjectName && row.subjectName.trim().toLowerCase() !== row.topicName.trim().toLowerCase()
        ? row.subjectName
        : undefined;
    const fullContext = [distinctSubjectName, row.topicName].filter(Boolean).join(" · ");
    const disambiguatorLabel = isDuplicateName
      ? spansMultipleSubjects && distinctSubjectName
        ? `${distinctSubjectName} · ${row.topicName}`
        : row.topicName
      : null;
    const metaCaption = matchedAlias ? `Alias: ${matchedAlias}` : disambiguatorLabel;
    const ariaSubtopicLabel =
      isDuplicateName && fullContext ? `${sub.name} (${fullContext})` : sub.name;
    const rowTitle = fullContext ? `${fullContext} › ${sub.name}` : sub.name;

    return (
      <React.Fragment key={sub.id}>
        <div className={styles.rowHeader} data-armed={isHotRow ? "true" : "false"}>
          <button
            type="button"
            className={`tap ${styles.subtopicLabelBtn}`}
            title={rowTitle}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('[data-info-btn="true"]')) return;
              sel.selectRow(sub.id);
            }}
            aria-label={`Select all children for ${ariaSubtopicLabel}`}
            style={{ fontSize: labelFontSize }}
          >
            <span className={styles.subtopicPrimary}>{sub.name}</span>
            {metaCaption ? <span className={styles.subtopicMeta}>{metaCaption}</span> : null}
          </button>
          <button
            type="button"
            className="tap"
            data-info-btn="true"
            aria-label={`About ${ariaSubtopicLabel}`}
            onClick={(e) => {
              e.stopPropagation();
              if (!onInfoOpen) return;
              const rect = e.currentTarget.getBoundingClientRect();
              onInfoOpen(sub.id, rect);
            }}
            style={{
              width: 18,
              height: 18,
              minWidth: 18,
              flexShrink: 0,
              borderRadius: 999,
              border: "1px solid var(--color-border)",
              background: isInfoOpen ? "var(--color-ink)" : "var(--color-surface)",
              color: isInfoOpen ? "var(--color-surface)" : "var(--color-ink-muted)",
              display: "grid",
              placeItems: "center",
              padding: 0,
              cursor: "pointer",
            }}
          >
            <InfoIcon size={11} />
          </button>
        </div>
        {students.map((s, ci) => {
          const k = `${s.id}:${sub.id}`;
          const state: ProgressMark = topicProgress[s.id]?.[sub.id] ?? "-";
          const isSel = sel.isSelected(s.id, sub.id);
          const left = ci > 0 ? students[ci - 1] : null;
          const right = ci < students.length - 1 ? students[ci + 1] : null;
          const edgeT = isSel && (row.aboveId === null || !sel.isSelected(s.id, row.aboveId));
          const edgeB = isSel && (row.belowId === null || !sel.isSelected(s.id, row.belowId));
          const edgeL = isSel && (left === null || !sel.isSelected(left.id, sub.id));
          const edgeR = isSel && (right === null || !sel.isSelected(right.id, sub.id));
          return (
            <button
              key={k}
              type="button"
              className={`${styles.cell} tap`}
              data-state={state}
              data-selected={isSel ? "true" : "false"}
              data-edge-t={edgeT ? "true" : "false"}
              data-edge-r={edgeR ? "true" : "false"}
              data-edge-b={edgeB ? "true" : "false"}
              data-edge-l={edgeL ? "true" : "false"}
              onPointerDown={() => handlePointerDown(s.id, sub.id)}
              onPointerEnter={() => handlePointerEnter(s.id, sub.id)}
              aria-label={`${s.fullName} — ${ariaSubtopicLabel}: ${STATUS_LABEL[state]}`}
            />
          );
        })}
      </React.Fragment>
    );
  };

  return (
    <div
      data-matrix-root
      style={{
        position: "relative",
        flex: 1,
        minHeight: 0,
        display: "flex",
      }}
    >
      <div className={styles.sheetShell}>
        <div
          ref={gridRef}
          className={`${styles.scrollQuiet} ${styles.sheetGrid}`}
          style={{
            display: "grid",
            gridTemplateColumns: `${labelColW}px repeat(${students.length}, ${colSize}px)`,
            gridTemplateRows,
            width: "fit-content",
            maxWidth: "100%",
            maxHeight: "100%",
          }}
        >
          <div className={styles.cornerCell} style={{ height: headerH }} />

          {students.map((s) => {
            const isHotCol =
              allSubtopicIds.length > 0 && allSubtopicIds.every((sid) => sel.isSelected(s.id, sid));
            const display = s.preferredName ?? s.fullName.split(" ")[0];
            return (
              <button
                key={s.id}
                type="button"
                className={`tap ${styles.colHeader}`}
                data-armed={isHotCol ? "true" : "false"}
                onClick={() => sel.selectColumn(s.id, allSubtopicIds)}
                aria-label={`Select all subtopics for ${s.fullName}`}
                style={{
                  height: headerH,
                  background: isHotCol ? "var(--color-muted)" : "var(--color-surface)",
                  color: isHotCol ? "var(--color-ink)" : "var(--color-ink-secondary)",
                }}
              >
                <span
                  style={{
                    writingMode: "vertical-rl",
                    transform: "rotate(180deg)",
                    fontSize: 11,
                    fontWeight: 500,
                    lineHeight: 1.1,
                    maxHeight: headerH - 32,
                    overflow: "hidden",
                  }}
                >
                  {display}
                </span>
                <Avatar initials={initialsFor(s.fullName)} tone={toneFor(s.id)} size={22} />
              </button>
            );
          })}

          {sections.map((section) => {
            const sectionIds = section.subtopics.map((st) => st.id);
            const sectionHot =
              sectionIds.length > 0 &&
              students.length > 0 &&
              sectionIds.every((sid) => students.every((s) => sel.isSelected(s.id, sid)));
            const showHeaderSubject =
              showSubjectInHeaders &&
              Boolean(section.subjectName) &&
              section.subjectName!.trim().toLowerCase() !== section.topicName.trim().toLowerCase();
            const headerAria =
              showHeaderSubject && section.subjectName
                ? `Select all cells in ${section.subjectName} — ${section.topicName}`
                : `Select all cells in ${section.topicName}`;
            return (
              <React.Fragment key={section.topicId}>
                {showSectionHeaders && (
                  <button
                    type="button"
                    className={`tap ${styles.topicHeader}`}
                    data-armed={sectionHot ? "true" : "false"}
                    onClick={() => sel.selectSubtopics(sectionIds)}
                    aria-label={headerAria}
                    style={{ minHeight: sectionH }}
                  >
                    <span className={styles.topicHeaderLabel}>
                      {showHeaderSubject && section.subjectName ? (
                        <>
                          <span
                            className={styles.topicHeaderSubject}
                            style={{ fontSize: mobile ? 11 : 11.5 }}
                          >
                            {section.subjectName}
                          </span>
                          <span className={styles.topicHeaderSep} aria-hidden="true">
                            ›
                          </span>
                        </>
                      ) : null}
                      <span
                        style={{
                          fontSize: mobile ? 11.5 : 12,
                          fontWeight: 600,
                          letterSpacing: "0.02em",
                          color: "var(--color-ink)",
                        }}
                      >
                        {section.topicName}
                      </span>
                    </span>
                  </button>
                )}
                {flatRows
                  .filter((r) => r.topicId === section.topicId)
                  .map((row) => renderSubtopicRow(row))}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}
