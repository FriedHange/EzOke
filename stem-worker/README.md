# Optional Local Stem-Separator Companion (`stem-worker`)

`stem-worker` is an optional local FastAPI companion service using Meta's `htdemucs` (Demucs) to split any standard `.mp3` / `.flac` / `.wav` song on the Host PC into two synced files:
1. `no_vocals.mp3` — the clean `-1` instrumental track.
2. `vocals.mp3` — the isolated guide vocal stem (imported alongside `no_vocals.mp3` as `*_vocals.mp3` so KaraokeFlow unlocks the live **Guide Vocal Slider `0%–100%`**).

## Setup & Run (Local Host PC)

Requires Python 3.10+ and `ffmpeg`:

```bash
cd stem-worker
python -m venv .venv
source .venv/bin/activate  # Windows PowerShell: .\.venv\Scripts\Activate.ps1
pip install fastapi uvicorn python-multipart demucs
uvicorn main:app --host 127.0.0.1 --port 8765
```

## Endpoint Contract

- `GET /health` -> `{ "ok": true, "model": "htdemucs" }`
- `POST /separate` (`multipart/form-data` with `file` audio upload) -> runs `demucs --two-stems=vocals -n htdemucs` and returns a `.zip` archive containing `<stem>.mp3` (`-1` instrumental) and `<stem>_vocals.mp3` (guide vocal).
