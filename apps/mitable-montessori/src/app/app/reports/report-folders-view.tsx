"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronRight, FileText, Folder } from "lucide-react";
import { cardStyle } from "@/components/montessori/page-header";
import {
  buildReportFolders,
  type ClassFolder,
  type FolderReport,
  type PeriodFolder,
} from "@/lib/reports/report-folders";

type Path =
  | { level: "root" }
  | { level: "section"; section: "daily" | "term" | "other" }
  | { level: "period"; section: "daily" | "term"; periodKey: string }
  | { level: "class"; section: "daily" | "term"; periodKey: string; classKey: string };

const STATUS_TEXT: Record<string, string> = {
  draft: "Draft",
  changes_requested: "Changes requested",
  submitted_for_review: "Awaiting review",
  in_review: "In review",
  approved: "Approved",
  sent: "Sent",
};

const KIND_TEXT: Record<string, string> = {
  incident: "Incident",
  sen: "SEN",
  project: "Project letter",
};

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

function formatDay(iso: string, locale: string) {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(locale, { weekday: "long", month: "short", day: "numeric" });
}

function formatPeriod(label: string, locale: string) {
  const [start, end] = label.split("…");
  if (!end) return label;
  const fmt = (v: string) => {
    const d = new Date(`${v}T12:00:00`);
    return Number.isNaN(d.getTime())
      ? v
      : d.toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric" });
  };
  return `${fmt(start)} – ${fmt(end)}`;
}

const rowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 12,
  width: "100%",
  padding: "14px 18px",
  border: 0,
  borderTop: "1px solid var(--color-border)",
  background: "transparent",
  textAlign: "left",
  font: "inherit",
  color: "var(--color-ink)",
  cursor: "pointer",
  textDecoration: "none",
};

function FolderRow({
  title,
  detail,
  onOpen,
  first,
}: {
  title: string;
  detail: string;
  onOpen: () => void;
  first?: boolean;
}) {
  return (
    <button
      type="button"
      className="tap"
      style={{ ...rowStyle, borderTop: first ? 0 : rowStyle.borderTop }}
      onClick={onOpen}
    >
      <Folder size={18} strokeWidth={1.8} aria-hidden style={{ color: "var(--color-ink-muted)" }} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontWeight: 600, fontSize: 14 }}>{title}</span>
        <span style={{ display: "block", fontSize: 12.5, color: "var(--color-ink-muted)" }}>
          {detail}
        </span>
      </span>
      <ChevronRight size={16} aria-hidden style={{ color: "var(--color-ink-muted)" }} />
    </button>
  );
}

function ReportRow<T extends FolderReport>({
  report,
  href,
  sub,
  first,
}: {
  report: T;
  href: string;
  sub?: string;
  first?: boolean;
}) {
  return (
    <Link href={href} style={{ ...rowStyle, borderTop: first ? 0 : rowStyle.borderTop }}>
      <FileText
        size={17}
        strokeWidth={1.8}
        aria-hidden
        style={{ color: "var(--color-ink-muted)" }}
      />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontWeight: 600, fontSize: 14 }}>
          {report.studentName}
        </span>
        {sub ? (
          <span style={{ display: "block", fontSize: 12.5, color: "var(--color-ink-muted)" }}>
            {sub}
          </span>
        ) : null}
      </span>
      <span style={{ fontSize: 12.5, color: "var(--color-ink-secondary)" }}>
        {STATUS_TEXT[report.status] ?? report.status}
      </span>
    </Link>
  );
}

/**
 * Reports as folders: Daily → day → class, End-of-term → term → class, and
 * Other for one-child reports. A class folder lists each child's report and
 * opens the editor, whose class bar switches between children.
 */
export function ReportFoldersView<T extends FolderReport>({
  rows,
  detailHref,
  locale,
}: {
  rows: T[];
  detailHref: (id: string) => string;
  locale: string;
}) {
  const folders = React.useMemo(() => buildReportFolders(rows), [rows]);
  const [path, setPath] = React.useState<Path>({ level: "root" });

  const periodsFor = (section: "daily" | "term") =>
    section === "daily" ? folders.daily : folders.endOfTerm;
  const sectionTitle = (section: "daily" | "term" | "other") =>
    section === "daily"
      ? "Daily reports"
      : section === "term"
        ? "End-of-term reports"
        : "Other reports";
  const periodTitle = (section: "daily" | "term", p: PeriodFolder<T>) =>
    section === "daily"
      ? formatDay(p.label, locale)
      : p.key.startsWith("period:")
        ? formatPeriod(p.label, locale)
        : p.label;

  const period =
    path.level === "period" || path.level === "class"
      ? periodsFor(path.section).find((p) => p.key === path.periodKey)
      : undefined;
  const room: ClassFolder<T> | undefined =
    path.level === "class" ? period?.classes.find((c) => c.key === path.classKey) : undefined;

  // Folders can empty out when filters change; fall back to the nearest level.
  React.useEffect(() => {
    if ((path.level === "period" || path.level === "class") && !period) setPath({ level: "root" });
    else if (path.level === "class" && !room && period)
      setPath({ level: "period", section: path.section, periodKey: period.key });
  }, [path, period, room]);

  const crumbs: Array<{ label: string; to: Path | null }> = [
    { label: "All reports", to: { level: "root" } },
  ];
  if (path.level !== "root") {
    crumbs.push({
      label: sectionTitle(path.section),
      to: { level: "section", section: path.section },
    });
  }
  if ((path.level === "period" || path.level === "class") && period) {
    crumbs.push({
      label: periodTitle(path.section, period),
      to: { level: "period", section: path.section, periodKey: period.key },
    });
  }
  if (path.level === "class" && room) crumbs.push({ label: room.classroomName, to: null });
  crumbs[crumbs.length - 1] = { ...crumbs[crumbs.length - 1], to: null };

  let body: React.ReactNode;
  if (path.level === "root") {
    const entries = [
      {
        section: "term" as const,
        detail: plural(folders.endOfTerm.length, "term", "terms"),
        count: folders.endOfTerm.length,
      },
      {
        section: "daily" as const,
        detail: plural(folders.daily.length, "day", "days"),
        count: folders.daily.length,
      },
      {
        section: "other" as const,
        detail: `${plural(folders.other.length, "report", "reports")} · incident, SEN and project letters`,
        count: folders.other.length,
      },
    ].filter((e) => e.count > 0);
    body = entries.map((e, i) => (
      <FolderRow
        key={e.section}
        first={i === 0}
        title={sectionTitle(e.section)}
        detail={e.detail}
        onOpen={() => setPath({ level: "section", section: e.section })}
      />
    ));
  } else if (path.level === "section" && path.section === "other") {
    body = folders.other.map((r, i) => (
      <ReportRow
        key={r.id}
        first={i === 0}
        report={r}
        href={detailHref(r.id)}
        sub={`${KIND_TEXT[r.reportType] ?? r.reportType} · ${r.classroomName ?? "Class"}`}
      />
    ));
  } else if (path.level === "section") {
    const section = path.section as "daily" | "term";
    body = periodsFor(section).map((p, i) => (
      <FolderRow
        key={p.key}
        first={i === 0}
        title={periodTitle(section, p)}
        detail={`${plural(p.classes.length, "class", "classes")} · ${plural(p.reportCount, "report", "reports")}`}
        onOpen={() => setPath({ level: "period", section, periodKey: p.key })}
      />
    ));
  } else if (path.level === "period" && period) {
    const section = path.section;
    body = period.classes.map((c, i) => (
      <FolderRow
        key={c.key}
        first={i === 0}
        title={c.classroomName}
        detail={plural(c.reports.length, "report", "reports")}
        onOpen={() => setPath({ level: "class", section, periodKey: period.key, classKey: c.key })}
      />
    ));
  } else if (room) {
    body = room.reports.map((r, i) => (
      <ReportRow key={r.id} first={i === 0} report={r} href={detailHref(r.id)} />
    ));
  }

  return (
    <div style={{ padding: "16px 24px 60px" }}>
      <nav
        aria-label="Folder"
        style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10, fontSize: 13 }}
      >
        {crumbs.map((c, i) => (
          <React.Fragment key={`${c.label}-${i}`}>
            {i > 0 ? <span style={{ color: "var(--color-ink-muted)" }}>›</span> : null}
            {c.to ? (
              <button
                type="button"
                onClick={() => setPath(c.to as Path)}
                style={{
                  border: 0,
                  background: "transparent",
                  padding: 0,
                  font: "inherit",
                  color: "var(--color-ink-muted)",
                  cursor: "pointer",
                  textDecoration: "underline",
                }}
              >
                {c.label}
              </button>
            ) : (
              <span style={{ fontWeight: 600, color: "var(--color-ink)" }} aria-current="location">
                {c.label}
              </span>
            )}
          </React.Fragment>
        ))}
      </nav>
      {room && room.reports.length > 0 ? (
        <p style={{ margin: "0 0 10px", fontSize: 13, color: "var(--color-ink-muted)" }}>
          Open any child to write. The bar at the top of the editor moves between every child in the
          class, including children with no report yet.
        </p>
      ) : null}
      <div style={cardStyle}>{body}</div>
    </div>
  );
}
