"""Local FastAPI sidecar for Ganzo Audio Separator."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import urllib.parse
import uuid
from pathlib import Path
from typing import Any

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

APP_ROOT = Path(__file__).resolve().parent
MODEL_DIR = Path(os.environ.get("GANZO_MODEL_DIR", APP_ROOT / "models")).resolve()
WORK_DIR = Path(os.environ.get("GANZO_WORK_DIR", APP_ROOT / "work")).resolve()
FFMPEG_PATH = os.environ.get("FFMPEG_PATH", "ffmpeg")
AUTH_TOKEN = os.environ.get("GANZO_AUTH_TOKEN", "")
PORT = int(os.environ.get("GANZO_PORT", "0"))
logger = logging.getLogger("ganzo")

MODEL_SPECS: dict[str, dict[str, Any]] = {
    "separation-fast": {
        "name": "Demucs htdemucs",
        "kind": "separator",
        "filename": "htdemucs.yaml",
        "files": ["htdemucs.yaml", "955717e8-8726e21a.th"],
        "sizeBytes": 95_000_000,
    },
    "separation-precision": {
        "name": "Demucs htdemucs 6-stem",
        "kind": "separator",
        "filename": "htdemucs_6s.yaml",
        "files": ["htdemucs_6s.yaml", "5c90dfd2-34c22ccb.th"],
        "sizeBytes": 100_000_000,
    },
    "whisper-small": {
        "name": "Whisper small",
        "kind": "whisper",
        "model": "small",
        "sizeBytes": 500_000_000,
    },
    "whisper-large-v3-turbo": {
        "name": "Whisper large-v3-turbo",
        "kind": "whisper",
        "model": "large-v3-turbo",
        "sizeBytes": 1_600_000_000,
    },
}

app = FastAPI(title="Ganzo Audio Separator Sidecar", docs_url=None, redoc_url=None)
download_processes: dict[str, asyncio.subprocess.Process] = {}
download_files_before: dict[str, set[Path]] = {}
active_jobs: dict[str, threading.Event] = {}
cancelled_model_downloads: set[str] = set()
download_start_lock = asyncio.Lock()


def emit(event: dict[str, Any]) -> None:
    print(json.dumps(event, separators=(",", ":")), flush=True)


@app.middleware("http")
async def require_local_token(request, call_next):
    if not AUTH_TOKEN or request.headers.get("authorization") != f"Bearer {AUTH_TOKEN}":
        return JSONResponse(status_code=401, content={"detail": "Unauthorized"})
    return await call_next(request)


class DownloadRequest(BaseModel):
    model_id: str = Field(alias="modelId")
    request_id: str = Field(alias="requestId")


class YouTubeRequest(BaseModel):
    url: str


class ProcessRequest(BaseModel):
    input_path: str = Field(alias="inputPath")
    output_dir: str = Field(alias="outputDir")
    track_name: str | None = Field(default=None, alias="trackName")
    mode: str
    profile: str = "fast"
    output_format: str = Field(default="wav24", alias="outputFormat")
    click_enabled: bool = Field(default=False, alias="clickEnabled")
    click_mode: str = Field(default="dynamic", alias="clickMode")
    click_routing: str = Field(default="separate", alias="clickRouting")
    lyrics_enabled: bool = Field(default=False, alias="lyricsEnabled")
    lyrics_format: str = Field(default="txt", alias="lyricsFormat")
    lyrics_language: str | None = Field(default=None, alias="lyricsLanguage")
    use_gpu: bool = Field(default=False, alias="useGpu")


def model_files(model_id: str) -> set[Path]:
    spec = MODEL_SPECS[model_id]
    if spec["kind"] == "separator":
        return {MODEL_DIR / filename for filename in spec["files"]}
    model_name = str(spec["model"]).replace("/", "--")
    return {MODEL_DIR / "whisper" / model_name}


def installed_size(paths: set[Path]) -> int:
    if not paths:
        return 0
    if next(iter(paths)).is_dir() and not any(
        path.name == "model.bin"
        for root in paths
        for path in root.rglob("model.bin")
    ):
        return 0
    if any(not path.exists() for path in paths if path.is_file()):
        return 0
    total = 0
    for path in paths:
        if path.is_file():
            total += path.stat().st_size
        elif path.is_dir():
            total += sum(item.stat().st_size for item in path.rglob("*") if item.is_file())
    return total


def download_worker(model_id: str) -> int:
    spec = MODEL_SPECS[model_id]
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    if spec["kind"] == "separator":
        from audio_separator.separator import Separator

        separator = Separator(
            model_file_dir=str(MODEL_DIR),
            output_dir=str(WORK_DIR),
            output_format="WAV",
        )
        separator.download_model_files(spec["filename"])
        return 0

    from faster_whisper.utils import download_model

    model_dir = MODEL_DIR / "whisper" / str(spec["model"])
    model_dir.mkdir(parents=True, exist_ok=True)
    download_model(
        str(spec["model"]),
        output_dir=str(model_dir),
    )
    return 0


def write_lyrics(segments, destination: Path, file_format: str) -> None:
    if file_format == "lrc":
        lines = []
        for segment in segments:
            minutes, seconds = divmod(segment.start, 60)
            lines.append(f"[{int(minutes):02d}:{seconds:05.2f}]{segment.text.strip()}")
        destination.write_text("\n".join(lines) + "\n", encoding="utf-8")
        return
    destination.write_text(
        "\n".join(segment.text.strip() for segment in segments).strip() + "\n",
        encoding="utf-8",
    )


def ffmpeg_convert(source: Path, destination: Path, output_format: str) -> None:
    command = [FFMPEG_PATH, "-y", "-i", str(source), "-vn"]
    if output_format == "mp3":
        command.extend(["-b:a", "320k"])
    elif output_format == "wav24":
        command.extend(["-c:a", "pcm_s24le"])
    elif output_format == "flac":
        command.extend(["-c:a", "flac"])
    command.append(str(destination))
    result = subprocess.run(command, capture_output=True, text=True, check=False)
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or "FFmpeg export failed.")


def safe_stem(value: str) -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "-", value).strip(" .")
    return cleaned or "audio"


def is_cuda_runtime_error(error: Exception) -> bool:
    message = str(error).casefold()
    return any(
        marker in message
        for marker in (
            "cublas",
            "cudnn",
            "cuda error",
            "cuda runtime",
            "cuda driver",
            "cudaexecutionprovider",
        )
    )


def emit_progress(job_id: str, stage: str, percent: int) -> None:
    emit(
        {
            "type": "progress",
            "jobId": job_id,
            "stage": stage,
            "percent": percent,
        }
    )


def unique_output_path(directory: Path, name: str, extension: str) -> Path:
    candidate = directory / f"{name}.{extension}"
    index = 1
    while candidate.exists():
        candidate = directory / f"{name}-{index}.{extension}"
        index += 1
    return candidate


def process_audio(request: ProcessRequest, job_id: str, cancelled: threading.Event) -> list[str]:
    import numpy as np
    import librosa
    import soundfile as sf
    from audio_separator.separator import Separator

    input_path = Path(request.input_path).expanduser().resolve()
    output_dir = Path(request.output_dir).expanduser().resolve()
    if not input_path.is_file():
        raise ValueError("The selected audio file no longer exists.")
    if request.mode not in {"drumless", "guitarless", "bassless", "karaoke", "full"}:
        raise ValueError("Unsupported separation mode.")
    if request.profile not in {"fast", "precision"}:
        raise ValueError("Unsupported quality profile.")
    if request.output_format not in {"wav24", "flac", "mp3"}:
        raise ValueError("Unsupported output format.")
    if request.click_mode not in {"fixed", "dynamic"}:
        raise ValueError("Unsupported click tracking mode.")
    if request.click_routing not in {"separate", "mix"}:
        raise ValueError("Unsupported click output routing.")
    if request.lyrics_format not in {"txt", "lrc"}:
        raise ValueError("Unsupported lyrics format.")
    if request.lyrics_language not in {None, "en", "it", "es", "fr", "de"}:
        raise ValueError("Unsupported lyrics language.")
    if request.mode == "guitarless":
        model_id = "separation-precision"
    elif request.mode == "full":
        model_id = "separation-precision"
    else:
        model_id = (
            "separation-precision"
            if request.profile == "precision"
            else "separation-fast"
        )
    if installed_size(model_files(model_id)) == 0:
        raise ValueError(f"Required model is not installed: {MODEL_SPECS[model_id]['name']}.")
    if request.lyrics_enabled:
        lyrics_model_id = (
            "whisper-large-v3-turbo"
            if request.profile == "precision"
            else "whisper-small"
        )
        if installed_size(model_files(lyrics_model_id)) == 0:
            raise ValueError(
                f"Required model is not installed: {MODEL_SPECS[lyrics_model_id]['name']}."
            )

    output_stem = safe_stem(request.track_name or input_path.stem)
    output_dir = output_dir / output_stem
    output_dir.mkdir(parents=True, exist_ok=True)
    work_dir = WORK_DIR / job_id
    work_dir.mkdir(parents=True, exist_ok=True)
    use_cuda = request.use_gpu and _torch_cuda_available()
    if request.use_gpu and not use_cuda:
        emit_progress(
            job_id,
            "The GPU is out today—CPU, you're up!",
            5,
        )
    elif not request.use_gpu:
        emit_progress(job_id, "The CPU is warming up its engines...", 5)
    else:
        emit_progress(
            job_id,
            "I'm dancing through the voices and instruments...",
            5,
        )

    def separate_stems(force_cpu: bool) -> list[Path]:
        separator = Separator(
            model_file_dir=str(MODEL_DIR),
            output_dir=str(work_dir),
            output_format="WAV",
            demucs_params={"shifts": 1 if request.profile == "fast" else 2},
        )
        if force_cpu:
            import torch

            separator.torch_device = torch.device("cpu")
            separator.onnx_execution_provider = ["CPUExecutionProvider"]
        separator.load_model(model_filename=MODEL_SPECS[model_id]["filename"])
        if cancelled.is_set():
            raise InterruptedError("Processing was cancelled.")
        return [
            path if path.is_absolute() else work_dir / path
            for path in map(Path, separator.separate(str(input_path)))
        ]

    try:
        separated_paths = separate_stems(force_cpu=not use_cuda)
    except Exception as error:
        if not use_cuda or not is_cuda_runtime_error(error):
            raise
        logger.warning(
            "CUDA failed during source separation; retrying with CPU",
            exc_info=True,
        )
        emit_progress(
            job_id,
            "The GPU is out today—CPU, you're up!",
            5,
        )
        shutil.rmtree(work_dir)
        work_dir.mkdir(parents=True, exist_ok=True)
        separated_paths = separate_stems(force_cpu=True)

    if not separated_paths:
        raise RuntimeError("The separator did not produce any stems.")
    emit_progress(job_id, "Polishing the stems for the grand finale...", 65)

    if request.mode == "full":
        selected_stems = separated_paths
    else:
        target = {
            "drumless": "drums",
            "guitarless": "guitar",
            "bassless": "bass",
            "karaoke": "vocals",
        }[request.mode]
        selected = next(
            (path for path in separated_paths if target in path.stem.lower()),
            None,
        )
        if selected is None:
            raise RuntimeError(f"The selected model did not produce a {target} stem.")
        selected_stems = [selected]
        source_audio, source_rate = librosa.load(
            str(input_path),
            sr=None,
            mono=False,
        )
        separated_audio, separated_rate = sf.read(
            str(selected),
            always_2d=True,
            dtype="float32",
        )
        source_audio = np.asarray(source_audio, dtype=np.float32)
        if source_audio.ndim == 1:
            source_audio = source_audio[:, np.newaxis]
        else:
            source_audio = source_audio.T
        if source_rate != separated_rate:
            source_audio = librosa.resample(
                source_audio.T,
                orig_sr=source_rate,
                target_sr=separated_rate,
                axis=-1,
            ).T
        sample_count = min(source_audio.shape[0], separated_audio.shape[0])
        residual_name = (
            "instrumental" if request.mode == "karaoke" else f"no_{target}"
        )
        residual_path = work_dir / f"{residual_name}.wav"
        sf.write(
            residual_path,
            source_audio[:sample_count] - separated_audio[:sample_count],
            separated_rate,
            subtype="PCM_24",
        )
        selected_stems.append(residual_path)

    output_paths: list[Path] = []
    for stem_path in selected_stems:
        if cancelled.is_set():
            raise InterruptedError("Processing was cancelled.")
        stem_match = re.search(r"_\(([^()]*)\)(?:_[^()]*)?$", stem_path.stem)
        stem_label = stem_match.group(1).lower() if stem_match else stem_path.stem
        extension = {"wav24": "wav", "flac": "flac", "mp3": "mp3"}[request.output_format]
        destination = unique_output_path(
            output_dir,
            f"{output_stem}-{safe_stem(stem_label)}",
            extension,
        )
        ffmpeg_convert(stem_path, destination, request.output_format)
        output_paths.append(destination)

    if request.click_enabled:
        drum_path = next(
            (path for path in separated_paths if "drum" in path.stem.lower()),
            None,
        )
        if drum_path is None:
            raise RuntimeError("Click generation requires a drums stem.")
        drum_audio, sample_rate = librosa.load(str(drum_path), sr=None, mono=True)
        tempo, beat_frames = librosa.beat.beat_track(y=drum_audio, sr=sample_rate)
        beat_times = librosa.frames_to_time(beat_frames, sr=sample_rate)
        if request.click_mode == "fixed" and float(np.asarray(tempo).reshape(-1)[0]) > 0:
            bpm = float(np.asarray(tempo).reshape(-1)[0])
            beat_times = np.arange(0, len(drum_audio) / sample_rate, 60.0 / bpm)
        click_audio = librosa.clicks(
            times=beat_times,
            sr=sample_rate,
            length=len(drum_audio),
        )
        click_wav = work_dir / "click.wav"
        sf.write(click_wav, click_audio, sample_rate, subtype="PCM_24")
        if request.click_routing == "separate":
            click_destination = unique_output_path(output_dir, f"{output_stem}-click", "wav")
            shutil.copy2(click_wav, click_destination)
            output_paths.append(click_destination)
        else:
            target_stem = {
                "drumless": "drums",
                "guitarless": "guitar",
                "bassless": "bass",
                "karaoke": "vocals",
                "full": "drums",
            }[request.mode]
            target_outputs = [
                output_path
                for output_path in output_paths
                if target_stem in output_path.stem.lower()
            ]
            if not target_outputs:
                raise RuntimeError(f"No {target_stem} output is available for click mixing.")
            for output_path in target_outputs:
                mixed = unique_output_path(
                    output_dir,
                    f"{output_path.stem}-with-click",
                    output_path.suffix.lstrip("."),
                )
                command = [
                    FFMPEG_PATH,
                    "-y",
                    "-i",
                    str(output_path),
                    "-i",
                    str(click_wav),
                    "-filter_complex",
                    "[0:a][1:a]amix=inputs=2:duration=first:dropout_transition=0",
                    str(mixed),
                ]
                result = subprocess.run(command, capture_output=True, text=True, check=False)
                if result.returncode:
                    raise RuntimeError(result.stderr.strip() or "Could not mix click track.")
                output_paths.append(mixed)

    if request.lyrics_enabled:
        vocal_path = next(
            (path for path in separated_paths if "vocal" in path.stem.lower()),
            None,
        )
        if vocal_path is None:
            raise RuntimeError("Lyrics extraction requires a vocals stem.")
        from faster_whisper import WhisperModel

        whisper_gpu = request.use_gpu and _cuda_available()
        if request.use_gpu and not whisper_gpu:
            emit(
                {
                    "type": "progress",
                    "jobId": job_id,
                    "stage": "The GPU is out, but the CPU can still find the lyrics!",
                    "percent": 82,
                }
            )
        whisper_id = (
            "whisper-large-v3-turbo"
            if request.profile == "precision"
            else "whisper-small"
        )
        whisper_spec = MODEL_SPECS[whisper_id]
        whisper_model_dir = MODEL_DIR / "whisper" / str(whisper_spec["model"])
        try:
            whisper = WhisperModel(
                str(whisper_model_dir),
                device="cuda" if whisper_gpu else "cpu",
                compute_type="float16" if whisper_gpu else "int8",
            )
            segments, _ = whisper.transcribe(
                str(vocal_path),
                language=request.lyrics_language,
            )
            lyrics = list(segments)
        except Exception as error:
            if not whisper_gpu or not is_cuda_runtime_error(error):
                raise
            logger.warning(
                "CUDA failed during lyric transcription; retrying with CPU",
                exc_info=True,
            )
            emit(
                {
                    "type": "progress",
                    "jobId": job_id,
                    "stage": "The GPU is out, but the CPU can still find the lyrics!",
                    "percent": 82,
                }
            )
            whisper = WhisperModel(
                str(whisper_model_dir),
                device="cpu",
                compute_type="int8",
            )
            segments, _ = whisper.transcribe(
                str(vocal_path),
                language=request.lyrics_language,
            )
            lyrics = list(segments)
        lyrics_path = unique_output_path(
            output_dir,
            f"{output_stem}-lyrics",
            request.lyrics_format,
        )
        write_lyrics(lyrics, lyrics_path, request.lyrics_format)
        output_paths.append(lyrics_path)

    emit_progress(job_id, "Your track is ready for an encore!", 100)
    shutil.rmtree(work_dir, ignore_errors=True)
    return [str(path) for path in output_paths]


def _cuda_available() -> bool:
    try:
        import ctranslate2

        return ctranslate2.get_cuda_device_count() > 0
    except Exception as error:
        if not is_cuda_runtime_error(error):
            raise
        logger.warning("CUDA is unavailable for lyric transcription", exc_info=True)
        return False


def _torch_cuda_available() -> bool:
    try:
        import torch

        return torch.cuda.is_available()
    except Exception as error:
        if not is_cuda_runtime_error(error):
            raise
        logger.warning("CUDA is unavailable for source separation", exc_info=True)
        return False


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/models/status")
async def models_status():
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    models = []
    for model_id, spec in MODEL_SPECS.items():
        size = installed_size(model_files(model_id))
        models.append(
            {
                "id": model_id,
                "name": spec["name"],
                "sizeBytes": size,
                "expectedBytes": spec["sizeBytes"],
                "installed": size > 0,
            }
        )
    return {
        "directory": str(MODEL_DIR),
        "models": models,
        "totalBytes": sum(model["sizeBytes"] for model in models),
    }


@app.post("/models/download")
async def download_model(payload: DownloadRequest):
    model_id = payload.model_id
    if model_id not in MODEL_SPECS:
        raise HTTPException(status_code=400, detail="Unknown model.")
    async with download_start_lock:
        if payload.request_id in cancelled_model_downloads:
            cancelled_model_downloads.discard(payload.request_id)
            raise HTTPException(status_code=409, detail="Model download was cancelled.")
        if download_processes:
            raise HTTPException(status_code=409, detail="Another model download is active.")
        MODEL_DIR.mkdir(parents=True, exist_ok=True)
        before = {path for path in MODEL_DIR.rglob("*") if path.is_file()}
        download_files_before[payload.request_id] = before
        if getattr(sys, "frozen", False):
            command = [sys.executable, "--download-model", model_id]
        else:
            command = [
                sys.executable,
                str(Path(__file__).resolve()),
                "--download-model",
                model_id,
            ]
        process = await asyncio.create_subprocess_exec(
            *command,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
            env=os.environ.copy(),
        )
        if payload.request_id in cancelled_model_downloads:
            cancelled_model_downloads.discard(payload.request_id)
            process.terminate()
            try:
                await asyncio.wait_for(process.wait(), timeout=5)
            except asyncio.TimeoutError:
                process.kill()
                await process.wait()
            for path in MODEL_DIR.rglob("*"):
                if path.is_file() and path not in before:
                    path.unlink(missing_ok=True)
            download_files_before.pop(payload.request_id, None)
            raise HTTPException(status_code=409, detail="Model download was cancelled.")
        download_processes[payload.request_id] = process
    emit(
        {
            "type": "model-download",
            "requestId": payload.request_id,
            "modelId": model_id,
            "status": "started",
        }
    )
    try:
        communicate_task = asyncio.create_task(process.communicate())
        while not communicate_task.done():
            try:
                await asyncio.wait_for(asyncio.shield(communicate_task), timeout=0.5)
            except asyncio.TimeoutError:
                emit(
                    {
                        "type": "model-download",
                        "requestId": payload.request_id,
                        "modelId": model_id,
                        "status": "progress",
                        "percent": None,
                    }
                )
        output, _ = await communicate_task
        if process.returncode:
            message = output.decode(errors="replace")[-2000:] if output else "Model download failed."
            logger.error("Model download failed: %s", message)
            raise HTTPException(
                status_code=500,
                detail="The model download could not be completed.",
            )
        emit(
            {
                "type": "model-download",
                "requestId": payload.request_id,
                "modelId": model_id,
                "status": "complete",
                "percent": 100,
            }
        )
        return {"modelId": model_id, "installed": True}
    finally:
        download_processes.pop(payload.request_id, None)
        download_files_before.pop(payload.request_id, None)


@app.post("/models/download/{request_id}/cancel")
async def cancel_model_download(request_id: str):
    process = download_processes.get(request_id)
    if not process:
        cancelled_model_downloads.add(request_id)
        return {"cancelled": True}
    if process.returncode is not None:
        return {"cancelled": False}
    known_before = download_files_before.get(request_id, set())
    process.terminate()
    try:
        await asyncio.wait_for(process.wait(), timeout=5)
    except asyncio.TimeoutError:
        process.kill()
        await process.wait()
    for path in MODEL_DIR.rglob("*") if MODEL_DIR.exists() else []:
        if path.is_file() and path not in known_before:
            path.unlink(missing_ok=True)
    emit(
        {
            "type": "model-download",
            "requestId": request_id,
            "status": "cancelled",
        }
    )
    return {"cancelled": True}


@app.delete("/models")
async def clear_models():
    if download_processes or active_jobs:
        raise HTTPException(status_code=409, detail="Cannot clear models while work is active.")
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    for child in MODEL_DIR.iterdir():
        if child.is_dir():
            shutil.rmtree(child)
        else:
            child.unlink()
    return await models_status()


@app.post("/youtube/fetch")
async def fetch_youtube(payload: YouTubeRequest):
    parsed = urllib.parse.urlparse(payload.url.strip())
    host = (parsed.hostname or "").lower()
    allowed_hosts = {"youtube.com", "www.youtube.com", "music.youtube.com", "youtu.be", "m.youtube.com"}
    if parsed.scheme not in {"http", "https"} or host not in allowed_hosts:
        raise HTTPException(status_code=400, detail="Enter a valid YouTube URL.")

    try:
        import yt_dlp

        WORK_DIR.mkdir(parents=True, exist_ok=True)
        fetch_id = uuid.uuid4().hex
        destination = WORK_DIR / "youtube" / fetch_id
        destination.mkdir(parents=True, exist_ok=True)
        template = str(destination / "%(id)s.%(ext)s")
        options = {
            "format": "bestaudio/best",
            "outtmpl": template,
            "noplaylist": True,
            "quiet": True,
            "no_warnings": True,
            "ffmpeg_location": FFMPEG_PATH,
            "postprocessors": [
                {
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": "wav",
                }
            ],
        }
        with yt_dlp.YoutubeDL(options) as ydl:
            info = await asyncio.to_thread(ydl.extract_info, payload.url, download=True)
        audio_path = next(destination.glob("*.wav"), None)
        if audio_path is None:
            raise RuntimeError("yt-dlp completed without producing a WAV file.")
        return {
            "path": str(audio_path),
            "title": info.get("title") or audio_path.stem,
            "durationSeconds": info.get("duration"),
            "thumbnail": info.get("thumbnail"),
            "webpageUrl": info.get("webpage_url"),
        }
    except Exception as error:
        logger.exception("YouTube audio fetch failed")
        raise HTTPException(
            status_code=500,
            detail="We couldn't fetch that YouTube audio. Check the link and try again.",
        ) from error


@app.post("/process")
async def process_request(payload: ProcessRequest):
    if active_jobs:
        raise HTTPException(status_code=409, detail="Another processing job is active.")
    job_id = uuid.uuid4().hex
    cancelled = threading.Event()
    active_jobs[job_id] = cancelled
    try:
        paths = await asyncio.to_thread(process_audio, payload, job_id, cancelled)
        return {"jobId": job_id, "outputs": paths}
    except InterruptedError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    except Exception as error:
        logger.exception("Audio processing failed")
        emit(
            {
                "type": "error",
                "jobId": job_id,
                "message": "Something went wrong while working on this track. Please try again.",
            }
        )
        raise HTTPException(
            status_code=500,
            detail="Something went wrong while working on this track. Please try again.",
        ) from error
    finally:
        active_jobs.pop(job_id, None)
        shutil.rmtree(WORK_DIR / job_id, ignore_errors=True)


@app.post("/process/{job_id}/cancel")
async def cancel_process(job_id: str):
    cancelled = active_jobs.get(job_id)
    if cancelled is None:
        return {"cancelled": False}
    cancelled.set()
    return {"cancelled": True}


def run_worker(model_id: str) -> int:
    if model_id not in MODEL_SPECS:
        print(f"Unknown model: {model_id}", file=sys.stderr)
        return 2
    try:
        return download_worker(model_id)
    except Exception as error:
        print(str(error), file=sys.stderr)
        return 1


def run_server() -> None:
    if not AUTH_TOKEN:
        raise RuntimeError("GANZO_AUTH_TOKEN is required to start the sidecar.")
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    listener.bind(("127.0.0.1", PORT))
    listener.listen(128)
    listener.setblocking(False)
    actual_port = listener.getsockname()[1]
    emit({"type": "ready", "port": actual_port})
    config = uvicorn.Config(app, host="127.0.0.1", port=actual_port, log_level="warning")
    server = uvicorn.Server(config)
    asyncio.run(server.serve(sockets=[listener]))


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--download-model":
        raise SystemExit(run_worker(sys.argv[2]))
    run_server()
