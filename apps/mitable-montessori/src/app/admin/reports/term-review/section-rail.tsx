"use client";

import * as React from "react";
import { ChevronsLeft, ChevronsRight } from "lucide-react";

export type RailItem = { id: string; name: string };

/**
 * Notion-style section rail: one tick per child, names appear on hover or focus,
 * the current child is tracked as the page scrolls, and clicking a tick jumps to
 * that report. The pin toggle keeps names open, which is the alternative for
 * touch screens and anyone who cannot hover.
 */
export function SectionRail({
  items,
  activeId,
  onJump,
  pinned,
  onTogglePinned,
}: {
  items: RailItem[];
  activeId: string | null;
  onJump: (id: string) => void;
  pinned: boolean;
  onTogglePinned: () => void;
}) {
  if (items.length < 2) return null;
  return (
    <nav className="trs-rail" data-open={pinned ? "true" : undefined} aria-label="Jump to a report">
      <div className="trs-rail-inner">
        <button
          type="button"
          className="trs-rail-toggle"
          aria-pressed={pinned}
          aria-label={pinned ? "Hide child names" : "Keep child names visible"}
          title={pinned ? "Hide child names" : "Keep child names visible"}
          onClick={onTogglePinned}
        >
          {pinned ? <ChevronsRight size={13} /> : <ChevronsLeft size={13} />}
        </button>
        <ol className="trs-rail-list">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="trs-rail-item"
                aria-current={item.id === activeId ? "true" : undefined}
                onClick={() => onJump(item.id)}
                title={item.name}
              >
                <span className="trs-rail-label">{item.name}</span>
                <span className="trs-rail-tick" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ol>
      </div>
    </nav>
  );
}
