-- TLP feedback (Dec 2026): end-of-term reports show the academic session and term
-- ("End of Term Report · Session 2026/2027 · Term I"), and attendance adds up to the
-- number of school days in the term. Both are set by admins under Admin → Terms.

alter table public.school_terms
  add column if not exists session text,
  add column if not exists school_days integer;

alter table public.school_terms
  drop constraint if exists school_terms_session_length_check,
  add constraint school_terms_session_length_check
    check (session is null or char_length(session) between 1 and 40),
  drop constraint if exists school_terms_school_days_check,
  add constraint school_terms_school_days_check
    check (school_days is null or school_days between 1 and 366);

comment on column public.school_terms.session is
  'Academic session shown on end-of-term reports, e.g. 2026/2027.';
comment on column public.school_terms.school_days is
  'Official number of school days in the term. Present + absent days on end-of-term reports add up to this.';
