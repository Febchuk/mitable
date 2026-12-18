# Working learnings

## Collaboration and product ownership — 19 November 2026

- **Explicit preference (Mikun, this chat):** Treat negative feedback as a user journey to reproduce and verify. Explain the implementation, reasoning, test actions, actual results, and remaining uncertainty so Mikun can assess the result and add his own taste. Follow [feedback-resolution](../skills/feedback-resolution/SKILL.md).
- **Explicit product decision (Mikun, 18 November 2026; TLP Reports Feedback call, 11 November):** The school should control grading ranges and report fields, order, and logos in the app. Build appropriate admin configuration instead of repeatedly changing code for school-owned choices. Granola source: https://notes.granola.ai/d/bc85acaa-0c7a-4fcb-b2df-0000eca4c6d9.
- **Explicit product rule (Mikun, 19 November 2026):** Parent report emails should require an explicit teacher send of a new report or a material update. Routine saves, opening reports, and retries must not create additional notifications. Mikun explicitly confirmed that separate attendance emails should be disabled; account invitations and password recovery remain available. Verify the signed-out mobile link journey and TLP branding.
- **Observed failure (18 November investigation):** Curriculum removal controls previously changed browser state without persisting the removal. A visual disappearance is insufficient: verify a fresh read and retention of recorded history. Deployment status must be established separately from local correctness.

- **Observed failure (19 November browser verification):** A middleware file beside the repository root was ignored while the app lived under `src/app`. Unit tests of the function passed without proving Next.js actually ran it. Check the compiled middleware manifest and the signed-out browser journey after routing changes.

Use [conversation-learnings](../skills/conversation-learnings/SKILL.md) to maintain these entries. Keep unverified explanations out of this file.

## TLP end-of-term reports — 8 December 2026

- **Observed (TLP feedback, 8 December):** TLP expected the admin "Templates" editor to control the whole report. It only controls body sections; header, attendance, review/publish and downloads were hard-coded. When TLP asks for a "template" change, check whether it sits outside template sections before saying it's configurable.
- **Explicit product decision (TLP feedback relayed by Mikun, 8 December):** The head of learning publishes end-of-term reports a class at a time; publishing from the review desk is her approval, so drafts need no separate one-by-one approval. Present + absent days must add up to the term's school days.

- **Explicit product decision (16 December):** The end-of-term review overview shows only four counts: students, need review, published and no report. Keep the titles and attendance refresh available as a secondary action, not as setup guidance in the overview. See [review desk verification](quality/tlp-end-of-term-review-redesign-2026-12-16.md).
- **Explicit product decision (16 December):** Keep class, term, and Search together on the actual end-of-term review page before and after results appear. A preview that opens straight into results does not verify the search journey or its loading state.

## TLP whole-class report writing — 18 December 2026

- **Explicit product decision (Mikun, 18 December):** Teachers write reports for the whole class at once. "New report" starts with the report type; Daily and End-of-term open the editor, and a child dropdown there switches between children. A child with nothing written opens a fresh report prefilled from progress; edits autosave under that child. Incident, SEN and Project letters still pick one child. See [whole-class writing evidence](quality/tlp-whole-class-report-writing-2026-12-18.md).
