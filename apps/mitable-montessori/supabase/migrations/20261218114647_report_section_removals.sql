-- Sections taken off a report because its template no longer has them. Each
-- removed section is kept here so it can be put back. Server-only: no policies.
create table public.report_section_removals (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports(id) on delete cascade,
  section jsonb not null,
  section_meta jsonb,
  reason text not null,
  template_id uuid references public.report_templates(id) on delete set null,
  removed_by_user_id uuid,
  removed_at timestamptz not null default now()
);
create index report_section_removals_report_id_idx on public.report_section_removals (report_id);
alter table public.report_section_removals enable row level security;
revoke all on public.report_section_removals from anon, authenticated;
