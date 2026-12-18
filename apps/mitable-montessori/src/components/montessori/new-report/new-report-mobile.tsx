"use client";

import * as React from "react";
import { ArrowLeft, ArrowRight, Clock, Search, X } from "lucide-react";
import { initialsFor } from "../data";
import { type PickerChild } from "./child-picker";
import { IncidentCaptureStep } from "./incident-capture-step";
import { ReportTypePicker } from "./report-type-picker";
import { ReportTermPicker } from "./report-term-picker";
import { ClassPicker, StartingNotice, type StartClass } from "./class-step";
import { buildBuiltinReportTemplateId } from "@/lib/reports/default-template";
import {
  isClassReportKind,
  type NewReportPayload,
  type PickerReportKind as ReportKind,
} from "./mock-data";

type Step = 1 | 2 | 3 | 4 | 5;
type CapturedToday = Record<string, { voice: number; photos: number }>;

export function NewReportMobile({
  open,
  onClose,
  onSubmit,
  roster,
  capturedToday,
  submitting,
  kinds,
  classes = [],
  startingMessage = null,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: NewReportPayload) => void;
  roster: PickerChild[];
  capturedToday: CapturedToday;
  submitting?: boolean;
  kinds?: ReportKind[];
  classes?: StartClass[];
  startingMessage?: string | null;
}) {
  const [step, setStep] = React.useState<Step>(1);
  const [pendingTermId, setPendingTermId] = React.useState<string | undefined>(undefined);
  const [child, setChild] = React.useState<PickerChild | null>(null);
  const [reportKind, setReportKind] = React.useState<ReportKind | null>(null);
  const [query, setQuery] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setStep(1);
      setChild(null);
      setReportKind(null);
      setPendingTermId(undefined);
      setQuery("");
    }
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  // Daily and end-of-term reports open for the whole class; the editor's
  // dropdown switches children. Other types still need one child up front.
  const onlyKind = kinds?.length === 1 ? kinds[0] : null;
  const startClassReport = (kind: "Daily" | "Major", termId?: string, classroomId?: string) =>
    onSubmit({
      childId: null,
      classroomId,
      kind,
      termId,
      templateId: buildBuiltinReportTemplateId(kind),
    });
  const continueToClass = (kind: "Daily" | "Major", termId?: string) => {
    if (classes.length > 1) {
      setPendingTermId(termId);
      setStep(5);
      return;
    }
    startClassReport(kind, termId, classes[0]?.id);
  };

  const submitForChild = (picked: PickerChild, kind: ReportKind, incidentTranscript?: string) => {
    if (isClassReportKind(kind)) return;
    onSubmit({
      childId: picked.id,
      kind,
      templateId:
        kind === "SEN"
          ? "__sen__"
          : kind === "Project"
            ? "__project__"
            : buildBuiltinReportTemplateId(kind),
      incidentTranscript,
    });
  };

  const typeStepVisible = step === 1 && !(onlyKind && !isClassReportKind(onlyKind));
  const childKind: ReportKind | null =
    reportKind ?? (onlyKind && !isClassReportKind(onlyKind) ? onlyKind : null);

  return (
    <div className="nr-mobile-fullscreen" role="dialog" aria-modal="true">
      {step === 1 && typeStepVisible && startingMessage ? (
        <StartingNotice message={startingMessage} />
      ) : null}
      {typeStepVisible && (
        <Step2Type
          reportKind={reportKind}
          onPick={(kind) => {
            setReportKind(kind);
            if (kind === "Major") setStep(4);
            else if (kind === "Daily") continueToClass("Daily");
            else setStep(2);
          }}
          submitting={submitting}
          kinds={kinds}
          onClose={onClose}
        />
      )}
      {(step === 2 || (step === 1 && !typeStepVisible)) && childKind && (
        <Step1Child
          child={child}
          query={query}
          setQuery={setQuery}
          onPick={(c) => {
            setChild(c);
            if (childKind === "Incident") setStep(3);
            else submitForChild(c, childKind);
          }}
          onBack={onlyKind ? undefined : () => setStep(1)}
          onClose={onClose}
          roster={roster}
          capturedToday={capturedToday}
        />
      )}
      {step === 3 && child && (
        <div className="nr-m-incident-wrap">
          <IncidentCaptureStep
            childFirstName={child.name.split(" ")[0]}
            onBack={() => setStep(2)}
            onContinue={(transcript) => submitForChild(child, "Incident", transcript)}
            submitting={submitting}
          />
        </div>
      )}
      {step === 4 && (
        <>
          <div className="nr-m-head">
            <button
              type="button"
              className="nr-m-iconbtn"
              onClick={() => setStep(1)}
              aria-label="Back to report type"
            >
              <ArrowLeft size={18} />
            </button>
            <span className="nr-m-title">End-of-term reports</span>
          </div>
          <div className="nr-m-page-head">
            <h1>Which term?</h1>
            <p>You&rsquo;ll write each child&rsquo;s report from one editor.</p>
          </div>
          <div className="nr-m-body" style={{ padding: 20 }}>
            {startingMessage ? <StartingNotice message={startingMessage} /> : null}
            <ReportTermPicker
              submitting={submitting}
              onContinue={(termId) => continueToClass("Major", termId)}
            />
          </div>
        </>
      )}
      {step === 5 && (
        <>
          <div className="nr-m-head">
            <button
              type="button"
              className="nr-m-iconbtn"
              onClick={() => setStep(reportKind === "Major" ? 4 : 1)}
              aria-label="Back"
            >
              <ArrowLeft size={18} />
            </button>
            <span className="nr-m-title">Which class?</span>
          </div>
          <div className="nr-m-page-head">
            <h1>Which class?</h1>
            <p>You&rsquo;ll write every child&rsquo;s report in this class from one editor.</p>
          </div>
          <div className="nr-m-body" style={{ padding: 20 }}>
            {startingMessage ? <StartingNotice message={startingMessage} /> : null}
            <ClassPicker
              classes={classes}
              disabled={submitting}
              onPick={(classroomId) =>
                reportKind === "Daily" || reportKind === "Major"
                  ? startClassReport(reportKind, pendingTermId, classroomId)
                  : undefined
              }
            />
          </div>
        </>
      )}
    </div>
  );
}

function Step1Child({
  child,
  query,
  setQuery,
  onPick,
  onBack,
  onClose,
  roster,
  capturedToday,
}: {
  child: PickerChild | null;
  query: string;
  setQuery: (q: string) => void;
  onPick: (c: PickerChild) => void;
  onBack?: () => void;
  onClose: () => void;
  roster: PickerChild[];
  capturedToday: CapturedToday;
}) {
  const filter = query.trim().toLowerCase();
  const matches = filter ? roster.filter((c) => c.name.toLowerCase().includes(filter)) : roster;
  const today = matches.filter((c) => capturedToday[c.id]);
  const others = matches.filter((c) => !capturedToday[c.id]);

  return (
    <>
      <div className="nr-m-head">
        <div className="nr-m-left">
          {onBack ? (
            <button type="button" className="nr-m-iconbtn" onClick={onBack} aria-label="Back">
              <ArrowLeft size={18} strokeWidth={2} />
            </button>
          ) : (
            <button type="button" className="nr-m-iconbtn" onClick={onClose} aria-label="Close">
              <X size={18} strokeWidth={2} />
            </button>
          )}
          <span className="nr-m-title">New report</span>
        </div>
        <DotRail step={2} total={2} />
      </div>

      <div className="nr-m-page-head">
        <div className="nr-m-crest">then ✿</div>
        <h1>Who&rsquo;s this for?</h1>
        <p>Type to filter, or pick from today&rsquo;s captures.</p>
      </div>

      <div className="nr-m-search">
        <Search size={16} strokeWidth={2} />
        <input
          placeholder="Search children…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search children"
        />
      </div>

      <div className="nr-m-body">
        {today.length > 0 && (
          <>
            <div className="nr-m-group-head">
              <Clock size={11} strokeWidth={2.5} />
              Captured today
            </div>
            {today.map((c) => (
              <MobileChildRow
                key={c.id}
                child={c}
                selected={child?.id === c.id}
                onPick={() => onPick(c)}
                badge={capturedToday[c.id]}
              />
            ))}
          </>
        )}
        {others.length > 0 && (
          <>
            {today.length > 0 ? <div className="nr-m-group-head">All children</div> : null}
            {others.map((c) => (
              <MobileChildRow
                key={c.id}
                child={c}
                selected={child?.id === c.id}
                onPick={() => onPick(c)}
              />
            ))}
          </>
        )}
        {matches.length === 0 && <div className="nr-empty-row">No children match.</div>}
      </div>

      <div className="nr-m-foot">
        <button
          type="button"
          className="nr-m-btn-primary"
          disabled={!child}
          onClick={() => child && onPick(child)}
        >
          {child ? "Continue" : "Choose a child to continue"}
        </button>
      </div>
    </>
  );
}

function Step2Type({
  kinds,
  reportKind,
  onPick,
  submitting,
  onClose,
}: {
  kinds?: ReportKind[];
  reportKind: ReportKind | null;
  onPick: (kind: ReportKind) => void;
  submitting?: boolean;
  onClose: () => void;
}) {
  return (
    <>
      <div className="nr-m-head">
        <div className="nr-m-left">
          <button type="button" className="nr-m-iconbtn" onClick={onClose} aria-label="Close">
            <X size={18} strokeWidth={2} />
          </button>
          <span className="nr-m-title">New report</span>
        </div>
        <DotRail step={1} total={2} />
      </div>

      <div className="nr-m-page-head">
        <div className="nr-m-crest">first up ✿</div>
        <h1>What kind of report?</h1>
        <p>Daily and end-of-term reports open for your whole class.</p>
      </div>

      <div className="nr-m-body">
        <ReportTypePicker selected={reportKind} onPick={onPick} variant="mobile" kinds={kinds} />
      </div>

      <div className="nr-m-foot">
        <button type="button" className="nr-m-btn-primary" disabled>
          {submitting ? "Opening the editor…" : "Tap a type above to continue"}
          <ArrowRight size={14} strokeWidth={2.5} />
        </button>
      </div>
    </>
  );
}

function MobileChildRow({
  child,
  selected,
  onPick,
  badge,
}: {
  child: PickerChild;
  selected: boolean;
  onPick: () => void;
  badge?: { voice: number; photos: number };
}) {
  return (
    <button type="button" className={`nr-m-row${selected ? " nr-selected" : ""}`} onClick={onPick}>
      <span className={`nr-av nr-${child.tone}`} style={{ width: 40, height: 40, fontSize: 14 }}>
        {initialsFor(child.name)}
      </span>
      <span style={{ minWidth: 0 }}>
        <span className="nr-name" style={{ display: "block" }}>
          {child.name}
        </span>
        <span className="nr-sub" style={{ display: "block" }}>
          {child.age ?? ""}
        </span>
      </span>
      {badge ? (
        <span className="nr-today-badge">
          📷 {badge.voice}·{badge.photos}
        </span>
      ) : (
        <span />
      )}
    </button>
  );
}

function DotRail({ step, total }: { step: number; total: number }) {
  return (
    <div className="nr-dot-rail" aria-label={`Step ${step} of ${total}`}>
      {Array.from({ length: total }, (_, i) => i + 1).map((s) => (
        <span
          key={s}
          className={`nr-dot${s < step ? " nr-done" : ""}${s === step ? " nr-active" : ""}`}
        />
      ))}
    </div>
  );
}
