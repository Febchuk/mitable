# Testing family email from Progress

In `apps/mitable-montessori`, run:

```sh
pnpm install --frozen-lockfile
NEXT_PUBLIC_APP_URL=http://localhost:3100 RESEND_API_KEY= FAMILY_EMAIL_TRANSPORT=stub pnpm dev
```

Configure `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in the app's local environment for an **isolated, synthetic Supabase project**. Don't copy the production environment. The development stub does not contact Resend and the empty provider key also keeps the existing daily report flow in its development stub. Daily reports still write reports to the configured test database.

Sign in as a teacher assigned to a synthetic class at [localhost:3100/login](http://localhost:3100/login), then open [Progress](http://localhost:3100/app/progress).

1. Without marking any progress, choose **Send to parents → Write an email**. The current class or team should be open and nothing should be selected.
2. Select one child, enter a subject and plain-text message, and choose **Review email**. Confirm the class, selected-child count, and unique address count before clicking **Send email**. The receipt should say **Test send complete** and confirm no email was sent.
3. Repeat with a subset, then **Show whole class** (if in a team) and **Select whole class**. A child without a permitted, valid family contact should be disabled. Two siblings sharing one address should count as one private delivery to that address. An assigned second class can be added without clearing the first.
4. Switch to **Daily progress report**. A child with no marks should not become eligible because of a standalone email. In the synthetic project only, mark progress for a child with an eligible contact and confirm the existing report option still selects them for today's report.

The offline checks below use fixtures and a mocked provider; they don't need Supabase credentials or send mail. They verify the teacher and class/student checks, contact deduplication, separate private envelopes, validation, and duplicate-send recovery:

```sh
pnpm typecheck
pnpm exec vitest run src/__tests__/family-email.test.ts src/__tests__/daily-progress-batch.test.ts src/__tests__/report-email.test.ts
```

The standalone route is `GET/POST /api/v1/family-email`; it never writes to progress or report history. It limits each send to 100 children and 100 unique addresses. The teacher cooldown is process-local; retries of the same reviewed send share a provider idempotency key. If you need to test real delivery separately, use only a synthetic school and guardian addresses that go to test mailboxes you control, and make sure every selected student points only to those mailboxes before enabling delivery.
