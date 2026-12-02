"use client";

import * as React from "react";
import { Search, X } from "lucide-react";
import styles from "./progress.module.css";

type ProgressSearchInputProps = {
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
  placeholder?: string;
  statusText?: string | null;
  secondaryAction?: {
    label: string;
    onClick: () => void;
  } | null;
  variant?: "rail" | "mobile";
  inputTestId?: string;
  clearTestId?: string;
};

export function ProgressSearchInput({
  value,
  onChange,
  onClear,
  placeholder = "Search topics, materials…",
  statusText,
  secondaryAction,
  variant = "rail",
  inputTestId,
  clearTestId,
}: ProgressSearchInputProps) {
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const hasValue = value.length > 0;

  return (
    <div data-search-variant={variant}>
      <div className={styles.searchFieldWrap} data-active={hasValue ? "true" : "false"}>
        <Search
          size={variant === "mobile" ? 16 : 14}
          aria-hidden="true"
          className={styles.searchIcon}
        />
        <input
          ref={inputRef}
          type="search"
          value={value}
          data-testid={inputTestId}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && value.length > 0) {
              e.preventDefault();
              e.stopPropagation();
              onClear();
            }
          }}
          placeholder={placeholder}
          aria-label="Search curriculum topics and subtopics"
          autoComplete="off"
          spellCheck={false}
          className={styles.searchInput}
        />
        {hasValue && (
          <button
            type="button"
            className={`tap ${styles.searchClearBtn}`}
            data-testid={clearTestId}
            aria-label="Clear search"
            onClick={() => {
              onClear();
              inputRef.current?.focus();
            }}
          >
            <X size={13} strokeWidth={2.2} aria-hidden="true" />
          </button>
        )}
      </div>
      {statusText ? (
        <div className={styles.searchStatusRow} role="status" aria-live="polite">
          <span>{statusText}</span>
          {secondaryAction ? (
            <button
              type="button"
              className={`tap ${styles.searchSecondaryBtn}`}
              onClick={secondaryAction.onClick}
            >
              {secondaryAction.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
