begin;

alter function public.publish_report(uuid,uuid,timestamptz,jsonb,uuid[],text)
  rename to publish_report_before_term_guard;
revoke all on function public.publish_report_before_term_guard(uuid,uuid,timestamptz,jsonb,uuid[],text)
  from public, anon, authenticated, service_role;

create function public.publish_report(
  p_report_id uuid, p_actor_id uuid, p_expected_updated_at timestamptz,
  p_snapshot jsonb, p_guardian_ids uuid[], p_message_body text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.reports%rowtype;
begin
  select * into r from public.reports where id = p_report_id for update;
  if r.report_type = 'major' and not exists (
    select 1 from public.users u
    join public.students s on s.id = r.student_id and s.school_id = u.school_id
    join public.classrooms c on c.id = r.classroom_id and c.school_id = u.school_id
    where u.id = p_actor_id and u.role = 'admin' and u.status = 'active'
  ) then
    raise exception 'Only an active school admin can publish end-of-term results'
      using errcode = '42501';
  end if;
  return public.publish_report_before_term_guard(
    p_report_id, p_actor_id, p_expected_updated_at, p_snapshot, p_guardian_ids, p_message_body
  );
end;
$$;
revoke all on function public.publish_report(uuid,uuid,timestamptz,jsonb,uuid[],text)
  from public, anon, authenticated;
grant execute on function public.publish_report(uuid,uuid,timestamptz,jsonb,uuid[],text) to service_role;

create function public.guard_end_of_term_report_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.report_type = 'major' and new.report_type <> 'major'
    and not exists (
      select 1 from public.users u join public.students s on s.school_id = u.school_id
      where u.id = (select auth.uid()) and u.role = 'admin' and u.status = 'active'
        and s.id = old.student_id
    ) then
    raise exception 'End-of-term reports cannot be changed to another report type'
      using errcode = '42501';
  end if;
  if new.report_type = 'major' and new.status = 'sent'
    and current_setting('mitable.explicit_publication', true) is distinct from 'on' then
    raise exception 'Publish end-of-term results through the authorized publication workflow'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_end_of_term_report_write() from public, anon, authenticated;
create trigger guard_end_of_term_report_write before insert or update on public.reports
  for each row execute function public.guard_end_of_term_report_write();

create function public.guard_end_of_term_publication()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.report_type = 'major' or exists (
    select 1 from public.reports where id = new.report_id and report_type = 'major'
  ) then
    if not exists (
      select 1 from public.users u
      join public.reports r on r.id = new.report_id and r.report_type = 'major'
      join public.students s on s.id = r.student_id and s.school_id = u.school_id
      join public.classrooms c on c.id = r.classroom_id and c.school_id = u.school_id
      where u.id = new.published_by_user_id and u.role = 'admin' and u.status = 'active'
        and new.school_id = u.school_id and new.student_id = r.student_id
        and new.classroom_id = r.classroom_id and new.report_type = 'major'
        and new.snapshot->>'report_type' = 'major'
    ) then
      raise exception 'End-of-term publication requires an active school admin'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_end_of_term_publication() from public, anon, authenticated;
create trigger guard_end_of_term_publication before insert or update on public.report_publications
  for each row execute function public.guard_end_of_term_publication();

commit;
