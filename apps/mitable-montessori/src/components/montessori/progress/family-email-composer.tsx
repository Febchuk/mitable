"use client";

import * as React from "react";
import { Check, ChevronDown, Send } from "lucide-react";
import {
  FAMILY_EMAIL_MAX_BODY,
  FAMILY_EMAIL_MAX_RECIPIENTS,
  FAMILY_EMAIL_MAX_SUBJECT,
  FAMILY_EMAIL_PATH,
  type FamilyEmailClassroom,
  type FamilyEmailSelection,
} from "@/lib/email/family-email";
import styles from "./daily-reports-panel.module.css";

export type FamilyEmailTeam = { name: string; studentIds: string[] };
type Draft = {
  requestId: string;
  selection: FamilyEmailSelection[];
  subject: string;
  text: string;
};
type Review = {
  draft: Draft;
  recipientCount: number;
  reviewToken: string;
  reviewExpiresAt: number;
};
type Receipt = { recipientCount: number; simulated: boolean };

export function FamilyEmailComposer({
  active,
  classroomId,
  team,
  onSendingChange,
}: {
  active: boolean;
  classroomId?: string | null;
  team?: FamilyEmailTeam;
  onSendingChange: (sending: boolean) => void;
}) {
  const [classrooms, setClassrooms] = React.useState<FamilyEmailClassroom[] | null>(null);
  const [loadAttempt, setLoadAttempt] = React.useState(0);
  const [openRooms, setOpenRooms] = React.useState(new Set<string>());
  const [teamOnly, setTeamOnly] = React.useState(Boolean(team));
  const [selected, setSelected] = React.useState(new Map<string, FamilyEmailSelection>());
  const [subject, setSubject] = React.useState("");
  const [text, setText] = React.useState("");
  const [review, setReview] = React.useState<Review | null>(null);
  const [receipt, setReceipt] = React.useState<Receipt | null>(null);
  const [pending, setPending] = React.useState(false);
  const pendingRef = React.useRef(false);
  const [uncertain, setUncertain] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const stepHeading = React.useRef<HTMLHeadingElement>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    fetch(FAMILY_EMAIL_PATH, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const payload = (await response.json()) as { classrooms: FamilyEmailClassroom[] };
        if (controller.signal.aborted) return;
        setClassrooms(payload.classrooms);
        const first =
          payload.classrooms.find((room) => room.id === classroomId) ?? payload.classrooms[0];
        setOpenRooms(new Set(first ? [first.id] : []));
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Couldn't load family contacts.");
      });
    return () => controller.abort();
  }, [classroomId, loadAttempt]);

  React.useEffect(() => {
    if (active && (review || receipt)) stepHeading.current?.focus();
  }, [active, review, receipt]);

  const selectedClassrooms =
    classrooms?.flatMap((room) => {
      const count = [...selected.values()].filter((item) => item.classroomId === room.id).length;
      return count ? [`${room.name} (${count})`] : [];
    }) ?? [];
  const selectionScope = selectedClassrooms.join(" · ");

  const updateSelection = (
    room: FamilyEmailClassroom,
    children: FamilyEmailClassroom["children"]
  ) => {
    const eligible = children.filter((child) => child.canEmail);
    setSelected((current) => {
      const remove = eligible.every(({ id }) => current.get(id)?.classroomId === room.id);
      const next = new Map(current);
      for (const { id } of eligible) {
        if (remove) next.delete(id);
        else next.set(id, { classroomId: room.id, studentId: id });
      }
      return next;
    });
  };

  const submit = async () => {
    if (pendingRef.current || receipt) return;
    pendingRef.current = true;
    setPending(true);
    onSendingChange(true);
    setError(null);
    try {
      const draft = review?.draft ?? {
        requestId: crypto.randomUUID(),
        selection: [...selected.values()],
        subject,
        text,
      };
      const response = await fetch(FAMILY_EMAIL_PATH, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          review
            ? { ...draft, reviewToken: review.reviewToken, reviewExpiresAt: review.reviewExpiresAt }
            : draft
        ),
      });
      const payload = await response.json();
      if (!response.ok) {
        if (review && response.status >= 500 && response.status !== 503) setUncertain(true);
        setError(payload.error || "Couldn't process this email.");
      } else if (review) {
        setReceipt(payload as Receipt);
        setReview(null);
        setUncertain(false);
      } else {
        setReview({ ...payload, draft });
      }
    } catch {
      if (review) {
        setUncertain(true);
        setError("We couldn't confirm the send. Retry this same send; don't start a new email.");
      } else {
        setError("Couldn't review recipients. Try again.");
      }
    } finally {
      pendingRef.current = false;
      setPending(false);
      onSendingChange(false);
    }
  };

  return (
    <div className={active ? styles.emailPane : undefined} hidden={!active}>
      <div className={`${styles.list} ${styles.emailBody} scroll-quiet`}>
        {error && (
          <p className={styles.emailError} role="alert">
            {error}
          </p>
        )}
        {receipt ? (
          <section className={styles.emailReview} role="status">
            <h3 ref={stepHeading} tabIndex={-1}>
              {receipt.simulated ? "Test send complete" : "Email submitted"}
            </h3>
            <p>
              {receipt.simulated
                ? `Would send to ${receipt.recipientCount} unique email ${receipt.recipientCount === 1 ? "address" : "addresses"}. No email was sent.`
                : `The email service accepted ${receipt.recipientCount} private ${receipt.recipientCount === 1 ? "email" : "emails"}.`}
            </p>
          </section>
        ) : review ? (
          <section className={styles.emailReview}>
            <h3 ref={stepHeading} tabIndex={-1}>
              Review email
            </h3>
            <p>
              {selected.size} {selected.size === 1 ? "child" : "children"} selected ·{" "}
              {selectionScope}
            </p>
            <p>
              <strong>
                {review.recipientCount} unique email{" "}
                {review.recipientCount === 1 ? "address" : "addresses"}
              </strong>
              . Each address gets a private copy.
            </p>
            <p>
              <strong>Subject:</strong> {review.draft.subject}
            </p>
            <p className={styles.emailPreview}>{review.draft.text}</p>
          </section>
        ) : !classrooms ? (
          error ? (
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => {
                setError(null);
                setLoadAttempt((current) => current + 1);
              }}
            >
              Try again
            </button>
          ) : (
            <p role="status">Loading family contacts…</p>
          )
        ) : (
          <fieldset className={styles.emailFields} disabled={pending}>
            <legend>Recipients</legend>
            {error && (
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => {
                  setClassrooms(null);
                  setSelected(new Map());
                  setError(null);
                  setLoadAttempt((current) => current + 1);
                }}
              >
                Refresh recipients
              </button>
            )}
            {classrooms.length === 0 && <p>No assigned classes.</p>}
            {[...classrooms]
              .sort((a, b) => Number(b.id === classroomId) - Number(a.id === classroomId))
              .map((room) => {
                const scoped = Boolean(team && room.id === classroomId && teamOnly);
                const children = scoped
                  ? room.children.filter(({ id }) => team?.studentIds.includes(id))
                  : room.children;
                const expanded = openRooms.has(room.id);
                const eligible = children.filter(({ canEmail }) => canEmail);
                const wholeSelection =
                  eligible.length > 0 &&
                  eligible.every(({ id }) => selected.get(id)?.classroomId === room.id);
                return (
                  <section className={styles.classroom} key={room.id}>
                    <button
                      type="button"
                      className={styles.classroomHeader}
                      aria-expanded={expanded}
                      onClick={() => {
                        setOpenRooms((current) => {
                          const next = new Set(current);
                          if (next.has(room.id)) next.delete(room.id);
                          else next.add(room.id);
                          return next;
                        });
                      }}
                    >
                      <span>
                        <strong>{room.name}</strong>
                        <small>
                          {scoped ? team?.name : "Whole class"} · {eligible.length} with family
                          email
                        </small>
                      </span>
                      <ChevronDown
                        size={17}
                        aria-hidden
                        style={{ transform: expanded ? "rotate(180deg)" : undefined }}
                      />
                    </button>
                    {expanded && (
                      <div className={styles.children}>
                        <div className={styles.emailClassActions}>
                          {team && room.id === classroomId && (
                            <button
                              type="button"
                              className={styles.secondaryButton}
                              onClick={() => setTeamOnly(!teamOnly)}
                            >
                              {scoped ? "Show whole class" : "Show current team"}
                            </button>
                          )}
                          {eligible.length > 0 && (
                            <button
                              type="button"
                              className={styles.secondaryButton}
                              onClick={() => updateSelection(room, children)}
                            >
                              {wholeSelection ? "Clear" : "Select"}{" "}
                              {scoped ? "current team" : "whole class"}
                            </button>
                          )}
                          {!children.length && <p>No children in this view.</p>}
                        </div>
                        {children.map((child) => {
                          const checked = selected.get(child.id)?.classroomId === room.id;
                          return (
                            <label
                              key={child.id}
                              className={`${styles.childRow} ${child.canEmail ? "" : styles.childRowDisabled}`}
                            >
                              <input
                                type="checkbox"
                                className={styles.nativeCheckbox}
                                checked={checked}
                                disabled={!child.canEmail}
                                onChange={() => updateSelection(room, [child])}
                              />
                              <span
                                className={`${styles.checkbox} ${checked ? styles.checkboxChecked : ""}`}
                                aria-hidden
                              >
                                {checked && <Check size={13} />}
                              </span>
                              <span className={styles.childCopy}>
                                <strong>{child.name}</strong>
                                {!child.canEmail && <small>No eligible family email</small>}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            <label className={styles.emailField}>
              Subject
              <input
                value={subject}
                maxLength={FAMILY_EMAIL_MAX_SUBJECT}
                onChange={(event) => setSubject(event.target.value)}
              />
            </label>
            <label className={styles.emailField}>
              Message
              <textarea
                value={text}
                maxLength={FAMILY_EMAIL_MAX_BODY}
                rows={5}
                onChange={(event) => setText(event.target.value)}
              />
            </label>
            <p>
              Keep the message suitable for every selected family. Don&apos;t include details about
              other children.
            </p>
          </fieldset>
        )}
      </div>
      {classrooms && (
        <footer className={`${styles.footer} ${styles.emailFooter}`}>
          <div className={styles.emailScope} aria-live="polite">
            <strong>
              {selected.size
                ? `${selected.size} ${selected.size === 1 ? "child" : "children"} selected`
                : "No recipients selected"}
            </strong>
            {!review && !receipt && selectionScope && <span>{selectionScope}</span>}
            {selected.size > FAMILY_EMAIL_MAX_RECIPIENTS && (
              <span>Select at most {FAMILY_EMAIL_MAX_RECIPIENTS} children.</span>
            )}
          </div>
          {receipt ? (
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => {
                setSelected(new Map());
                setSubject("");
                setText("");
                setReceipt(null);
              }}
            >
              Write another email
            </button>
          ) : (
            <div className={styles.emailButtons}>
              {review && !uncertain && (
                <button
                  type="button"
                  className={styles.secondaryButton}
                  disabled={pending}
                  onClick={() => {
                    setReview(null);
                    setError(null);
                  }}
                >
                  Edit
                </button>
              )}
              <button
                type="button"
                className={styles.sendButton}
                disabled={
                  pending ||
                  selected.size === 0 ||
                  selected.size > FAMILY_EMAIL_MAX_RECIPIENTS ||
                  !subject.trim() ||
                  !text.trim()
                }
                onClick={() => void submit()}
              >
                {review && <Send size={15} aria-hidden />}
                {review
                  ? pending
                    ? "Sending…"
                    : uncertain
                      ? "Retry same send"
                      : "Send email"
                  : pending
                    ? "Checking…"
                    : "Review email"}
              </button>
            </div>
          )}
        </footer>
      )}
    </div>
  );
}
