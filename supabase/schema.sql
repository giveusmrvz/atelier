-- Atelier : schéma de données (une table générique + stockage des médias)
create table if not exists public.items (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('spaces','projects','media','versions')),
  id text not null,
  pid text,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);
create index if not exists items_pid_idx on public.items (user_id, kind, pid);
alter table public.items enable row level security;
drop policy if exists "items_own" on public.items;
create policy "items_own" on public.items for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.items to authenticated;

insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', false, 52428800)
on conflict (id) do nothing;
drop policy if exists "media_own_select" on storage.objects;
drop policy if exists "media_own_insert" on storage.objects;
drop policy if exists "media_own_update" on storage.objects;
drop policy if exists "media_own_delete" on storage.objects;
create policy "media_own_select" on storage.objects for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "media_own_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "media_own_update" on storage.objects for update to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "media_own_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
