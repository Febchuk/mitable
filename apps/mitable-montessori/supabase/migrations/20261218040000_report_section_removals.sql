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

-- One-time catch-up: generated sections already removed from a template leave
-- the unsent reports built from it. Sent reports stay as parents received them.
with dropped as (
  select r.id as report_id, r.template_id, s.value as section,
         r.section_meta -> (s.value ->> 'heading') as meta
  from public.reports r
  join public.report_templates t on t.id = r.template_id
  cross join lateral jsonb_array_elements(coalesce(r.sections, '[]'::jsonb)) s(value)
  where r.status <> 'sent'
    and r.section_meta -> (s.value ->> 'heading') ->> 'type'
        in ('term_history', 'curriculum', 'hardcoded', 'exam_grades')
    and not ((s.value ->> 'heading') = any (t.sections))
)
insert into public.report_section_removals (report_id, section, section_meta, reason, template_id)
select report_id, section, meta, 'template_section_removed_backfill', template_id from dropped;

update public.reports r
set sections = (
  select coalesce(jsonb_agg(s.value order by s.ordinality), '[]'::jsonb)
  from jsonb_array_elements(r.sections) with ordinality s(value, ordinality)
  where not exists (
    select 1 from public.report_section_removals x
    where x.report_id = r.id
      and x.reason = 'template_section_removed_backfill'
      and x.section = s.value
  )
)
where r.id in (
  select report_id from public.report_section_removals
  where reason = 'template_section_removed_backfill'
);
