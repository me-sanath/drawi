-- Move the ownership helper out of the API-exposed schema so it isn't callable as an RPC.

create schema if not exists private;
grant usage on schema private to authenticated;

create or replace function private.owns_board(p_board_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.boards b where b.id = p_board_id and b.owner_id = (select auth.uid())
  );
$$;

revoke execute on function private.owns_board(uuid) from public, anon;
grant execute on function private.owns_board(uuid) to authenticated;

drop policy "Owners can read board records" on public.board_records;
drop policy "Owners can write board records" on public.board_records;
drop policy "Owners can update board records" on public.board_records;

create policy "Owners can read board records" on public.board_records
  for select to authenticated using (private.owns_board(board_id));
create policy "Owners can write board records" on public.board_records
  for insert to authenticated with check (private.owns_board(board_id));
create policy "Owners can update board records" on public.board_records
  for update to authenticated using (private.owns_board(board_id)) with check (private.owns_board(board_id));

create or replace function public.push_records(
  p_board_id uuid,
  p_client_id text,
  p_upserts jsonb,
  p_deletes text[],
  p_schema jsonb default null
)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
begin
  if not private.owns_board(p_board_id) then
    raise exception 'board not found' using errcode = '42501';
  end if;

  insert into public.board_records (board_id, id, type_name, data, deleted, client_id, updated_at)
  select p_board_id, r ->> 'id', r ->> 'typeName', r, false, p_client_id, v_now
  from jsonb_array_elements(coalesce(p_upserts, '[]'::jsonb)) as r
  on conflict (board_id, id) do update
    set type_name = excluded.type_name,
        data = excluded.data,
        deleted = false,
        client_id = excluded.client_id,
        updated_at = excluded.updated_at;

  insert into public.board_records (board_id, id, type_name, data, deleted, client_id, updated_at)
  select p_board_id, d, split_part(d, ':', 1), null, true, p_client_id, v_now
  from unnest(coalesce(p_deletes, '{}'::text[])) as d
  on conflict (board_id, id) do update
    set data = null,
        deleted = true,
        client_id = excluded.client_id,
        updated_at = excluded.updated_at;

  update public.boards
    set updated_at = v_now,
        tl_schema = coalesce(p_schema, tl_schema)
    where id = p_board_id;

  return v_now;
end;
$$;

revoke execute on function public.push_records(uuid, text, jsonb, text[], jsonb) from public, anon;
grant execute on function public.push_records(uuid, text, jsonb, text[], jsonb) to authenticated;

drop function public.owns_board(uuid);
