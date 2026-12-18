-- Attendance on end-of-term drafts: teachers' hand edits win, everything else follows
-- the attendance marks. The app now records the exact attendance text it wrote
-- (section_meta.Attendance.autoHtml) and only refreshes while the section still reads that.
--
-- Drafts made before this was recorded have no autoHtml, so the app would leave them all
-- alone. This marks the current text as the app's own on unsent end-of-term drafts that
-- nobody has ever edited in the editor (no "Edited “Attendance”" editor save in the audit
-- log). Any draft with such a save keeps its text untouched. Sent reports are not changed.
with never_edited as (
  select r.id,
    (
      select string_agg(p->>'html', '<br>' order by pi.ord)
      from jsonb_array_elements(r.sections) sec,
        jsonb_array_elements(sec->'paragraphs') with ordinality as pi(p, ord)
      where sec->>'heading' = 'Attendance'
    ) as html
  from public.reports r
  where r.report_type = 'major'
    and r.term_id is not null
    and r.status <> 'sent'
    and (r.section_meta->'Attendance'->>'autoHtml') is null
    and exists (
      select 1 from jsonb_array_elements(r.sections) sec where sec->>'heading' = 'Attendance'
    )
    and not exists (
      select 1 from public.audit_log a
      where a.target_table = 'reports'
        and a.target_id = r.id
        and a.action = 'report.update'
        and a.metadata ? 'fields'
        and a.metadata->>'change_summary' ilike '%Attendance%'
    )
)
update public.reports r
set section_meta = jsonb_set(
  coalesce(r.section_meta, '{}'::jsonb),
  '{Attendance}',
  jsonb_build_object('type', 'manual_text', 'autoHtml', n.html)
)
from never_edited n
where r.id = n.id and n.html is not null;
