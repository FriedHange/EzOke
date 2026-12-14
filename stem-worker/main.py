from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

app = FastAPI(title="KaraokeFlow Local Stem Separator")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict[str, object]:
    return {"ok": True, "model": "htdemucs"}


@app.post("/separate")
async def separate_stems(file: UploadFile = File(...)) -> FileResponse:
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing uploaded filename")

    work_dir = Path(tempfile.mkdtemp(prefix="karaokeflow_stem_"))
    input_path = work_dir / Path(file.filename).name
    output_dir = work_dir / "separated"

    with input_path.open("wb") as handle:
        shutil.copyfileobj(file.file, handle)

    cmd = [
        "demucs",
        "--two-stems=vocals",
        "-n",
        "htdemucs",
        "--mp3",
        "-o",
        str(output_dir),
        str(input_path),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if result.returncode != 0:
        raise HTTPException(
            status_code=500,
            detail=f"Demucs failed: {result.stderr.strip() or result.stdout.strip()}",
        )

    stem_name = input_path.stem
    stem_dir = output_dir / "htdemucs" / stem_name
    instrumental = stem_dir / "no_vocals.mp3"
    vocals = stem_dir / "vocals.mp3"

    if not instrumental.exists() or not vocals.exists():
        raise HTTPException(status_code=500, detail="Expected stem outputs not generated")

    zip_path = work_dir / f"{stem_name}_stems.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.write(instrumental, arcname=f"{stem_name}.mp3")
        archive.write(vocals, arcname=f"{stem_name}_vocals.mp3")

    return FileResponse(
        path=zip_path,
        media_type="application/zip",
        filename=f"{stem_name}_stems.zip",
    )
