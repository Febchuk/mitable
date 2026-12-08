# Class grading and end-of-term publication — MIT-49

## Outcome and scope

Local implementation, not deployed. Based on `0e614cf4` (the existing end-of-term label fix), on `capy/tlp-class-grading`. The shared database and existing `.env.local` are unchanged.

- Teacher **Grades → Class scores → Classroom → Term → Subject** shows all enrolled students together, with CA /40, AFL /40 and Class participation /20. Existing assessment names are selectable, and current values load from the existing grade schema.
- Empty values remain empty, including legacy total-only grades; zero is a recorded zero. All three components must be complete before an edited row can save. Untouched students are not written. Successful rows clear independently; failed rows retain edits for retry. New rows use insert-only semantics, existing rows use an updated-at precondition, and existing assessment comments are preserved.
- Tab moves across columns; Enter / Shift+Enter and down / up move between students. Scope changes and link navigation warn about unsaved edits, page unload warns, and selection is locked during save. **Individual grades & comments** retains the existing per-child editor.
- Teachers can still write end-of-term scores, comments and drafts, but no longer have the send action for major reports. Individual send and the shared publication workflow require an active admin in both the student's and classroom's school. Other report kinds retain their existing permission rules.
- Read-only identity inspection found one matching designated-publisher profile, already an active admin, without classroom assignments. No identity, role or assignment was changed; no name/email/ID is hardcoded.
- Admin **Reports → Publish end-of-term results by team → Team / classroom → Term → Review publication** previews approved, unsent major reports. Confirmation states the team, term, count, parent visibility and notification consequence. Server preflight rejects foreign teams/terms, stale versions and duplicate IDs before publishing any selected report; each workflow invocation rechecks its expected scope/version. Per-report failures are reported separately.
- In `NODE_ENV=development`, end-of-term publication is blocked before writes or email delivery. The team confirmation remains visible but its final button is disabled. Local preview cannot accidentally publish results against the shared database.

## Pending database enforcement — do not call this deployed or authorization-complete

Migration: `apps/mitable-montessori/supabase/migrations/20261208060000_end_of_term_publication_authorization.sql`.

The Captain explicitly prohibited applying this migration to the shared database without approval. Application authorization is implemented locally; direct-database enforcement remains pending there.

The existing schema permits staff writes to `reports`, and its legacy sent-status trigger can capture a publication. Merely hiding Send or checking one HTTP handler would leave a bypass. The migration:

1. Renames the existing publication function to `publish_report_before_term_guard`, revokes access from public/anon/authenticated/service_role, and adds a service-role-only `publish_report` wrapper. Its fixed-search-path definer wrapper validates the active admin and both school boundaries for `major` reports, then invokes the unchanged previous workflow. It also checks retries, not just fresh publications.
2. Adds `guard_end_of_term_report_write` on report insert/update. Major reports can become sent only inside the explicit publication workflow. A teacher cannot downgrade a major report's kind to bypass the restriction.
3. Adds `guard_end_of_term_publication` on publication insert/update. New major snapshots require an active same-school admin and matching report/student/classroom/type.

No RLS policy is removed or widened. Existing guardian visibility still uses immutable addressed `report_publications`; rejected future publications create no parent-visible snapshot. Already-published history remains readable, including legacy reports. No student/result rows are backfilled, altered or deleted by this migration. Daily, incident, SEN and project publication logic remains delegated to the original function; generic daily staff writes are unaffected. Direct legacy updates of an already-sent major report will now be rejected: use the publication workflow rather than editing published history.

Deployment order after approval: apply and verify the migration in development, then deploy the app. Verify the actual authenticated teacher/admin/parent journey against approved disposable fixtures before declaring the feature complete.

### Rollback (only with explicit approval)

This restores the former, less restrictive publication authorization. It does not retract already-published snapshots or emails.

```sql
begin;
drop trigger guard_end_of_term_report_write on public.reports;
drop trigger guard_end_of_term_publication on public.report_publications;
drop function public.guard_end_of_term_report_write();
drop function public.guard_end_of_term_publication();
drop function public.publish_report(uuid,uuid,timestamptz,jsonb,uuid[],text);
alter function public.publish_report_before_term_guard(uuid,uuid,timestamptz,jsonb,uuid[],text)
  rename to publish_report;
revoke all on function public.publish_report(uuid,uuid,timestamptz,jsonb,uuid[],text)
  from public, anon, authenticated;
grant execute on function public.publish_report(uuid,uuid,timestamptz,jsonb,uuid[],text)
  to service_role;
commit;
```

## Verification

- Focused Vitest coverage: class score mapping, blank/zero, invalid limits, current-value loading, legacy totals, keyboard navigation, unsaved scope changes, partial-save retry; stale server grade writes and comment retention; teacher single/bulk/workflow rejection, admin single/bulk success, foreign/inactive admin denial, team/term boundaries, stale/duplicate previews and development-preview no-write protection.
- Eight focused files pass, with **76 tests**: existing elementary term flow, individual score entry, immutable parent reports, toddler daily reporting, SEN send and end-of-term labels are included. Existing individual-editor tests now navigate to that tab; existing major-report snapshot tests use an admin publication actor without weakening their content assertions.
- `tsc --noEmit` and focused ESLint pass. No full suite, production build, deployment, real email or shared student-data write was performed.
- The actual migration ran against an isolated PGlite PostgreSQL engine with synthetic tables and a minimal stand-in for the existing publication function. Eleven SQL assertions passed: teacher/foreign/inactive rejection, direct sent insert/update rejection, teacher type-downgrade rejection, snapshot insertion rejection, no parent-visible snapshot on rejection, same-school admin success, unchanged daily teacher publication and function ACL restrictions. This verifies the new wrapper/triggers, not the linked database's complete policy graph. The initial harness failed because its stand-in used unqualified table names under the wrapper's empty search path; qualifying the fixture tables corrected it.
- Desktop Chromium synthetic-component verification rendered the real new components, selected Mathematics, entered 0/40/20, moved to the next student with Enter, and saved through a fake fetch boundary. Six class rows rendered; saved zero remained `0`; the admin confirmation displayed the correct team/term/count and blocked local publication. At a 390px mobile viewport, document width remained 390px and the table scrolled horizontally. A fieldset min-content sizing issue found in the first mobile pass was corrected and rechecked.
- Browser tooling cannot attach to this paired device; local Chromium/CDP was used instead. The actual existing server on `localhost:3100` responds, but `/app/grades` redirects to login with the available browser profile. Authenticated live-data UI/persistence and the real parent portal were therefore **not** exercised. Browser screenshots are explicitly synthetic, not claims about live records.

## Reusable lesson

End-of-term publishing is distinct from permission to edit a report or enter grades. Enforce the boundary in the shared workflow and database publication/status paths, preserve immutable parent-visible history, and keep team/term selection as a server-validated boundary rather than a browser-only filter.
