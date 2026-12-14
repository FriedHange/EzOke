-- EzOke Songbook Database Schema (PostgreSQL / Supabase)
-- Run in Supabase SQL Editor to enable shared cloud songbook persistence.

create table if not exists public.songbook_songs (
  id text primary key,
  song_code text not null,
  title text not null,
  artist text not null,
  youtube_video_id text,
  youtube_url text,
  duration_ms integer not null default 0,
  source_type text not null default 'youtube-pip',
  thumbnail_url text,
  sync_offset_ms integer not null default 0,
  is_favorite boolean not null default false,
  verified_at bigint,
  created_at bigint not null,
  updated_at bigint not null
);

create index if not exists idx_songbook_songs_song_code on public.songbook_songs (song_code);
create index if not exists idx_songbook_songs_created_at on public.songbook_songs (created_at desc);

alter table public.songbook_songs enable row level security;

drop policy if exists "Public read songbook_songs" on public.songbook_songs;
create policy "Public read songbook_songs"
  on public.songbook_songs
  for select
  using (true);

drop policy if exists "Public insert songbook_songs" on public.songbook_songs;
create policy "Public insert songbook_songs"
  on public.songbook_songs
  for insert
  with check (true);

drop policy if exists "Public update songbook_songs" on public.songbook_songs;
create policy "Public update songbook_songs"
  on public.songbook_songs
  for update
  using (true)
  with check (true);

drop policy if exists "Public delete songbook_songs" on public.songbook_songs;
create policy "Public delete songbook_songs"
  on public.songbook_songs
  for delete
  using (true);
