# Optional Lyrics Proxy (Cloudflare Worker)

KaraokeFlow fetches synced lyrics directly from **LRCLIB** (`https://lrclib.net/api`) in the browser with no backend required.

Deploy this Cloudflare Worker only if you want to add a fallback lyrics provider that requires:
1. Secret API keys (such as Genius or Musixmatch) that must stay off the client bundle.
2. Server-side CORS headers for browser requests.

## Endpoint Contract

```text
GET /api/lyrics?title=<encoded>&artist=<encoded>&duration=<seconds>
```

JSON Response (`200 OK`):

```json
{
  "title": "Song Title",
  "artist": "Artist Name",
  "album": "Album Name",
  "isSynced": false,
  "syncedLyrics": null,
  "plainLyrics": "Verse 1...",
  "source": "proxy"
}
```

Health check: `GET /health` returns `{ "ok": true }`.

## Local Development & Deployment

From inside `proxy/`:

1. Install Wrangler globally or run via `npx`:
   ```bash
   npx wrangler dev
   ```
2. Set optional upstream provider secrets (when omitted, the Worker falls back to LRCLIB):
   ```bash
   npx wrangler secret put UPSTREAM_LYRICS_URL
   npx wrangler secret put UPSTREAM_API_KEY
   ```
3. Restrict allowed browser origins in `proxy/wrangler.toml` (`ALLOWED_ORIGINS = "https://your-app.example"`).
4. Deploy to Cloudflare Workers:
   ```bash
   npx wrangler deploy
   ```
5. Copy the deployed `https://karaokeflow-lyrics-proxy.<account>.workers.dev` URL into `VITE_LYRICS_PROXY_URL` in the root `.env` and rebuild the web app.
