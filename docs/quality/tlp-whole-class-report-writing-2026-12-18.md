# TLP: write reports for a whole class (18 December 2026)

## Request

Teachers write reports for every child in a class in one sitting. Today they go back to the
reports list, click New report and pick a child from a modal for each child. Wanted: pick a
report type, then switch children from a dropdown in the editor. A child already written for
opens their saved report; a child with nothing yet opens a blank report prefilled from what was
marked on the progress screen.

## What changed

- **New report** now starts with the report type.
  - Daily: opens the editor straight away on the first child (alphabetical) of the active class.
  - End-of-term: pick the term, then the editor opens on the first child.
  - Incident, SEN and Project letter: still pick one child, since each is about one child.
- **Editor child dropdown** (Daily and End-of-term, full-page editor, teacher and admin routes).
  It lists every child actively enrolled in the report's class with where their report stands:
  Draft, In review, Approved, Sent, Not started, or Another teacher's report (disabled: teachers
  can only open reports they wrote or review). Picking a child flushes autosave first; if the
  save fails it stays put. A child with a report in the same class and day (Daily) or term
  (End-of-term) opens it; otherwise a new report is created through the existing create route,
  so it is prefilled from progress exactly like before.
- Admins (reviewers) see the dropdown too but only open reports that have entered review; they
  cannot start reports.
- A second end-of-term start for the same child, class and term by the same teacher reopens their
  draft instead of creating a duplicate (Daily already did this for the same day).
- The editor remounts per report, so one child's local state never carries into the next.

No database changes.

## Tests

- `pnpm vitest run`: 593 of 594 pass. The one failure, `term-review-desk-ui.test.tsx` (zip download
  link), fails the same way on the untouched base commit.
- New `src/__tests__/class-report-writing.test.tsx` (10 tests): batch matching by day/term, one
  report per child, desktop and mobile type-first flows, dropdown labels and disabled states,
  opening an existing report, creating a missing one with the same term, and staying put when
  the save fails.
- `tsc --noEmit` clean; `next build` succeeds.

## Not yet verified

- No signed-in browser run against the TLP database. Next step after deploy: as a teacher, New
  report → End-of-term → term → editor; type in child 1, switch to child 2 (new report appears
  prefilled), switch back and confirm child 1's text is saved; repeat on a phone-width browser.

## Round 2 — Mikun's local test (18 December, afternoon)

**What Mikun saw:** a long wait, then one child's report with no dropdown, no class choice, and no
folder layout.

**Cause (checked in the database):** the test teacher account has three active classes. The
first version always used the most recent one ("test elementary classroom"), which has a single
child. The dropdown hid itself when there was nobody to switch to, and it also hid silently if the
class list failed to load.

**Changes**

- New report: after the type (and term), teachers with more than one class pick the class. Each
  class shows its child count; empty classes can't be picked. The first report is created in that
  class (the class is pinned through the template id).
- While the first report is created, the dialog says "Setting up Ada's report in Asia (Blue
  Team)…" and that it can take up to a minute.
- The editor's class bar is always shown for Daily and End-of-term: class name, report type,
  Previous / Next, the child dropdown and "Child 3 of 12". It shows a loading line, a visible
  error with Try again if the class list fails, a note for one-child classes, and "Starting Bea's
  report… this can take up to a minute" while a new report is created.
- Reports page (teacher list view): a Folders view, now the default for teachers. All reports →
  Daily → day → class, End-of-term → term → class, and Other (incident, SEN, project letters).
  A class folder lists each child's report. List stays one click away; admins default to List.

**Tests:** 18 tests in `class-report-writing.test.tsx` (class step, loading notice, Next, error
state, one-child note, folder grouping). Full suite: 601 of 602 pass; the remaining failure is
the pre-existing `term-review-desk-ui` zip-link test. `tsc` clean, `next build` passes.

**Not verified:** no signed-in browser run from this environment; Mikun is checking on localhost.

**Follow-up (Mikun):** Previous / Next removed from the class bar. The dropdown already shows every
child and their status, so the extra buttons were redundant.
