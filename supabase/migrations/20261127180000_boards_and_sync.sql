-- Boards and per-record sync for drawi.
-- Each tldraw document record (shape, binding, page, asset, document) is one row in
-- board_records. Deletes are kept as tombstones so every device can tell
-- "deleted elsewhere" apart from "never uploaded".

create table public.boards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default 'Untitled',
  -- editor.store.schema.serialize() of the client that last pushed, used to migrate records on load.
  tl_schema jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index boards_owner_updated_idx on public.boards (owner_id, updated_at desc);

alter table public.boards enable row level security;

create policy "Owners can read their boards" on public.boards
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "Owners can create boards" on public.boards
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "Owners can update their boards" on public.boards
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Owners can delete their boards" on public.boards
  for delete to authenticated using (owner_id = (select auth.uid()));

create table public.board_records (
  board_id uuid not null references public.boards (id) on delete cascade,
  id text not null,
  type_name text not null,
  data jsonb,
  deleted boolean not null default false,
  -- The tab that wrote the row, so it can ignore its own realtime echoes.
  client_id text not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (board_id, id)
);

create index board_records_board_updated_idx on public.board_records (board_id, updated_at);

alter table public.board_records enable row level security;

create or replace function public.owns_board(p_board_id uuid)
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

create policy "Owners can read board records" on public.board_records
  for select to authenticated using (public.owns_board(board_id));
create policy "Owners can write board records" on public.board_records
  for insert to authenticated with check (public.owns_board(board_id));
create policy "Owners can update board records" on public.board_records
  for update to authenticated using (public.owns_board(board_id)) with check (public.owns_board(board_id));

-- Applies one batch of local changes atomically and returns the server time it was stamped with.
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
  if not public.owns_board(p_board_id) then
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

grant execute on function public.push_records(uuid, text, jsonb, text[], jsonb) to authenticated;
grant execute on function public.owns_board(uuid) to authenticated;

alter publication supabase_realtime add table public.board_records;
alter publication supabase_realtime add table public.boards;

-- Images, stored privately under <user id>/<board id>/<file>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'board-assets',
  'board-assets',
  false,
  20 * 1024 * 1024,
  array['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml', 'image/heic']
)
on conflict (id) do nothing;

create policy "Owners can read their board assets" on storage.objects
  for select to authenticated
  using (bucket_id = 'board-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Owners can upload board assets" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'board-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Owners can replace their board assets" on storage.objects
  for update to authenticated
  using (bucket_id = 'board-assets' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'board-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Owners can delete their board assets" on storage.objects
  for delete to authenticated
  using (bucket_id = 'board-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
