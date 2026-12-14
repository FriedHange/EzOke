#!/usr/bin/env node
/**
 * Seeds `public/data/songbook-catalog.json` into Supabase `public.songbook_songs`.
 * Run `supabase/migrations/001_songbook_songs.sql` in Supabase SQL Editor first.
 *
 * Usage: npm run catalog:seed-supabase
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CATALOG_PATH = path.join(ROOT_DIR, 'public', 'data', 'songbook-catalog.json');
const BATCH_SIZE = 500;
const BASE_TS = 1_600_000_000_000;

function loadEnvFile(envPath) {
  const out = {};
  if (!fs.existsSync(envPath)) return out;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
    const idx = trimmed.indexOf('=');
    const key = trimmed.slice(0, idx).trim();
    let val = trimmed.slice(idx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

async function main() {
  const env = loadEnvFile(path.join(ROOT_DIR, '.env'));
  const url = (process.env.VITE_SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim();
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!url || !key) {
    console.error('Missing VITE_SUPABASE_URL or Supabase key in .env');
    process.exit(1);
  }

  if (!fs.existsSync(CATALOG_PATH)) {
    console.error(`Catalog file not found at ${CATALOG_PATH}. Run npm run catalog:fetch first.`);
    process.exit(1);
  }

  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const rows = Array.isArray(catalog?.rows) ? catalog.rows : [];
  if (rows.length === 0) {
    console.error('Catalog JSON contains zero rows.');
    process.exit(1);
  }

  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const now = Date.now();
  let uploaded = 0;
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const chunk = rows.slice(i, i + BATCH_SIZE).map(([songCode, videoId, title, artist, sec], offset) => ({
      id: `yt:${videoId}`,
      song_code: songCode,
      title,
      artist,
      youtube_video_id: videoId,
      youtube_url: `https://www.youtube.com/watch?v=${videoId}`,
      duration_ms: Math.round((Number(sec) || 0) * 1000),
      source_type: 'youtube-pip',
      thumbnail_url: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      sync_offset_ms: 0,
      is_favorite: false,
      verified_at: null,
      created_at: BASE_TS - (i + offset),
      updated_at: now,
    }));

    const { error } = await client.from('songbook_songs').upsert(chunk, { onConflict: 'id' });
    if (error) {
      console.error(`Batch ${i / BATCH_SIZE + 1} failed: ${error.message}`);
      process.exit(1);
    }
    uploaded += chunk.length;
    console.log(`Seeded ${uploaded}/${rows.length} songs...`);
  }

  console.log(`Done: ${uploaded} songs seeded to public.songbook_songs.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
