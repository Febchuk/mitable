"use client";

import * as React from "react";
import { Loader2, Users } from "lucide-react";

export type StartClass = {
  id: string;
  name: string;
  children: Array<{ id: string; fullName: string }>;
};

/** Pick which class to write reports for (teachers with more than one class). */
export function ClassPicker({
  classes,
  onPick,
  disabled,
}: {
  classes: StartClass[];
  onPick: (classroomId: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="nr-type-list" role="radiogroup" aria-label="Class">
      {classes.map((room) => (
        <button
          key={room.id}
          type="button"
          role="radio"
          aria-checked={false}
          className="nr-type-card nr-type-daily"
          disabled={disabled || room.children.length === 0}
          onClick={() => onPick(room.id)}
        >
          <span className="nr-type-ico">
            <Users size={16} strokeWidth={2} aria-hidden />
          </span>
          <span style={{ minWidth: 0 }}>
            <span className="nr-type-name">{room.name}</span>
            <span className="nr-type-sub">
              {room.children.length === 0
                ? "No children enrolled"
                : `${room.children.length} ${room.children.length === 1 ? "child" : "children"}`}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** Shown while the first report is created: pulling progress can take a while. */
export function StartingNotice({ message }: { message: string }) {
  return (
    <div className="nr-starting" role="status" aria-live="polite">
      <Loader2 size={20} strokeWidth={2} className="nr-starting-spin" aria-hidden />
      <div>
        <p className="nr-starting-title">{message}</p>
        <p className="nr-starting-sub">
          This can take up to a minute while we pull in progress from the class. Please keep this
          window open.
        </p>
      </div>
    </div>
  );
}
