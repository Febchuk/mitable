"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { FilterSelect, cardStyle } from "@/components/montessori/page-header";
import { defaultSchoolTermId, type SchoolTerm } from "@/lib/queries/school-terms";

type Preview = {
  classroom: string;
  term: string;
  reports: Array<{ id: string; updatedAt: string }>;
};
const buttonStyle: React.CSSProperties = {
  padding: "10px 14px",
  borderRadius: 8,
  border: "1px solid var(--color-border)",
  background: "var(--color-surface)",
  color: "var(--color-ink)",
  fontWeight: 600,
};

export function PublishTeam({
  classrooms,
  terms,
  previewOnly = false,
}: {
  classrooms: Array<{ id: string; name: string }>;
  terms: SchoolTerm[];
  previewOnly?: boolean;
}) {
  const router = useRouter();
  const [classroomId, setClassroomId] = React.useState("");
  const [termId, setTermId] = React.useState(defaultSchoolTermId(terms) ?? "");
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");
  async function load() {
    setBusy(true);
    setPreview(null);
    setMessage("");
    try {
      const response = await fetch(
        `/api/v1/reports/publish-team?${new URLSearchParams({ classroomId, termId })}`
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not load preview");
      setPreview(result);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function publish() {
    if (!preview || busy) return;
    setBusy(true);
    try {
      const response = await fetch("/api/v1/reports/publish-team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classroomId, termId, reports: preview.reports }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not publish reports");
      const failed = result.outcomes.filter((row: { ok: boolean }) => !row.ok);
      setMessage(
        `${result.outcomes.length - failed.length} reports published. ${failed.length ? `${failed.length} need attention: ${[...new Set(failed.map((row: { error: string }) => row.error))].join(" ")}` : "Parents can now view these results."}`
      );
      setPreview(null);
      router.refresh();
    } catch (error) {
      setMessage((error as Error).message);
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section style={{ ...cardStyle, margin: 24, padding: 20 }}>
      <h2 style={{ fontSize: 18, marginTop: 0 }}>Publish end-of-term results by team</h2>
      <p>
        Only school admins can publish. Review and approve reports first; drafts and
        already-published reports are excluded.
      </p>
      <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
          <FilterSelect
            label="Team / classroom"
            value={classroomId}
            onChange={(value) => {
              setClassroomId(value);
              setPreview(null);
              setMessage("");
            }}
            options={[
              { value: "", label: "Choose a team" },
              ...classrooms.map((room) => ({ value: room.id, label: room.name })),
            ]}
          />
          <FilterSelect
            label="Term"
            value={termId}
            onChange={(value) => {
              setTermId(value);
              setPreview(null);
              setMessage("");
            }}
            options={terms.map((term) => ({ value: term.id, label: term.name }))}
          />
          <button
            type="button"
            style={buttonStyle}
            disabled={!classroomId || !termId || busy}
            onClick={() => void load()}
          >
            Review publication
          </button>
        </div>
        {preview && (
          <div role="region" aria-label="Confirm team publication" style={{ marginTop: 16 }}>
            <p>
              <strong>
                {preview.classroom} — {preview.term}
              </strong>
              : {preview.reports.length} approved end-of-term reports.
            </p>
            <p>
              Publishing makes these results visible to their parents and queues report emails. This
              cannot be undone here.
            </p>
            {previewOnly && (
              <p>Local preview only: publishing is disabled. No results or emails will be sent.</p>
            )}
            <button
              type="button"
              style={{ ...buttonStyle, background: "var(--color-terracotta)", color: "white" }}
              disabled={
                previewOnly || !preview.reports.length || preview.reports.length > 100 || busy
              }
              onClick={() => void publish()}
            >
              Publish {preview.reports.length} reports and notify parents
            </button>{" "}
            <button type="button" style={buttonStyle} onClick={() => setPreview(null)}>
              Cancel
            </button>
            {preview.reports.length > 100 && (
              <p>
                Publish smaller selections individually; this action supports up to 100 reports.
              </p>
            )}
          </div>
        )}
      </fieldset>
      <p role="status">{busy ? "Working…" : message}</p>
    </section>
  );
}
