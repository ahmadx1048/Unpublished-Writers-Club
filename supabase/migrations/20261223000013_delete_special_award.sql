-- Migration 0013: Audited RPC to delete an unused special award

create function public.admin_delete_special_award(
  p_event_id uuid,
  p_award_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  delete from public.special_awards
  where id = p_award_id and event_id = p_event_id;

  if not found then
    raise exception 'award_not_found' using errcode = 'P0002';
  end if;

  perform private.write_audit_log(
    'special_award_deleted',
    'special_award',
    p_award_id,
    p_event_id,
    null
  );
end;
$$;

revoke all on function public.admin_delete_special_award(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_delete_special_award(uuid, uuid) to authenticated;
