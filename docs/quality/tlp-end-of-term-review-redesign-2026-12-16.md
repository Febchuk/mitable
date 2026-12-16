# End-of-term review desk redesign (2026-12-16)

Admins now edit each child's report directly on the review page, see four counts, download one zip, and publish through a confirmation dialog. All evidence below uses a synthetic class; no real child data.

## What changed

- **Counts only.** Students, need review, published, no report. The duplicate report title and helper prose are gone. "Refresh titles and attendance" stays as a small link. No school-days or session warning is shown here; those stay under Terms.
- **Edit in place.** The report itself is the editor (same component teachers use). Grades and the overall comment are edited inside the report's results section, with the average and days attended under them. Published reports are shown read-only.
- **Save feedback.** Each child's strip shows Saved, Unsaved changes, Saving…, Not saved (with Try again) or Changed elsewhere (with Reload). Saves run one at a time and carry the last saved revision, matching mitable#420.
- **Download reports.** One button: the latest saved copy of each unsent report plus published reports as sent (existing class zip). Pending edits are saved first; if any cannot be saved, nothing downloads. Published-only download is removed from the page.
- **Publish.** The sticky panel is gone. The orange Publish button saves pending edits, then opens a dialog that says parents receive emails and has Publish N reports and Cancel. Escape and clicking outside cancel. Confirmation is only available when the publish preview matches the drafts on the desk. The server no longer offers an older draft when the current copy for a child is published. Admin, team, term, revision, and email delivery guards remain in place.
- **Children.** Bold name on a darker band above each white report, with one status badge, save state, PDF and Changelog.
- **Section rail.** On wide screens (1360px and up) a tick per child sits on the right; names appear on hover or keyboard focus, the current child follows scroll, a pin keeps names open. Narrower screens and touch get a "Jump to" menu instead.
- **Search.** The entrance is still Admin → Reports → End-of-term review. Select a class and term, then click Search. "Loading class reports. This can take up to a minute." remains visible while reports load. The selectors and Search stay above the results for another search.
- **Changelog.** Read from the existing audit log; no new table. Report saves, title and attendance refreshes, grade and overall-comment corrections, and publication appear in the log without copying report text into the audit record. An open changelog reloads when a save completes. Older report saves show as "Saved edits"; older grade corrections cannot be attributed to a child and do not appear. Back-to-back autosaves by the same person collapse into one line.

## Verified

- Typecheck clean. Vitest: 81 tests passed across the initial eight suites, including MIT-57 autosave and PDF parity. After the counts-only correction, both desk suites passed all 18 tests, including a new case for a term without session or school days.
- Earlier browser checks used synthetic data and covered inline saves, grades, child navigation, published read-only reports, download, and publish cancel and confirm at 1440, 1280 and 390 px. The separate synthetic preview page was removed after those checks.
- For local review, open `/admin/reports/term-review` on the running dev app, then sign in as an administrator. The actual route uses the existing development database; use a draft you are allowed to edit. Team publication remains disabled locally. The route tests verify the normal publish flow reaches the email worker with email mocked.

## Not verified

- Real class data, real PDF zip contents and live email sends (not run).
- Changelog query against the shared database (`audit_log` metadata containment) was not run live.

## Screenshots

![Desktop](screenshots/eot-review-02-desktop-top.png)
![Editing](screenshots/eot-review-03-editing-unsaved.png)
![Rail](screenshots/eot-review-06-rail-hover.png)
![Publish](screenshots/eot-review-10-publish-confirm.png)
![Mobile](screenshots/eot-review-13-mobile.png)
