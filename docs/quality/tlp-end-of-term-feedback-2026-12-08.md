# TLP end-of-term feedback, 8 December 2026

Six items from TLP's feedback on end-of-term reports and the Toddler's House daily report.

## What changed, item by item

| #   | TLP said                                                             | Cause                                                                                       | Change                                                                                                                                                                                                                                                                                                    |
| --- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Report doesn't show session and term                                 | The app had no "session"; new reports were titled "Child — date"                            | Terms now have a **Session** (e.g. 2026/2027). New end-of-term reports are titled "End of Term Report · Session 2026/2027 · Term I".                                                                                                                                                                      |
| 2   | Attendance: present + absent should add up to the term's school days | Only Elementary reports showed attendance, counting days marked                             | Terms now have **School days**. Every new end-of-term report starts with an editable **Attendance** section: Present = days marked present; Absent = school days − present. Elementary "Days attended" uses the same numbers. Without school days set, both come from marks.                              |
| 3   | Bulk download per team/class                                         | Not built                                                                                   | Review desk: "Download all reports (zip of PDFs)" and "Download published only", one PDF per child.                                                                                                                                                                                                       |
| 4   | HOL edits a whole class of drafts, then publishes                    | Only one-at-a-time editing; grades read-only for admins; publish needed one-by-one approval | **Admin → End-of-term review** (also linked from Reports): pick class + term, every child's report stacked, all editable (title, comments, specials, director's comment), grade table editable (CA/AFL/class participation/teacher comment + overall comment), autosave, **Publish class** at the bottom. |
| 5   | "Review publication" unclear                                         | Box counted only reports already approved one by one                                        | Box removed. Publishing from the desk lists each child and stage and approves drafts as it publishes.                                                                                                                                                                                                     |
| 6   | Remove Toddler's House daily summary                                 | "Daily overview" section was generated                                                      | No longer generated. Reports already sent keep what parents received.                                                                                                                                                                                                                                     |

Existing drafts made before this change keep their old title and have no Attendance section until an admin clicks **Update titles and attendance** on the desk (unpublished reports only).

## Database

Migration `supabase/migrations/20261208172704_school_term_session_and_school_days.sql` adds two nullable columns to `school_terms`. Applied on 8 December 2026 at 17:27 UTC to the `mitable-montessori-dev` Supabase project (the database TLP uses), together with PR 417's `20261208172655_end_of_term_publication_authorization.sql`. Both files were renamed to the versions Supabase recorded so `supabase db push` treats them as applied. Verified afterwards: the new columns exist, the guard functions and triggers exist, `publish_report` is executable by the service role only, and existing terms still read.

## Evidence (local only)

- `pnpm vitest run`: all files pass, including new `term-review-desk.test.ts` (preview includes drafts; publish approves then sends; stale edit blocks publish; refresh updates unpublished only; admin-only grade edit with recomputed total and stale check; term comment save/clear), `term-review-desk-ui.test.tsx` (load class, autosave title, save grade, publish confirm), `store-zip.test.ts`, and new header/attendance cases in `elementary-report-term-flow.test.ts`.
- The zip output was also opened with Python's `zipfile` (`testzip()` clean, names and sizes correct).
- `tsc --noEmit` clean. `next build` succeeds (ESLint step reports the pre-existing missing `prettier` config).

## Not verified

- No browser run against a real database, no mobile check, not deployed.
- PDF rendering for the zip uses the same code as the single-report PDF route, but a full class zip has not been timed on the server (route allows 300 s, 120 reports).
- Attendance assumes teachers mark attendance on days the child attended; unmarked days count as absent once school days are set. HOL can correct the text before publishing.
