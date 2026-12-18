"use client";

import * as React from "react";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ChildPicker, type PickerChild } from "./child-picker";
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

type CapturedToday = Record<string, { voice: number; photos: number }>;
type Step = 1 | 2 | 3 | 4 | 5;

export function NewReportModal({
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
  /** The teacher's classes; more than one adds a class step for Daily / End-of-term. */
  classes?: StartClass[];
  /** While the first report of a whole-class start is being created. */
  startingMessage?: string | null;
}) {
  const [step, setStep] = React.useState<Step>(1);
  const [pendingTermId, setPendingTermId] = React.useState<string | undefined>(undefined);
  const [child, setChild] = React.useState<PickerChild | null>(null);
  const [reportKind, setReportKind] = React.useState<ReportKind | null>(null);

  React.useEffect(() => {
    if (open) {
      setStep(1);
      setChild(null);
      setReportKind(null);
      setPendingTermId(undefined);
    }
  }, [open]);

  // Daily and end-of-term reports are written for the whole class: the
  // teacher picks the type (and term), lands in the editor on the first
  // child, and switches children from the editor's dropdown.
  const startClassReport = (kind: "Daily" | "Major", termId?: string, classroomId?: string) => {
    onSubmit({
      childId: null,
      classroomId,
      kind,
      termId,
      templateId: buildBuiltinReportTemplateId(kind),
    });
  };
  /** Teachers with several classes choose one before the editor opens. */
  const continueToClass = (kind: "Daily" | "Major", termId?: string) => {
    if (classes.length > 1) {
      setPendingTermId(termId);
      setStep(5);
      return;
    }
    startClassReport(kind, termId, classes[0]?.id);
  };

  const submitForChild = (picked: PickerChild) => {
    if (!reportKind || reportKind === "Incident") return;
    if (isClassReportKind(reportKind)) return;
    onSubmit({
      childId: picked.id,
      kind: reportKind,
      templateId: reportKind === "SEN" ? "__sen__" : "__project__",
    });
  };

  const submitIncident = (transcript: string) => {
    if (!child) return;
    onSubmit({
      childId: child.id,
      kind: "Incident",
      templateId: buildBuiltinReportTemplateId("Incident"),
      incidentTranscript: transcript,
    });
  };

  const onTypePicked = (kind: ReportKind) => {
    setReportKind(kind);
    if (kind === "Major") {
      setStep(4);
      return;
    }
    if (kind === "Daily") {
      continueToClass("Daily");
      return;
    }
    setChild(null);
    setStep(2);
  };

  // A page that offers one report type (Project letters) skips the type step.
  const onlyKind = kinds?.length === 1 ? kinds[0] : null;
  React.useEffect(() => {
    if (open && onlyKind && !isClassReportKind(onlyKind)) {
      setReportKind(onlyKind);
      setStep(2);
    }
  }, [open, onlyKind]);

  const onChildContinue = () => {
    if (!child) return;
    if (reportKind === "Incident") setStep(3);
    else submitForChild(child);
  };

  const firstName = child?.name.split(" ")[0] ?? "this child";
  const childStepTitle =
    reportKind === "Incident"
      ? "Incident report"
      : reportKind === "SEN"
        ? "SEN report"
        : "Project letter";

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="nr-modal-dialog flex h-[min(90vh,840px)] max-h-[90vh] w-[min(94vw,640px)] max-w-[94vw] flex-col gap-0 overflow-hidden rounded-2xl border-ink/10 bg-canvas p-0 shadow-[0_24px_64px_rgba(31,28,24,0.14)]"
        onPointerDownOutside={(e) => e.preventDefault()}
      >
        <div className="nr-modal-inner flex min-h-0 flex-1 flex-col">
          {step === 1 ? (
            <>
              <header className="nr-modal-head">
                <div className="nr-modal-head-text">
                  <DialogTitle className="font-display text-[1.35rem] font-medium leading-snug text-ink">
                    Start reports
                  </DialogTitle>
                  <DialogDescription className="text-sm leading-relaxed text-ink-secondary">
                    Pick a report type. Daily and end-of-term reports open for your whole class, and
                    you switch children from the editor.
                  </DialogDescription>
                </div>
                <button type="button" className="nr-close tap" onClick={onClose} aria-label="Close">
                  <X size={18} strokeWidth={2} />
                </button>
              </header>
              <div className="nr-modal-body nr-modal-body--template scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto">
                {startingMessage ? <StartingNotice message={startingMessage} /> : null}
                <ReportTypePicker selected={reportKind} onPick={onTypePicked} kinds={kinds} />
              </div>
              <footer className="nr-modal-foot">
                <button type="button" className="nr-btn nr-btn-ghost" onClick={onClose}>
                  Cancel
                </button>
              </footer>
            </>
          ) : step === 2 ? (
            <>
              <header className="nr-modal-head nr-modal-head--back">
                {onlyKind ? null : (
                  <button
                    type="button"
                    className="nr-modal-back tap"
                    onClick={() => setStep(1)}
                    aria-label="Back to report type"
                  >
                    <ArrowLeft size={16} strokeWidth={2} />
                    <span>Back</span>
                  </button>
                )}
                <div className="nr-modal-head-text">
                  <DialogTitle className="font-display text-[1.35rem] font-medium leading-snug text-ink">
                    {childStepTitle}
                  </DialogTitle>
                  <DialogDescription className="text-sm leading-relaxed text-ink-secondary">
                    Pick a child.
                  </DialogDescription>
                </div>
                <button type="button" className="nr-close tap" onClick={onClose} aria-label="Close">
                  <X size={18} strokeWidth={2} />
                </button>
              </header>
              <div className="nr-modal-body nr-modal-body--child scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto">
                <ChildPicker
                  layout="list"
                  value={child}
                  onChange={setChild}
                  roster={roster}
                  capturedToday={capturedToday}
                />
              </div>
              <footer className="nr-modal-foot">
                <button type="button" className="nr-btn nr-btn-ghost" onClick={onClose}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="nr-btn nr-btn-primary"
                  disabled={!child || submitting}
                  onClick={onChildContinue}
                >
                  {submitting ? "Starting…" : "Continue"}
                  <ArrowRight size={14} strokeWidth={2.5} />
                </button>
              </footer>
            </>
          ) : step === 4 ? (
            <>
              <header className="nr-modal-head nr-modal-head--back">
                <button
                  type="button"
                  className="nr-modal-back tap"
                  onClick={() => setStep(1)}
                  aria-label="Back to report type"
                >
                  <ArrowLeft size={16} strokeWidth={2} />
                  <span>Back</span>
                </button>
                <div className="nr-modal-head-text">
                  <DialogTitle className="font-display text-[1.35rem] font-medium leading-snug text-ink">
                    End-of-term reports
                  </DialogTitle>
                  <DialogDescription>
                    Choose the term. You&rsquo;ll write each child&rsquo;s report from one editor.
                  </DialogDescription>
                </div>
                <button type="button" className="nr-close tap" onClick={onClose} aria-label="Close">
                  <X size={18} />
                </button>
              </header>
              <div className="nr-modal-body scroll-quiet overflow-y-auto">
                {startingMessage ? <StartingNotice message={startingMessage} /> : null}
                <ReportTermPicker
                  onContinue={(termId) => continueToClass("Major", termId)}
                  submitting={submitting}
                />
              </div>
            </>
          ) : step === 5 ? (
            <>
              <header className="nr-modal-head nr-modal-head--back">
                <button
                  type="button"
                  className="nr-modal-back tap"
                  onClick={() => setStep(reportKind === "Major" ? 4 : 1)}
                  aria-label="Back"
                >
                  <ArrowLeft size={16} strokeWidth={2} />
                  <span>Back</span>
                </button>
                <div className="nr-modal-head-text">
                  <DialogTitle className="font-display text-[1.35rem] font-medium leading-snug text-ink">
                    Which class?
                  </DialogTitle>
                  <DialogDescription className="text-sm leading-relaxed text-ink-secondary">
                    You&rsquo;ll write every child&rsquo;s report in this class from one editor.
                  </DialogDescription>
                </div>
                <button type="button" className="nr-close tap" onClick={onClose} aria-label="Close">
                  <X size={18} />
                </button>
              </header>
              <div className="nr-modal-body nr-modal-body--template scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto">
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
          ) : (
            <IncidentCaptureStep
              childFirstName={firstName}
              onBack={() => setStep(2)}
              onContinue={submitIncident}
              submitting={submitting}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
