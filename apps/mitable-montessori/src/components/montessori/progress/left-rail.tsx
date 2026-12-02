"use client";

import * as React from "react";
import { STATUS_COLOR, STATUS_LABEL, type ProgressMark } from "@/components/montessori/data";
import type { ProgressByTopic } from "@/components/montessori/store";
import type {
  ClassroomGroup,
  ClassroomProgressStudent,
  ClassroomProgressSubject,
  ClassroomProgressTopic,
} from "@/lib/queries/classroom-progress";
import { GROUP_COLOR_META } from "@/lib/classroom-groups";
import {
  ALL_PROGRESS_LEVELS,
  marksForSchema,
  type MarkingSchema,
} from "@/lib/progress/marking-schemas";
import { ProgressSearchInput } from "./search-input";
import styles from "./progress.module.css";

type LeftRailProps = {
  classrooms: Array<{ id: string; name: string }>;
  selectedClassroomId: string | null;
  onClassChange: (id: string) => void;
  classroomBusy?: boolean;
  groups: ClassroomGroup[];
  groupId: string | null;
  onGroupChange: (id: string | null) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onSearchClear: () => void;
  isSearching: boolean;
  searchStatusText: string | null;
  searchSecondaryAction?: { label: string; onClick: () => void } | null;
  subjects: ClassroomProgressSubject[];
  subjectId: string | null;
  onSubjectChange: (id: string | null) => void;
  allSubjectsCount: number;
  subtopicCountBySubjectId: ReadonlyMap<string, number>;
  topics: ClassroomProgressTopic[];
  topicId: string | null;
  onTopicChange: (id: string | null) => void;
  allTopicsCount: number;
  subtopicCountByTopicId: ReadonlyMap<string, number>;
  subjectNameById: ReadonlyMap<string, string>;
  showTopicSubjectHint?: boolean;
  students: ClassroomProgressStudent[];
  visibleSubtopics: Array<{ id: string; topicId: string; markingSchema: MarkingSchema }>;
  progressByTopic: ProgressByTopic;
};

export function LeftRail({
  classrooms,
  selectedClassroomId,
  onClassChange,
  classroomBusy = false,
  groups,
  groupId,
  onGroupChange,
  searchQuery,
  onSearchChange,
  onSearchClear,
  isSearching,
  searchStatusText,
  searchSecondaryAction,
  subjects,
  subjectId,
  onSubjectChange,
  allSubjectsCount,
  subtopicCountBySubjectId,
  topics,
  topicId,
  onTopicChange,
  allTopicsCount,
  subtopicCountByTopicId,
  subjectNameById,
  showTopicSubjectHint = false,
  students,
  visibleSubtopics,
  progressByTopic,
}: LeftRailProps) {
  const displayOrder = React.useMemo(() => {
    const schemas = new Set(visibleSubtopics.map((subtopic) => subtopic.markingSchema));
    const marks: ProgressMark[] = [];
    if (schemas.has("ipm")) marks.push(...marksForSchema("ipm"));
    if (schemas.has("five_level")) marks.push(...marksForSchema("five_level"));
    marks.push("-");
    return marks;
  }, [visibleSubtopics]);

  const counts = React.useMemo(() => {
    const o = Object.fromEntries(ALL_PROGRESS_LEVELS.map((level) => [level.mark, 0])) as Record<
      ProgressMark,
      number
    >;
    let total = 0;
    for (const s of students) {
      for (const st of visibleSubtopics) {
        const v = progressByTopic[st.topicId]?.[s.id]?.[st.id] ?? "-";
        o[v]++;
        total++;
      }
    }
    return { ...o, total };
  }, [progressByTopic, students, visibleSubtopics]);

  return (
    <div
      className={styles.leftRail}
      style={{
        borderRight: "1px solid var(--color-border)",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
      }}
    >
      <div
        style={{
          padding: "16px 18px 12px",
          borderBottom: "1px solid var(--color-border)",
          background: "var(--color-canvas)",
          flexShrink: 0,
        }}
      >
        <ProgressSearchInput
          value={searchQuery}
          onChange={onSearchChange}
          onClear={onSearchClear}
          placeholder="Search topics, materials…"
          statusText={searchStatusText}
          secondaryAction={searchSecondaryAction}
          variant="rail"
          inputTestId="progress-search-input"
          clearTestId="progress-search-clear"
        />
      </div>

      <div
        className={`${styles.leftRailBody} scroll-quiet`}
        style={{
          padding: "16px 18px 24px",
          display: "flex",
          flexDirection: "column",
          gap: 18,
        }}
      >
        {classrooms.length > 1 && (
          <div
            style={{
              opacity: classroomBusy ? 0.5 : 1,
              pointerEvents: classroomBusy ? "none" : "auto",
            }}
          >
            <div className="label-cap" style={{ color: "var(--color-ink-muted)", marginBottom: 8 }}>
              Class
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {classrooms.map((c) => (
                <SubjectButton
                  key={c.id}
                  label={c.name}
                  isActive={selectedClassroomId === c.id}
                  onClick={() => onClassChange(c.id)}
                />
              ))}
            </div>
          </div>
        )}

        {groups.length > 0 && (
          <div>
            <div className="label-cap" style={{ color: "var(--color-ink-muted)", marginBottom: 8 }}>
              Group
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <GroupButton
                label="Whole class"
                isActive={groupId === null}
                onClick={() => onGroupChange(null)}
              />
              {groups.map((g) => (
                <GroupButton
                  key={g.id}
                  label={g.name}
                  color={GROUP_COLOR_META[g.color].cssVar}
                  isActive={groupId === g.id}
                  onClick={() => onGroupChange(g.id)}
                />
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="label-cap" style={{ color: "var(--color-ink-muted)", marginBottom: 8 }}>
            {isSearching ? "Matching subjects" : "Subject"}
          </div>
          {isSearching && subjects.length === 0 ? (
            <div style={{ fontSize: 12, color: "var(--color-ink-muted)", padding: "2px 4px" }}>
              No matching subjects
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <SubjectButton
                label={isSearching ? "All matching" : "All subjects"}
                count={allSubjectsCount}
                isActive={subjectId === null}
                onClick={() => onSubjectChange(null)}
              />
              {subjects.map((s) => (
                <SubjectButton
                  key={s.id}
                  label={s.name}
                  count={subtopicCountBySubjectId.get(s.id) ?? 0}
                  isActive={subjectId === s.id}
                  onClick={() => onSubjectChange(s.id)}
                />
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="label-cap" style={{ color: "var(--color-ink-muted)", marginBottom: 8 }}>
            {isSearching ? "Matching topics" : "Topic"}
          </div>
          {isSearching && topics.length === 0 ? (
            <div style={{ fontSize: 12, color: "var(--color-ink-muted)", padding: "2px 4px" }}>
              No matching topics
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <SubjectButton
                label={isSearching ? "All matching" : "All topics"}
                count={allTopicsCount}
                isActive={topicId === null}
                onClick={() => onTopicChange(null)}
              />
              {topics.map((t) => {
                const subCount = subtopicCountByTopicId.get(t.id) ?? 0;
                const isActive = topicId === t.id;
                const rawSubjName = showTopicSubjectHint
                  ? subjectNameById.get(t.subjectId)
                  : undefined;
                const subjHint =
                  rawSubjName && rawSubjName.trim().toLowerCase() !== t.name.trim().toLowerCase()
                    ? rawSubjName
                    : undefined;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className="tap"
                    onClick={() => onTopicChange(t.id)}
                    style={{
                      textAlign: "left",
                      padding: "8px 10px",
                      borderRadius: 8,
                      border: 0,
                      background: isActive ? "var(--color-muted)" : "transparent",
                      color: isActive ? "var(--color-ink)" : "var(--color-ink-secondary)",
                      fontSize: 13,
                      fontWeight: isActive ? 500 : 400,
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "baseline",
                      gap: 8,
                      cursor: "pointer",
                      fontFamily: "inherit",
                    }}
                  >
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: "block", overflowWrap: "anywhere" }}>{t.name}</span>
                      {subjHint ? (
                        <span
                          style={{
                            display: "block",
                            fontSize: 10.5,
                            fontWeight: 400,
                            color: "var(--color-ink-muted)",
                            marginTop: 1,
                          }}
                        >
                          {subjHint}
                        </span>
                      ) : null}
                    </span>
                    <span
                      className="tabular-nums"
                      style={{
                        fontSize: 10.5,
                        color: "var(--color-ink-muted)",
                        fontWeight: 400,
                        flexShrink: 0,
                      }}
                    >
                      {subCount}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <div className="label-cap" style={{ color: "var(--color-ink-muted)", marginBottom: 8 }}>
            {isSearching
              ? "Progress · search results"
              : topicId === null
                ? "Progress · all visible"
                : "Progress · this topic"}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {displayOrder.map((s) => (
              <div
                key={s}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 12,
                  color: "var(--color-ink-secondary)",
                }}
              >
                <span
                  style={{
                    width: 13,
                    height: 13,
                    borderRadius: 4,
                    background: s === "-" ? "transparent" : STATUS_COLOR[s],
                    border:
                      s === "-"
                        ? "1px dashed var(--color-border)"
                        : "1px solid var(--color-border)",
                    display: "inline-block",
                    flexShrink: 0,
                  }}
                />
                <span style={{ fontWeight: 500, color: "var(--color-ink)" }}>{counts[s]}</span>
                <span>{STATUS_LABEL[s]}</span>
              </div>
            ))}
          </div>
          <div
            style={{
              marginTop: 8,
              fontSize: 11.5,
              color: "var(--color-ink-muted)",
            }}
          >
            {counts.total} cells · present today
          </div>
        </div>

        <div
          style={{
            marginTop: "auto",
            paddingTop: 14,
            borderTop: "1px solid var(--color-border)",
          }}
        >
          <div
            className="font-display"
            style={{
              fontSize: 19,
              color: "var(--color-ink-secondary)",
              lineHeight: 1.2,
            }}
          >
            Tip: tap a subtopic name to lock it in for everyone.
          </div>
        </div>
      </div>
    </div>
  );
}

function GroupButton({
  label,
  color,
  isActive,
  onClick,
}: {
  label: string;
  color?: string;
  isActive: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="tap"
      onClick={onClick}
      style={{
        textAlign: "left",
        padding: "8px 10px",
        borderRadius: 8,
        border: 0,
        background: isActive ? "var(--color-muted)" : "transparent",
        color: isActive ? "var(--color-ink)" : "var(--color-ink-secondary)",
        fontSize: 13,
        fontWeight: isActive ? 500 : 400,
        display: "flex",
        alignItems: "center",
        gap: 8,
        cursor: "pointer",
        fontFamily: "inherit",
      }}
    >
      <span
        aria-hidden
        style={{
          width: 9,
          height: 9,
          borderRadius: 999,
          flexShrink: 0,
          background: color ?? "transparent",
          border: color ? undefined : "1px dashed var(--color-border)",
        }}
      />
      <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
    </button>
  );
}

function SubjectButton({
  label,
  count,
  isActive,
  onClick,
}: {
  label: string;
  count?: number;
  isActive: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="tap"
      onClick={onClick}
      style={{
        textAlign: "left",
        padding: "8px 10px",
        borderRadius: 8,
        border: 0,
        background: isActive ? "var(--color-muted)" : "transparent",
        color: isActive ? "var(--color-ink)" : "var(--color-ink-secondary)",
        fontSize: 13,
        fontWeight: isActive ? 500 : 400,
        display: "flex",
        justifyContent: "space-between",
        alignItems: "baseline",
        gap: 8,
        cursor: "pointer",
        fontFamily: "inherit",
      }}
    >
      <span>{label}</span>
      {typeof count === "number" ? (
        <span
          className="tabular-nums"
          style={{
            fontSize: 10.5,
            color: "var(--color-ink-muted)",
            fontWeight: 400,
            flexShrink: 0,
          }}
        >
          {count}
        </span>
      ) : null}
    </button>
  );
}
