"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { ToastBus } from "../primitives";
import { useIsMobile } from "../child-detail/use-is-mobile";
import type { Tone } from "../data";
import { NewReportModal } from "./new-report-modal";
import { NewReportMobile } from "./new-report-mobile";
import type { PickerChild } from "./child-picker";
import { type NewReportPayload, type PickerReportKind } from "./mock-data";
import type { StartClass } from "./class-step";
import { startNavigationFeedback } from "@/lib/navigation-feedback";
import { buildDefaultReportTemplateId } from "@/lib/reports/default-template";
import "./new-report.css";

const TONE_CYCLE: Tone[] = ["clay", "sage", "butter", "blue", "terracotta"];
function toneFor(id: string): Tone {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return TONE_CYCLE[Math.abs(h) % TONE_CYCLE.length];
}

type CapturedToday = Record<string, { voice: number; photos: number }>;

type NewReportTriggerProps = {
  /** Controlled open state (e.g. hero CTA on reports landing). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** When true, only the sheet/mobile flow renders — no "+ New report" chip. */
  hideButton?: boolean;
  /** After create, navigate here (`{id}` replaced). Default report-first path. */
  createdReportHref?: (reportId: string) => string;
  kinds?: PickerReportKind[];
};

/** Opens new-report flow — desktop modal or mobile full-screen steps. */
export function NewReportTrigger({
  open: openProp,
  onOpenChange,
  hideButton = false,
  kinds,
  createdReportHref = (id) => `/app/reports/${id}`,
}: NewReportTriggerProps = {}) {
  const [openInternal, setOpenInternal] = React.useState(false);
  const open = openProp ?? openInternal;
  const setOpen = onOpenChange ?? setOpenInternal;
  const [submitting, setSubmitting] = React.useState(false);
  const [roster, setRoster] = React.useState<PickerChild[]>([]);
  const [capturedToday, setCapturedToday] = React.useState<CapturedToday>({});
  const [loaded, setLoaded] = React.useState(false);
  const [classes, setClasses] = React.useState<StartClass[]>([]);
  const [startingMessage, setStartingMessage] = React.useState<string | null>(null);

  const mobile = useIsMobile();
  const router = useRouter();

  // Lazy-load on first open.
  React.useEffect(() => {
    if (!open || loaded) return;
    let cancelled = false;
    void Promise.all([
      fetch("/api/v1/roster?scope=all", { credentials: "include" }).then((r) => r.json()),
      fetch("/api/v1/captured-today", { credentials: "include" }).then((r) => r.json()),
      fetch("/api/v1/reports/classes", { credentials: "include" }).then((r) =>
        r.ok ? r.json() : { classes: [] }
      ),
    ])
      .then(([rost, capt, cls]) => {
        if (cancelled) return;
        const rosterRows = (
          (rost?.rows ?? []) as Array<{ id: string; fullName: string; age: string | null }>
        ).map((r) => ({
          id: r.id,
          name: r.fullName,
          age: r.age,
          tone: toneFor(r.id),
        }));
        setRoster(rosterRows);
        setCapturedToday(capt?.counts ?? {});
        setClasses((cls?.classes ?? []) as StartClass[]);
        setLoaded(true);
      })
      .catch((err) => {
        console.error("new-report data fetch failed", err);
        ToastBus.push({ message: "Couldn't load roster. Try again." });
      });
    return () => {
      cancelled = true;
    };
  }, [open, loaded]);

  const onSubmit = React.useCallback(
    async (picked: NewReportPayload) => {
      let payload = picked;
      if (payload.childId === null) {
        // Whole-class start: open the editor on the first child of the chosen
        // class. The editor's child switcher takes it from there.
        if (submitting) return;
        const room = classes.find((c) => c.id === payload.classroomId) ?? classes[0];
        const first = room?.children[0];
        if (!room || !first) {
          ToastBus.push({
            message: room
              ? `There are no children in ${room.name} yet.`
              : loaded
                ? "Couldn't load your classes. Close this and try again."
                : "Still loading your classes. Try again in a moment.",
          });
          return;
        }
        payload = {
          ...payload,
          childId: first.id,
          // Pin the class so the report lands in the class the teacher picked.
          templateId: buildDefaultReportTemplateId(room.id, payload.kind as "Daily" | "Major"),
        };
        setStartingMessage(`Setting up ${first.fullName.split(" ")[0]}'s report in ${room.name}…`);
      }
      const childId = payload.childId as string;
      if (payload.kind === "Project") {
        setSubmitting(true);
        try {
          const response = await fetch("/api/v1/project-letters", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ childId }),
          });
          const json = await response.json();
          if (!response.ok) throw new Error(json.error ?? "Couldn't create project letter");
          setOpen(false);
          router.push(createdReportHref(json.reportId));
        } catch (error) {
          ToastBus.push({
            message: error instanceof Error ? error.message : "Couldn't create project letter",
          });
        } finally {
          setSubmitting(false);
        }
        return;
      }
      if (payload.kind === "SEN") {
        setOpen(false);
        router.push(`/app/sen?child=${encodeURIComponent(childId)}`);
        return;
      }
      if (submitting) return;
      setSubmitting(true);
      try {
        const transcripts = payload.incidentTranscript?.trim()
          ? [payload.incidentTranscript.trim()]
          : [];
        const res = await fetch("/api/v1/reports", {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            childId,
            kind: payload.kind,
            templateId: payload.templateId,
            termId: payload.termId,
            transcripts,
            notes: [],
            tokenMap: [],
          }),
        });
        if (!res.ok) {
          const j = (await res.json().catch(() => ({}))) as { error?: string };
          ToastBus.push({ message: j.error || "Couldn't create the report." });
          return;
        }
        const json = (await res.json()) as { reportId: string };
        const child = roster.find((c) => c.id === childId);
        ToastBus.push({
          message: child
            ? `Opening ${payload.kind === "Major" ? "end-of-term" : payload.kind.toLowerCase()} report for ${child.name.split(" ")[0]}…`
            : "Opening new report…",
        });
        setOpen(false);
        startNavigationFeedback();
        router.push(createdReportHref(json.reportId));
      } finally {
        setSubmitting(false);
        setStartingMessage(null);
      }
    },
    [router, roster, submitting, createdReportHref, setOpen, classes, loaded]
  );

  return (
    <>
      {!hideButton ? (
        <button
          type="button"
          className="tap nr-trigger"
          onClick={() => setOpen(true)}
          aria-label="New report"
        >
          <Plus size={14} strokeWidth={2} />
          <span>New report</span>
        </button>
      ) : null}

      {!mobile && (
        <NewReportModal
          open={open}
          onClose={() => setOpen(false)}
          onSubmit={onSubmit}
          roster={roster}
          capturedToday={capturedToday}
          submitting={submitting}
          kinds={kinds}
          classes={classes}
          startingMessage={startingMessage}
        />
      )}
      {mobile && (
        <NewReportMobile
          open={open}
          onClose={() => setOpen(false)}
          onSubmit={onSubmit}
          roster={roster}
          capturedToday={capturedToday}
          submitting={submitting}
          kinds={kinds}
          classes={classes}
          startingMessage={startingMessage}
        />
      )}
    </>
  );
}
