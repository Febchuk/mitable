"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { type ProgressMark } from "@/components/montessori/data";
import { StudentMediaCapture } from "@/components/montessori/child-detail/student-media";
import { PageHeader } from "@/components/montessori/page-header";
import { ToastBus } from "@/components/montessori/primitives";
import { useMontessori } from "@/components/montessori/store";
import type {
  ClassroomGroup,
  ClassroomProgressStudent,
  ClassroomProgressSubtopic,
  ClassroomProgressTopic,
  ClassroomProgressSubject,
} from "@/lib/queries/classroom-progress";
import { classroomGroupsEnabled } from "@/lib/feature-flags";
import type { MarkingSchema } from "@/lib/progress/marking-schemas";
import { buildCurriculumSearchIndex, searchCurriculumIndex } from "@/lib/progress/search";
import { BulkBar } from "./bulk-bar";
import { BulkSheet } from "./bulk-sheet";
import { DailyReportsPanel } from "./daily-reports-panel";
import { LeftRail } from "./left-rail";
import { ProgressMatrix, type MatrixSection, type SelectionApi } from "./progress-matrix";
import "./progress.css";
import styles from "./progress.module.css";
import { RecentUpdatesPanel } from "./recent-updates-panel";
import { ProgressSearchInput } from "./search-input";
import { SelectionCapsule } from "./selection-capsule";
import { SubtopicPopover } from "./subtopic-popover";

const ALL_SUBJECTS = "__all__";

function ClassFilterChips({
  classrooms,
  selectedClassroomId,
  onChange,
  busy = false,
}: {
  classrooms: Array<{ id: string; name: string }>;
  selectedClassroomId: string | null;
  onChange: (id: string) => void;
  busy?: boolean;
}) {
  const chip = (active: boolean): React.CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    fontSize: 12,
    fontWeight: 500,
    padding: "6px 12px",
    borderRadius: 999,
    whiteSpace: "nowrap",
    background: active ? "var(--color-ink)" : "var(--color-surface)",
    color: active ? "var(--color-surface)" : "var(--color-ink-secondary)",
    border: active ? "1px solid var(--color-ink)" : "1px solid var(--color-border)",
  });
  return (
    <div
      style={{
        display: "flex",
        gap: 6,
        flexWrap: "wrap",
        opacity: busy ? 0.5 : 1,
        pointerEvents: busy ? "none" : "auto",
      }}
    >
      {classrooms.map((c) => (
        <button
          key={c.id}
          type="button"
          className="tap"
          onClick={() => onChange(c.id)}
          style={chip(selectedClassroomId === c.id)}
        >
          {c.name}
        </button>
      ))}
    </div>
  );
}

function MobileProgressFilters({
  classrooms,
  selectedClassroomId,
  onClassroomChange,
  classroomBusy,
  groups,
  groupsEnabled,
  groupId,
  onGroupChange,
  isSearching,
  searchQuery,
  subjects,
  subjectId,
  onSubjectChange,
  topics,
  topicId,
  onTopicChange,
}: {
  classrooms: Array<{ id: string; name: string }>;
  selectedClassroomId: string | null;
  onClassroomChange: (id: string) => void;
  classroomBusy: boolean;
  groups: ClassroomGroup[];
  groupsEnabled: boolean;
  groupId: string | null;
  onGroupChange: (id: string | null) => void;
  isSearching: boolean;
  searchQuery: string;
  subjects: ClassroomProgressSubject[];
  subjectId: string;
  onSubjectChange: (id: string) => void;
  topics: ClassroomProgressTopic[];
  topicId: string | null;
  onTopicChange: (id: string | null) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const classroomName =
    classrooms.find((classroom) => classroom.id === selectedClassroomId)?.name ?? "Classroom";
  const groupName = groups.find((group) => group.id === groupId)?.name ?? "Whole class";
  const allSubjectsLabel = isSearching ? "All matching subjects" : "All subjects";
  const allTopicsLabel = isSearching ? "All matching topics" : "All topics";
  const subjectName =
    subjectId === ALL_SUBJECTS
      ? allSubjectsLabel
      : (subjects.find((subject) => subject.id === subjectId)?.name ?? allSubjectsLabel);
  const topicName = topics.find((topic) => topic.id === topicId)?.name ?? allTopicsLabel;
  const selectStyle: React.CSSProperties = {
    width: "100%",
    minHeight: 42,
    border: "1px solid var(--color-border)",
    borderRadius: 10,
    background: "var(--color-canvas)",
    color: "var(--color-ink)",
    padding: "0 10px",
    fontSize: 14,
  };
  const labelStyle: React.CSSProperties = {
    display: "block",
    marginBottom: 5,
    color: "var(--color-ink-muted)",
    fontSize: 10,
    fontWeight: 600,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
  };

  return (
    <section
      style={{
        margin: "8px 16px 8px",
        border: "1px solid var(--color-border)",
        borderRadius: 14,
        background: "var(--color-surface)",
        overflow: "hidden",
      }}
    >
      <button
        type="button"
        className="tap"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          padding: "11px 14px",
          textAlign: "left",
          color: "var(--color-ink)",
        }}
      >
        <span style={{ minWidth: 0 }}>
          <span className="label-cap" style={{ color: "var(--color-ink-muted)" }}>
            {isSearching ? "Search scope" : "Viewing"}
          </span>
          <span
            style={{
              display: "block",
              overflow: "hidden",
              marginTop: 3,
              color: "var(--color-ink-secondary)",
              fontSize: 13,
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {isSearching
              ? `“${searchQuery.trim()}” · ${
                  subjectName.trim().toLowerCase() === topicName.trim().toLowerCase()
                    ? topicName
                    : `${subjectName} · ${topicName}`
                }`
              : `${classroomName} · ${
                  subjectName.trim().toLowerCase() === topicName.trim().toLowerCase()
                    ? topicName
                    : `${subjectName} · ${topicName}`
                }`}
            {groupsEnabled && groupId ? ` · ${groupName}` : ""}
          </span>
        </span>
        <ChevronDown
          size={18}
          aria-hidden="true"
          style={{
            flexShrink: 0,
            color: "var(--color-ink-muted)",
            transform: open ? "rotate(180deg)" : undefined,
            transition: "transform 160ms ease",
          }}
        />
      </button>

      {open && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 12,
            padding: "0 14px 14px",
            borderTop: "1px solid var(--color-border)",
            paddingTop: 14,
          }}
        >
          {classrooms.length > 1 && (
            <label style={{ gridColumn: "1 / -1" }}>
              <span style={labelStyle}>Classroom</span>
              <select
                value={selectedClassroomId ?? ""}
                onChange={(event) => onClassroomChange(event.target.value)}
                disabled={classroomBusy}
                style={selectStyle}
              >
                {classrooms.map((classroom) => (
                  <option key={classroom.id} value={classroom.id}>
                    {classroom.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {groupsEnabled && groups.length > 0 && (
            <label style={{ gridColumn: "1 / -1" }}>
              <span style={labelStyle}>Group</span>
              <select
                value={groupId ?? ""}
                onChange={(event) => onGroupChange(event.target.value || null)}
                style={selectStyle}
              >
                <option value="">Whole class</option>
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            <span style={labelStyle}>{isSearching ? "Matching subject" : "Subject"}</span>
            <select
              value={subjectId}
              onChange={(event) => onSubjectChange(event.target.value)}
              style={selectStyle}
            >
              <option value={ALL_SUBJECTS}>{allSubjectsLabel}</option>
              {subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span style={labelStyle}>{isSearching ? "Matching topic" : "Topic"}</span>
            <select
              value={topicId ?? ""}
              onChange={(event) => onTopicChange(event.target.value || null)}
              style={selectStyle}
            >
              <option value="">{allTopicsLabel}</option>
              {topics.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </section>
  );
}

function useSelection(
  presentStudents: ClassroomProgressStudent[],
  schemaForSubtopic: (subtopicId: string) => MarkingSchema
) {
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set());
  const [draftStatus, setDraftStatus] = React.useState<ProgressMark | null>(null);
  const [draftNote, setDraftNote] = React.useState("");
  const [markingSchema, setMarkingSchema] = React.useState<MarkingSchema>("ipm");

  const isSelected = React.useCallback(
    (studentId: string, subtopicId: string) => selected.has(`${studentId}:${subtopicId}`),
    [selected]
  );

  const toggle = React.useCallback(
    (studentId: string, subtopicId: string) => {
      const nextSchema = schemaForSubtopic(subtopicId);
      setSelected((prev) => {
        const k = `${studentId}:${subtopicId}`;
        if (prev.has(k)) {
          const next = new Set(prev);
          next.delete(k);
          return next;
        }
        if (prev.size > 0 && nextSchema !== markingSchema) {
          setDraftStatus(null);
          setDraftNote("");
          setMarkingSchema(nextSchema);
          return new Set([k]);
        }
        const next = new Set(prev);
        next.add(k);
        setMarkingSchema(nextSchema);
        return next;
      });
    },
    [markingSchema, schemaForSubtopic]
  );

  const selectRow = React.useCallback(
    (subtopicId: string) => {
      const nextSchema = schemaForSubtopic(subtopicId);
      setSelected((prev) => {
        if (prev.size > 0 && nextSchema !== markingSchema) {
          setDraftStatus(null);
          setDraftNote("");
          setMarkingSchema(nextSchema);
          return new Set(presentStudents.map((s) => `${s.id}:${subtopicId}`));
        }
        const next = new Set(prev);
        const allOn = presentStudents.every((s) => next.has(`${s.id}:${subtopicId}`));
        if (allOn) presentStudents.forEach((s) => next.delete(`${s.id}:${subtopicId}`));
        else presentStudents.forEach((s) => next.add(`${s.id}:${subtopicId}`));
        setMarkingSchema(nextSchema);
        return next;
      });
    },
    [presentStudents, markingSchema, schemaForSubtopic]
  );

  const selectColumn = React.useCallback(
    (studentId: string, subtopicIds: string[]) => {
      const nextSchema =
        selected.size > 0 ? markingSchema : schemaForSubtopic(subtopicIds[0] ?? "");
      const eligibleIds = subtopicIds.filter((id) => schemaForSubtopic(id) === nextSchema);
      setSelected((prev) => {
        const next =
          prev.size > 0 && nextSchema !== markingSchema ? new Set<string>() : new Set(prev);
        const allOn = eligibleIds.every((sid) => next.has(`${studentId}:${sid}`));
        if (allOn) eligibleIds.forEach((sid) => next.delete(`${studentId}:${sid}`));
        else eligibleIds.forEach((sid) => next.add(`${studentId}:${sid}`));
        setMarkingSchema(nextSchema);
        return next;
      });
    },
    [markingSchema, schemaForSubtopic, selected.size]
  );

  const selectSubtopics = React.useCallback(
    (subtopicIds: string[]) => {
      const nextSchema = schemaForSubtopic(subtopicIds[0] ?? "");
      const eligibleIds = subtopicIds.filter((id) => schemaForSubtopic(id) === nextSchema);
      setSelected((prev) => {
        if (prev.size > 0 && nextSchema !== markingSchema) {
          setDraftStatus(null);
          setDraftNote("");
        }
        const next =
          prev.size > 0 && nextSchema !== markingSchema ? new Set<string>() : new Set(prev);
        const allOn = eligibleIds.every((sid) =>
          presentStudents.every((s) => next.has(`${s.id}:${sid}`))
        );
        for (const sid of eligibleIds) {
          for (const s of presentStudents) {
            const k = `${s.id}:${sid}`;
            if (allOn) next.delete(k);
            else next.add(k);
          }
        }
        setMarkingSchema(nextSchema);
        return next;
      });
    },
    [presentStudents, markingSchema, schemaForSubtopic]
  );

  const clear = React.useCallback(() => {
    setSelected(new Set());
    setDraftStatus(null);
    setDraftNote("");
    setMarkingSchema("ipm");
  }, []);

  const pruneToVisible = React.useCallback((visibleIds: ReadonlySet<string>) => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const k of prev) {
        const subtopicId = k.split(":")[1] ?? "";
        if (visibleIds.has(subtopicId)) next.add(k);
        else changed = true;
      }
      if (!changed) return prev;
      if (next.size === 0) {
        setDraftStatus(null);
        setDraftNote("");
        setMarkingSchema("ipm");
      }
      return next;
    });
  }, []);

  return {
    selected,
    isSelected,
    toggle,
    selectRow,
    selectColumn,
    selectSubtopics,
    clear,
    pruneToVisible,
    draftStatus,
    setDraftStatus,
    draftNote,
    setDraftNote,
    markingSchema,
    count: selected.size,
  };
}

function EmptyState({
  title,
  body,
  ctaHref,
  ctaLabel,
  onAction,
  actionLabel,
  actionTestId,
}: {
  title: string;
  body: string;
  ctaHref?: string;
  ctaLabel?: string;
  onAction?: () => void;
  actionLabel?: string;
  actionTestId?: string;
}) {
  return (
    <div
      style={{
        margin: "24px 16px",
        padding: "32px 24px",
        textAlign: "center",
        border: "1px dashed var(--color-border)",
        borderRadius: 14,
        background: "var(--color-surface)",
      }}
    >
      <div className="font-display" style={{ fontSize: 22, color: "var(--color-ink)" }}>
        {title}
      </div>
      <div
        style={{
          marginTop: 8,
          color: "var(--color-ink-secondary)",
          fontSize: 13.5,
          maxWidth: 460,
          margin: "8px auto 0",
        }}
      >
        {body}
      </div>
      {onAction && actionLabel && (
        <button
          type="button"
          className="tap"
          data-testid={actionTestId}
          onClick={onAction}
          style={{
            display: "inline-block",
            marginTop: 16,
            padding: "10px 16px",
            borderRadius: 10,
            border: 0,
            background: "var(--color-ink)",
            color: "var(--color-surface)",
            fontSize: 13,
            fontWeight: 500,
            cursor: "pointer",
          }}
        >
          {actionLabel}
        </button>
      )}
      {ctaHref && ctaLabel && (
        <Link
          href={ctaHref}
          style={{
            display: "inline-block",
            marginTop: 16,
            padding: "10px 16px",
            borderRadius: 10,
            background: "var(--color-ink)",
            color: "var(--color-surface)",
            fontSize: 13,
            fontWeight: 500,
            textDecoration: "none",
          }}
        >
          {ctaLabel}
        </Link>
      )}
    </div>
  );
}

export function ProgressFeature() {
  const store = useMontessori();
  const cp = store.classroomProgress;
  const { selectedClassroomId, selectClassroom, classroomBusy } = store;
  const classrooms = store.classrooms.filter((classroom) => classroom.supportsProgress !== false);

  if (!cp && classroomBusy) {
    return (
      <div className="progress-root">
        <PageHeader
          title="Progress"
          subtitle="Record children's progress through the curriculum."
        />
        <EmptyState title="Loading your classroom" body="Your class progress is on its way." />
      </div>
    );
  }

  if (!cp) {
    return (
      <div className="progress-root">
        <PageHeader
          title="Progress"
          subtitle="Record children's progress through the curriculum."
        />
        <EmptyState
          title="No active classroom"
          body="Ask an admin to assign you to a classroom — once they do, your roster, curriculum, and progress will load here."
        />
      </div>
    );
  }

  if (!cp.curriculumAssigned) {
    return (
      <div className="progress-root">
        <PageHeader
          title="Progress"
          subtitle="Record children's progress through the curriculum."
          actions={
            <DailyReportsPanel
              refreshKey={store.recentUpdates.length}
              classroomId={selectedClassroomId ?? cp.classroomId}
            />
          }
        />
        {classrooms.length > 1 && (
          <div style={{ padding: "4px 16px 0" }}>
            <ClassFilterChips
              classrooms={classrooms}
              selectedClassroomId={selectedClassroomId}
              onChange={selectClassroom}
              busy={classroomBusy}
            />
          </div>
        )}
        <EmptyState
          title="No curriculum yet"
          body="Once an admin assigns a curriculum to this classroom, you'll see subjects, topics, and subtopics here so you can record progress for each child."
          ctaHref="/admin/curriculum"
          ctaLabel="Open curriculum admin"
        />
      </div>
    );
  }

  return (
    <ProgressFeatureLoaded
      key={cp.classroomId}
      groups={cp.groups}
      subjects={cp.subjects}
      topics={cp.topics}
      subtopics={cp.subtopics}
      students={cp.students}
    />
  );
}

function ProgressFeatureLoaded({
  groups,
  subjects,
  topics,
  subtopics,
  students,
}: {
  groups: ClassroomGroup[];
  subjects: ClassroomProgressSubject[];
  topics: ClassroomProgressTopic[];
  subtopics: ClassroomProgressSubtopic[];
  students: ClassroomProgressStudent[];
}) {
  const store = useMontessori();
  const { selectedClassroomId, selectClassroom, classroomBusy } = store;
  const classrooms = store.classrooms.filter((classroom) => classroom.supportsProgress !== false);
  const groupsEnabled = classroomGroupsEnabled() || groups.length > 0;

  const [groupId, setGroupId] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (groupId && !groups.some((g) => g.id === groupId)) setGroupId(null);
  }, [groups, groupId]);

  const visibleStudents = React.useMemo(
    () => (groupId ? students.filter((s) => s.groupId === groupId) : students),
    [students, groupId]
  );
  const presentStudents = React.useMemo(
    () => visibleStudents.filter((s) => s.present),
    [visibleStudents]
  );

  const subjectNameById = React.useMemo(
    () => new Map(subjects.map((subject) => [subject.id, subject.name] as const)),
    [subjects]
  );
  const topicById = React.useMemo(
    () => new Map(topics.map((topic) => [topic.id, topic] as const)),
    [topics]
  );
  const topicSchemaById = React.useMemo(
    () => new Map(topics.map((topic) => [topic.id, topic.markingSchema] as const)),
    [topics]
  );
  const subtopicSchemaById = React.useMemo(
    () =>
      new Map(
        subtopics.map(
          (subtopic) =>
            [subtopic.id, topicSchemaById.get(subtopic.topicId) ?? ("ipm" as const)] as const
        )
      ),
    [subtopics, topicSchemaById]
  );
  const schemaForSubtopic = React.useCallback(
    (subtopicId: string) => subtopicSchemaById.get(subtopicId) ?? "ipm",
    [subtopicSchemaById]
  );
  const sel = useSelection(presentStudents, schemaForSubtopic);

  // Normal browsing subject + topic state (preserved intact while searching).
  const [subjectId, setSubjectId] = React.useState<string>(ALL_SUBJECTS);
  const browseVisibleTopics = React.useMemo(
    () => (subjectId === ALL_SUBJECTS ? topics : topics.filter((t) => t.subjectId === subjectId)),
    [topics, subjectId]
  );
  const [topicId, setTopicId] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (topicId && !browseVisibleTopics.some((t) => t.id === topicId)) {
      setTopicId(null);
      sel.clear();
    }
  }, [browseVisibleTopics, topicId, sel]);

  // Cross-curriculum search state.
  const [searchQuery, setSearchQuery] = React.useState("");
  const [searchSubjectId, setSearchSubjectId] = React.useState<string | null>(null);
  const [searchTopicId, setSearchTopicId] = React.useState<string | null>(null);

  const searchIndex = React.useMemo(
    () => buildCurriculumSearchIndex(subjects, topics, subtopics),
    [subjects, topics, subtopics]
  );
  const searchResult = React.useMemo(
    () => searchCurriculumIndex(searchIndex, searchQuery),
    [searchIndex, searchQuery]
  );
  const isSearching = searchResult.isSearching;

  const effectiveSearchSubjectId =
    isSearching && searchSubjectId && searchResult.matchingSubjectIds.has(searchSubjectId)
      ? searchSubjectId
      : null;
  const effectiveSearchTopicId =
    isSearching &&
    searchTopicId &&
    searchResult.matchingTopicIds.has(searchTopicId) &&
    (!effectiveSearchSubjectId ||
      topicById.get(searchTopicId)?.subjectId === effectiveSearchSubjectId)
      ? searchTopicId
      : null;

  const [info, setInfo] = React.useState<{ subtopicId: string; rect: DOMRect } | null>(null);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [pendingProgressMedia, setPendingProgressMedia] = React.useState<{
    studentId: string;
    studentName: string;
    commandId?: string;
  } | null>(null);

  // Scroll preservation across search entry/exit.
  const desktopGridRef = React.useRef<HTMLDivElement | null>(null);
  const mobileGridRef = React.useRef<HTMLDivElement | null>(null);
  const savedScrollRef = React.useRef<{
    desktopTop: number;
    desktopLeft: number;
    mobileTop: number;
    mobileLeft: number;
    windowY: number;
  } | null>(null);
  const wasSearchingRef = React.useRef(false);

  const handleSearchChange = React.useCallback(
    (next: string) => {
      if (!isSearching && next.trim().length > 0) {
        savedScrollRef.current = {
          desktopTop: desktopGridRef.current?.scrollTop ?? 0,
          desktopLeft: desktopGridRef.current?.scrollLeft ?? 0,
          mobileTop: mobileGridRef.current?.scrollTop ?? 0,
          mobileLeft: mobileGridRef.current?.scrollLeft ?? 0,
          windowY: typeof window !== "undefined" ? window.scrollY : 0,
        };
      }
      setSearchQuery(next);
      setSearchSubjectId(null);
      setSearchTopicId(null);
      setInfo(null);
    },
    [isSearching]
  );

  const clearSearch = React.useCallback(() => {
    setSearchQuery("");
    setSearchSubjectId(null);
    setSearchTopicId(null);
    setInfo(null);
  }, []);

  const currentBrowseTopic = topicId
    ? (browseVisibleTopics.find((t) => t.id === topicId) ?? null)
    : null;

  const railSubjects = React.useMemo(
    () =>
      isSearching
        ? searchIndex.orderedSubjects.filter((s) => searchResult.matchingSubjectIds.has(s.id))
        : searchIndex.orderedSubjects,
    [isSearching, searchIndex.orderedSubjects, searchResult.matchingSubjectIds]
  );

  const railTopics = React.useMemo(
    () =>
      isSearching
        ? searchIndex.orderedTopics.filter(
            (t) =>
              searchResult.matchingTopicIds.has(t.id) &&
              (!effectiveSearchSubjectId || t.subjectId === effectiveSearchSubjectId)
          )
        : browseVisibleTopics,
    [
      isSearching,
      searchIndex.orderedTopics,
      searchResult.matchingTopicIds,
      effectiveSearchSubjectId,
      browseVisibleTopics,
    ]
  );

  const subtopicsByTopic = React.useMemo(() => {
    const m = new Map<string, ClassroomProgressSubtopic[]>();
    for (const st of subtopics) {
      const arr = m.get(st.topicId) ?? [];
      arr.push(st);
      m.set(st.topicId, arr);
    }
    for (const arr of m.values()) arr.sort((a, b) => a.sortOrder - b.sortOrder);
    return m;
  }, [subtopics]);

  const sections = React.useMemo<MatrixSection[]>(() => {
    if (isSearching) {
      const topicsInScope = effectiveSearchTopicId
        ? railTopics.filter((t) => t.id === effectiveSearchTopicId)
        : railTopics;
      return topicsInScope
        .map((t) => ({
          topicId: t.id,
          topicName: t.name,
          subjectId: t.subjectId,
          subjectName: subjectNameById.get(t.subjectId),
          subtopics: searchResult.matchingSubtopicsByTopicId.get(t.id) ?? [],
        }))
        .filter((s) => s.subtopics.length > 0);
    }
    const topicsToShow = currentBrowseTopic ? [currentBrowseTopic] : browseVisibleTopics;
    return topicsToShow
      .map((t) => ({
        topicId: t.id,
        topicName: t.name,
        subjectId: t.subjectId,
        subjectName: subjectNameById.get(t.subjectId),
        subtopics: subtopicsByTopic.get(t.id) ?? [],
      }))
      .filter((s) => s.subtopics.length > 0);
  }, [
    isSearching,
    effectiveSearchTopicId,
    railTopics,
    subjectNameById,
    searchResult.matchingSubtopicsByTopicId,
    currentBrowseTopic,
    browseVisibleTopics,
    subtopicsByTopic,
  ]);

  const showSectionHeaders = isSearching || currentBrowseTopic === null;
  const showSubjectInHeaders =
    isSearching && effectiveSearchSubjectId === null && searchResult.matchingSubjectIds.size > 1;

  const visibleSubtopics = React.useMemo(
    () =>
      sections.flatMap((s) =>
        s.subtopics.map((st) => ({
          id: st.id,
          name: st.name,
          topicId: s.topicId,
          topicName: s.topicName,
          markingSchema: topicSchemaById.get(s.topicId) ?? "ipm",
        }))
      ),
    [sections, topicSchemaById]
  );

  // Scroll to top when viewing search matches; restore prior scroll + prune
  // invisible selections when search clears.
  React.useEffect(() => {
    if (isSearching) {
      if (desktopGridRef.current) desktopGridRef.current.scrollTop = 0;
      if (mobileGridRef.current) mobileGridRef.current.scrollTop = 0;
    } else if (wasSearchingRef.current) {
      const visibleIds = new Set(visibleSubtopics.map((st) => st.id));
      sel.pruneToVisible(visibleIds);
      const saved = savedScrollRef.current;
      if (saved) {
        if (desktopGridRef.current) {
          desktopGridRef.current.scrollTop = saved.desktopTop;
          desktopGridRef.current.scrollLeft = saved.desktopLeft;
        }
        if (mobileGridRef.current) {
          mobileGridRef.current.scrollTop = saved.mobileTop;
          mobileGridRef.current.scrollLeft = saved.mobileLeft;
        }
        if (
          typeof window !== "undefined" &&
          typeof window.scrollTo === "function" &&
          window.scrollY !== saved.windowY
        ) {
          try {
            window.scrollTo(0, saved.windowY);
          } catch {
            // Ignore in non-scrolling environments (e.g. jsdom).
          }
        }
      }
    }
    wasSearchingRef.current = isSearching;
  }, [
    isSearching,
    searchQuery,
    effectiveSearchSubjectId,
    effectiveSearchTopicId,
    visibleSubtopics,
    sel,
  ]);

  const searchStatusText = React.useMemo(() => {
    if (!isSearching) return null;
    if (searchResult.totalMatchingSubtopics === 0) {
      return "No matching topics or subtopics";
    }
    if (effectiveSearchSubjectId || effectiveSearchTopicId) {
      return `Showing ${visibleSubtopics.length} of ${searchResult.totalMatchingSubtopics} matches`;
    }
    const subLabel = `${searchResult.totalMatchingSubtopics} ${
      searchResult.totalMatchingSubtopics === 1 ? "subtopic" : "subtopics"
    }`;
    const topicLabel = `${searchResult.totalMatchingTopics} ${
      searchResult.totalMatchingTopics === 1 ? "topic" : "topics"
    }`;
    const subjectSuffix =
      searchResult.totalMatchingSubjects > 1
        ? ` · ${searchResult.totalMatchingSubjects} subjects`
        : "";
    return `${subLabel} · ${topicLabel}${subjectSuffix}`;
  }, [
    isSearching,
    searchResult.totalMatchingSubtopics,
    searchResult.totalMatchingTopics,
    searchResult.totalMatchingSubjects,
    effectiveSearchSubjectId,
    effectiveSearchTopicId,
    visibleSubtopics.length,
  ]);

  const searchSecondaryAction = React.useMemo(() => {
    if (!isSearching || (!effectiveSearchSubjectId && !effectiveSearchTopicId)) return null;
    return {
      label: "Show all",
      onClick: () => {
        setSearchSubjectId(null);
        setSearchTopicId(null);
      },
    };
  }, [isSearching, effectiveSearchSubjectId, effectiveSearchTopicId]);

  const allSubjectsCount = searchResult.totalMatchingSubtopics;
  const allTopicsCount = React.useMemo(() => {
    let sum = 0;
    for (const t of railTopics) {
      sum += searchResult.subtopicCountByTopicId.get(t.id) ?? 0;
    }
    return sum;
  }, [railTopics, searchResult.subtopicCountByTopicId]);

  const [composerOpen, setComposerOpen] = React.useState(false);
  const [commentChildId, setCommentChildId] = React.useState<string | null>(null);
  const [commentText, setCommentText] = React.useState("");

  const openComposer = React.useCallback(() => {
    sel.clear();
    setInfo(null);
    setComposerOpen(true);
  }, [sel]);
  const closeComposer = React.useCallback(() => {
    setComposerOpen(false);
    setCommentChildId(null);
    setCommentText("");
  }, []);
  const submitComment = React.useCallback(() => {
    const text = commentText.trim();
    if (!commentChildId || !text) return;
    void store.addStudentComment({ studentId: commentChildId, comment: text });
    closeComposer();
  }, [commentChildId, commentText, store, closeComposer]);

  // ESC clears selection/popover/sheet first; if none are open, clears active search.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (sel.count > 0 || info !== null || sheetOpen || composerOpen) {
        sel.clear();
        setInfo(null);
        setSheetOpen(false);
        setComposerOpen(false);
        return;
      }
      if (searchQuery.length > 0) {
        clearSearch();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sel, info, sheetOpen, composerOpen, searchQuery, clearSearch]);

  const switchTopic = React.useCallback(
    (id: string | null) => {
      if (isSearching) {
        const next = id === effectiveSearchTopicId ? null : id;
        sel.clear();
        setInfo(null);
        setSearchTopicId(next);
        return;
      }
      if (id === topicId) return;
      sel.clear();
      setInfo(null);
      setTopicId(id);
    },
    [isSearching, effectiveSearchTopicId, sel, topicId]
  );

  const switchSubject = React.useCallback(
    (id: string) => {
      if (isSearching) {
        const next = id === ALL_SUBJECTS ? null : id;
        if (next === effectiveSearchSubjectId) {
          if (next !== null) {
            sel.clear();
            setInfo(null);
            setSearchSubjectId(null);
            setSearchTopicId(null);
          }
          return;
        }
        sel.clear();
        setInfo(null);
        setSearchSubjectId(next);
        setSearchTopicId(null);
        return;
      }
      if (id === subjectId) return;
      sel.clear();
      setInfo(null);
      setSubjectId(id);
    },
    [isSearching, effectiveSearchSubjectId, sel, subjectId]
  );

  const switchGroup = React.useCallback(
    (id: string | null) => {
      if (id === groupId) return;
      sel.clear();
      setInfo(null);
      setGroupId(id);
    },
    [sel, groupId]
  );

  React.useEffect(() => {
    if (sel.count > 0 && composerOpen) closeComposer();
  }, [sel.count, composerOpen, closeComposer]);

  React.useEffect(() => {
    if (sel.count === 0) setSheetOpen(false);
  }, [sel.count]);

  const matrixSel: SelectionApi = {
    isSelected: sel.isSelected,
    toggle: sel.toggle,
    selectRow: sel.selectRow,
    selectColumn: sel.selectColumn,
    selectSubtopics: sel.selectSubtopics,
  };

  const onApply = () => {
    if (!sel.draftStatus || sel.count === 0) return;
    const metaById = new Map(visibleSubtopics.map((st) => [st.id, st] as const));
    const byTopic = new Map<
      string,
      {
        topicName: string;
        cells: Array<{ studentId: string; subtopicId: string; subtopicName: string }>;
      }
    >();
    for (const k of sel.selected) {
      const [studentId, subtopicId] = k.split(":");
      const meta = metaById.get(subtopicId);
      if (!meta) continue;
      const group = byTopic.get(meta.topicId) ?? { topicName: meta.topicName, cells: [] };
      group.cells.push({ studentId, subtopicId, subtopicName: meta.name });
      byTopic.set(meta.topicId, group);
    }
    const total = Array.from(byTopic.values()).reduce((n, g) => n + g.cells.length, 0);
    if (total === 0) return;

    const trimmed = sel.draftNote.trim();
    for (const [tId, group] of byTopic) {
      void store.applyBulkProgress({
        topicId: tId,
        topicName: group.topicName,
        cells: group.cells,
        status: sel.draftStatus,
        note: trimmed || undefined,
      });
    }
    ToastBus.push({
      message: `${total} update${total === 1 ? "" : "s"} saved${
        trimmed ? ` · note attached to ${total} ${total === 1 ? "child" : "children"}` : ""
      }`,
    });
    sel.clear();
  };

  const onApplyAndIncludeMedia = async () => {
    if (sel.count !== 1) return;
    const selectedKey = Array.from(sel.selected)[0];
    if (!selectedKey) return;
    const [studentId, subtopicId] = selectedKey.split(":");
    const subtopic = visibleSubtopics.find((entry) => entry.id === subtopicId);
    const student = students.find((entry) => entry.id === studentId);
    if (!subtopic || !student) return;

    const openMediaCapture = (commandId?: string) => {
      sel.clear();
      setSheetOpen(false);
      window.requestAnimationFrame(() => {
        setPendingProgressMedia({
          studentId,
          studentName: student.preferredName || student.fullName,
          commandId,
        });
      });
    };

    if (!sel.draftStatus) {
      openMediaCapture();
      return;
    }

    const result = await store.applyBulkProgress({
      topicId: subtopic.topicId,
      topicName: subtopic.topicName,
      cells: [{ studentId, subtopicId, subtopicName: subtopic.name }],
      status: sel.draftStatus,
      note: sel.draftNote.trim() || undefined,
    });
    const commandId = result?.updates.find(
      (entry) => entry.studentId === studentId && entry.subtopicId === subtopicId
    )?.commandId;
    if (!commandId) {
      ToastBus.push({
        message:
          "Progress saved, but the camera couldn't open. Please try Include photo/video again.",
      });
      return;
    }

    openMediaCapture(commandId);
  };

  const subtopicAtInfo = info ? (subtopics.find((s) => s.id === info.subtopicId) ?? null) : null;
  const topicAtInfo = subtopicAtInfo ? (topicById.get(subtopicAtInfo.topicId) ?? null) : null;
  const subjectAtInfo = topicAtInfo ? subjectNameById.get(topicAtInfo.subjectId) : undefined;

  const sheetTopicLabel = React.useMemo(() => {
    if (!isSearching && currentBrowseTopic) return currentBrowseTopic.name;
    const topicNames = new Set<string>();
    for (const k of sel.selected) {
      const subId = k.split(":")[1] ?? "";
      const st = visibleSubtopics.find((v) => v.id === subId);
      if (st) topicNames.add(st.topicName);
    }
    if (topicNames.size === 1) return Array.from(topicNames)[0] ?? "Selected cells";
    return "Selected cells";
  }, [isSearching, currentBrowseTopic, sel.selected, visibleSubtopics]);

  const activeSubjectIdForControls = isSearching
    ? (effectiveSearchSubjectId ?? ALL_SUBJECTS)
    : subjectId;
  const activeTopicIdForControls = isSearching ? effectiveSearchTopicId : topicId;

  const renderMatrixOrEmpty = (mobile: boolean) => {
    if (sections.length > 0) {
      return (
        <ProgressMatrix
          sections={sections}
          showSectionHeaders={showSectionHeaders}
          showSubjectInHeaders={showSubjectInHeaders}
          matchedAliasBySubtopicId={searchResult.matchedAliasBySubtopicId}
          gridRef={mobile ? mobileGridRef : desktopGridRef}
          students={presentStudents}
          progressByTopic={store.progressByTopic}
          sel={matrixSel}
          mobile={mobile}
          openInfoId={info?.subtopicId ?? null}
          onInfoOpen={(subtopicId, rect) =>
            setInfo((cur) => (cur && cur.subtopicId === subtopicId ? null : { subtopicId, rect }))
          }
        />
      );
    }
    if (isSearching) {
      return (
        <EmptyState
          title={`No matches for “${searchQuery.trim()}”`}
          body="No subjects, topics, or subtopics in this curriculum match those keywords. Try fewer words or search by material name."
          actionLabel="Clear search"
          actionTestId={
            mobile ? "progress-empty-clear-search-mobile" : "progress-empty-clear-search"
          }
          onAction={clearSearch}
        />
      );
    }
    return (
      <EmptyState
        title="No topics in this subject yet"
        body="Add a topic in the curriculum admin to start recording progress here."
        ctaHref="/admin/curriculum"
        ctaLabel="Open curriculum admin"
      />
    );
  };

  return (
    <div className="progress-root">
      <PageHeader
        title="Progress"
        subtitle="Record children's progress through the curriculum."
        actions={
          <DailyReportsPanel
            refreshKey={store.recentUpdates.length}
            classroomId={selectedClassroomId ?? store.classroomProgress?.classroomId}
            team={
              groupId
                ? {
                    name: groups.find((group) => group.id === groupId)?.name ?? "Current team",
                    studentIds: visibleStudents.map((student) => student.id),
                  }
                : undefined
            }
          />
        }
      />

      {topics.length === 0 ? (
        <EmptyState
          title="No topics in this subject yet"
          body="Add a topic in the curriculum admin to start recording progress here."
          ctaHref="/admin/curriculum"
          ctaLabel="Open curriculum admin"
        />
      ) : (
        <>
          {/* Desktop layout */}
          <div className={`hidden lg:grid ${styles.desktopGrid}`}>
            <LeftRail
              classrooms={classrooms}
              selectedClassroomId={selectedClassroomId}
              onClassChange={selectClassroom}
              classroomBusy={classroomBusy}
              groups={groupsEnabled ? groups : []}
              groupId={groupId}
              onGroupChange={switchGroup}
              searchQuery={searchQuery}
              onSearchChange={handleSearchChange}
              onSearchClear={clearSearch}
              isSearching={isSearching}
              searchStatusText={searchStatusText}
              searchSecondaryAction={searchSecondaryAction}
              subjects={railSubjects}
              subjectId={
                activeSubjectIdForControls === ALL_SUBJECTS ? null : activeSubjectIdForControls
              }
              onSubjectChange={(id) => switchSubject(id ?? ALL_SUBJECTS)}
              allSubjectsCount={allSubjectsCount}
              subtopicCountBySubjectId={searchResult.subtopicCountBySubjectId}
              topics={railTopics}
              topicId={activeTopicIdForControls}
              onTopicChange={switchTopic}
              allTopicsCount={allTopicsCount}
              subtopicCountByTopicId={searchResult.subtopicCountByTopicId}
              subjectNameById={subjectNameById}
              showTopicSubjectHint={showSubjectInHeaders}
              students={presentStudents}
              visibleSubtopics={visibleSubtopics}
              progressByTopic={store.progressByTopic}
            />
            <div className={styles.matrixPane}>{renderMatrixOrEmpty(false)}</div>
            <div className={styles.recentPanel}>
              <RecentUpdatesPanel
                entries={store.recentUpdates}
                students={students}
                onNewComment={openComposer}
              />
            </div>
          </div>

          {/* Mobile layout */}
          <div className={`lg:hidden ${styles.mobileColumn}`}>
            <div style={{ margin: "12px 16px 0" }}>
              <ProgressSearchInput
                value={searchQuery}
                onChange={handleSearchChange}
                onClear={clearSearch}
                placeholder="Search topics, materials…"
                statusText={searchStatusText}
                secondaryAction={searchSecondaryAction}
                variant="mobile"
                inputTestId="progress-search-input-mobile"
                clearTestId="progress-search-clear-mobile"
              />
              {isSearching && railSubjects.length > 1 ? (
                <div
                  className="scroll-quiet"
                  style={{
                    display: "flex",
                    gap: 6,
                    overflowX: "auto",
                    paddingTop: 8,
                    paddingBottom: 2,
                  }}
                >
                  <button
                    type="button"
                    className="tap"
                    onClick={() => switchSubject(ALL_SUBJECTS)}
                    style={{
                      fontSize: 12,
                      fontWeight: 500,
                      padding: "5px 10px",
                      borderRadius: 999,
                      whiteSpace: "nowrap",
                      background:
                        effectiveSearchSubjectId === null
                          ? "var(--color-ink)"
                          : "var(--color-surface)",
                      color:
                        effectiveSearchSubjectId === null
                          ? "var(--color-surface)"
                          : "var(--color-ink-secondary)",
                      border:
                        effectiveSearchSubjectId === null
                          ? "1px solid var(--color-ink)"
                          : "1px solid var(--color-border)",
                    }}
                  >
                    All ({allSubjectsCount})
                  </button>
                  {railSubjects.map((s) => {
                    const active = effectiveSearchSubjectId === s.id;
                    const cnt = searchResult.subtopicCountBySubjectId.get(s.id) ?? 0;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        className="tap"
                        onClick={() => switchSubject(s.id)}
                        style={{
                          fontSize: 12,
                          fontWeight: 500,
                          padding: "5px 10px",
                          borderRadius: 999,
                          whiteSpace: "nowrap",
                          background: active ? "var(--color-ink)" : "var(--color-surface)",
                          color: active ? "var(--color-surface)" : "var(--color-ink-secondary)",
                          border: active
                            ? "1px solid var(--color-ink)"
                            : "1px solid var(--color-border)",
                        }}
                      >
                        {s.name} ({cnt})
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
            <MobileProgressFilters
              classrooms={classrooms}
              selectedClassroomId={selectedClassroomId}
              onClassroomChange={selectClassroom}
              classroomBusy={classroomBusy}
              groups={groups}
              groupsEnabled={groupsEnabled}
              groupId={groupId}
              onGroupChange={switchGroup}
              isSearching={isSearching}
              searchQuery={searchQuery}
              subjects={railSubjects}
              subjectId={activeSubjectIdForControls}
              onSubjectChange={switchSubject}
              topics={railTopics}
              topicId={activeTopicIdForControls}
              onTopicChange={switchTopic}
            />
            <div
              style={{
                padding: "4px 16px 12px",
                display: "flex",
                flexDirection: "column",
                flex: 1,
                minHeight: 0,
              }}
            >
              {renderMatrixOrEmpty(true)}
            </div>
            <div style={{ padding: "0 16px 16px" }}>
              <div
                style={{
                  background: "var(--color-surface)",
                  border: "1px solid var(--color-border)",
                  borderRadius: 14,
                  overflow: "hidden",
                }}
              >
                <RecentUpdatesPanel
                  entries={store.recentUpdates}
                  students={students}
                  onNewComment={openComposer}
                />
              </div>
            </div>
          </div>
        </>
      )}

      <div className="hidden lg:block">
        {composerOpen ? (
          <BulkBar
            mode="comment"
            students={presentStudents}
            commentChildId={commentChildId}
            onCommentChild={setCommentChildId}
            commentText={commentText}
            onCommentText={setCommentText}
            onSubmit={submitComment}
            onCancel={closeComposer}
          />
        ) : (
          <BulkBar
            mode="cells"
            markingSchema={sel.markingSchema}
            count={sel.count}
            draftStatus={sel.draftStatus}
            draftNote={sel.draftNote}
            onDraftStatus={sel.setDraftStatus}
            onDraftNote={sel.setDraftNote}
            onApply={onApply}
            onRequestMedia={() => void onApplyAndIncludeMedia()}
            onCancel={sel.clear}
          />
        )}
      </div>

      <div className="lg:hidden">
        {sel.count > 0 && !sheetOpen && !composerOpen && (
          <SelectionCapsule
            count={sel.count}
            onClear={sel.clear}
            onApply={() => setSheetOpen(true)}
          />
        )}
        {sheetOpen && !composerOpen && (
          <BulkSheet
            mode="cells"
            topic={sheetTopicLabel}
            markingSchema={sel.markingSchema}
            count={sel.count}
            draftStatus={sel.draftStatus}
            draftNote={sel.draftNote}
            onDraftStatus={sel.setDraftStatus}
            onDraftNote={sel.setDraftNote}
            onApply={() => {
              onApply();
              setSheetOpen(false);
            }}
            onIncludeMedia={() => void onApplyAndIncludeMedia()}
            onClose={() => setSheetOpen(false)}
          />
        )}
        {composerOpen && (
          <BulkSheet
            mode="comment"
            students={presentStudents}
            commentChildId={commentChildId}
            onCommentChild={setCommentChildId}
            commentText={commentText}
            onCommentText={setCommentText}
            onSubmit={submitComment}
            onClose={closeComposer}
          />
        )}
      </div>

      {info && subtopicAtInfo && (
        <SubtopicPopover
          subtopic={subtopicAtInfo.name}
          subjectName={subjectAtInfo}
          topicName={topicAtInfo?.name}
          aliases={subtopicAtInfo.aliases}
          anchorRect={info.rect}
          onClose={() => setInfo(null)}
        />
      )}
      {pendingProgressMedia ? (
        <StudentMediaCapture
          key={`${pendingProgressMedia.studentId}:${pendingProgressMedia.commandId ?? "moment"}`}
          open
          studentId={pendingProgressMedia.studentId}
          studentName={pendingProgressMedia.studentName}
          progressCommandId={pendingProgressMedia.commandId}
          onClose={() => setPendingProgressMedia(null)}
          onShared={() => ToastBus.push({ message: "Progress update and family moment shared" })}
        />
      ) : null}
    </div>
  );
}
