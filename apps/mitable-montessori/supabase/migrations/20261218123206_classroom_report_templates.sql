-- Which template each classroom uses for each kind of report. A classroom with
-- no row for a kind falls back to the template set as the default for its
-- class type. Writes go through the admin API (service role).
create table public.classroom_report_templates (
  classroom_id uuid not null references public.classrooms(id) on delete cascade,
  kind text not null check (kind in ('Daily', 'Major', 'Incident')),
  template_id uuid not null references public.report_templates(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete cascade,
  updated_by_user_id uuid,
  updated_at timestamptz not null default now(),
  primary key (classroom_id, kind)
);
create index classroom_report_templates_template_id_idx
  on public.classroom_report_templates (template_id);
alter table public.classroom_report_templates enable row level security;
create policy classroom_report_templates_read on public.classroom_report_templates
  for select using (school_id = ((auth.jwt() ->> 'school_id'))::uuid);
revoke insert, update, delete on public.classroom_report_templates from anon, authenticated;
