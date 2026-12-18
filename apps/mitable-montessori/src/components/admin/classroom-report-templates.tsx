"use client";

import * as React from "react";
import Link from "next/link";
import { ToastBus } from "@/components/montessori/primitives";

type KindState = {
  templateId: string | null;
  fallback: { id: string; name: string } | null;
  options: Array<{ id: string; name: string }>;
};
type Kinds = Record<"Daily" | "Major" | "Incident", KindState>;

const LABELS: Array<{ kind: keyof Kinds; label: string }> = [
  { kind: "Major", label: "End-of-term report" },
  { kind: "Daily", label: "Daily report" },
  { kind: "Incident", label: "Incident report" },
];

const selectStyle: React.CSSProperties = {
  width: "100%",
  maxWidth: 340,
  fontSize: 13,
  padding: "8px 10px",
  borderRadius: 8,
  border: "1px solid var(--color-border)",
  background: "var(--color-canvas)",
  color: "var(--color-ink)",
  fontFamily: "inherit",
};

/** Classroom settings: which report template this class uses for each kind of report. */
export function ClassroomReportTemplates({ classroomId }: { classroomId: string }) {
  const [kinds, setKinds] = React.useState<Kinds | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busyKind, setBusyKind] = React.useState<keyof Kinds | null>(null);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/admin/classroom-report-templates?classroom_id=${classroomId}`, {
        credentials: "include",
      });
      const data = (await res.json().catch(() => ({}))) as { kinds?: Kinds; error?: string };
      if (!res.ok || !data.kinds) throw new Error(data.error || "Could not load report templates");
      setKinds(data.kinds);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load report templates");
    }
  }, [classroomId]);

  React.useEffect(() => {
    setKinds(null);
    void load();
  }, [load]);

  const choose = async (kind: keyof Kinds, templateId: string | null) => {
    setBusyKind(kind);
    try {
      const res = await fetch("/api/admin/classroom-report-templates", {
        method: "PUT",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ classroom_id: classroomId, kind, template_id: templateId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        reportsMoved?: number;
      };
      if (!res.ok) throw new Error(data.error || "Could not save");
      ToastBus.push({
        message: data.reportsMoved
          ? `Saved. ${data.reportsMoved} unsent ${data.reportsMoved === 1 ? "report" : "reports"} in this class now follow it.`
          : "Saved",
      });
      await load();
    } catch (e) {
      ToastBus.push({ message: e instanceof Error ? e.message : "Could not save" });
    } finally {
      setBusyKind(null);
    }
  };

  return (
    <div style={{ marginTop: 10, maxWidth: 360 }}>
      <div className="label-cap" style={{ color: "var(--color-ink-muted)", marginBottom: 4 }}>
        Report templates
      </div>
      <p style={{ margin: "0 0 8px", fontSize: 12, color: "var(--color-ink-secondary)" }}>
        The layout this class uses for each kind of report. Picking one rewrites the class&apos;s
        unsent reports to it, with only its sections; teachers can still delete any section
        afterwards.{" "}
        <Link href="/admin/report-templates" className="underline">
          Edit templates
        </Link>
      </p>
      {error ? (
        <p role="alert" style={{ margin: 0, fontSize: 12, color: "var(--color-terracotta-deep)" }}>
          {error}
        </p>
      ) : !kinds ? (
        <p style={{ margin: 0, fontSize: 12, color: "var(--color-ink-muted)" }}>Loading…</p>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {LABELS.map(({ kind, label }) => {
            const state = kinds[kind];
            const id = `classroom-template-${kind}`;
            return (
              <div key={kind}>
                <label
                  htmlFor={id}
                  style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                >
                  {label}
                </label>
                <select
                  id={id}
                  className="tap"
                  disabled={busyKind === kind}
                  value={state.templateId ?? ""}
                  onChange={(event) => void choose(kind, event.target.value || null)}
                  style={selectStyle}
                >
                  <option value="">
                    {state.fallback
                      ? `Class type default (${state.fallback.name})`
                      : "Built-in layout"}
                  </option>
                  {state.options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="tap underline"
                  disabled={busyKind === kind}
                  onClick={() => void choose(kind, state.templateId)}
                  style={{
                    marginTop: 4,
                    padding: 0,
                    border: 0,
                    background: "none",
                    fontSize: 12,
                    color: "var(--color-ink-secondary)",
                    cursor: "pointer",
                  }}
                >
                  Apply again to unsent reports
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
