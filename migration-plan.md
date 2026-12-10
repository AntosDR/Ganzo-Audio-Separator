# Project Specification: Ganzo Audio Separator

## 1. Project Overview & Repository Bootstrap
You are tasked with building **Ganzo Audio Separator**, a cross-platform desktop application (Windows, Linux, macOS) built with **Electron, React, and a packaged Python AI sidecar**.

**CRITICAL FIRST STEP — Repository Inheritance:**
1. Clone the base template repository: `https://github.com/AntosDR/ganzo-video-converter.git` into a new project directory named `ganzo-audio-separator`.
2. Inspect the existing project structure, `package.json`, `electron-builder` configuration, IPC bridge (`preload.js` / `main.js`), `ffmpeg-static` integration, and the React + **Swiper** vertical/horizontal navigation architecture.
3. Preserve the exact folder structure, styling conventions, `ffmpeg-static` cross-platform bundling, and Swiper-based multi-level UX paradigm. Strip out video-specific actions (crop, watermark, video trim, cover extraction) and replace them with the audio processing pipeline defined below.

---

## 2. System Architecture

### A. Frontend (Electron + React + Swiper)
* **Navigation Paradigm:** Maintain the signature vertical-levels / horizontal-slides Swiper layout:
  * Moving to the next stage scrolls **vertically downward** to the next level.
  * Within each level, sub-views or configuration steps swipe **horizontally**.
* **IPC Communication:** Electron Main Process manages the lifecycle of the packaged Python sidecar (`child_process.spawn`), passes the `ffmpeg-static` binary path via environment variable (`FFMPEG_PATH`), and streams JSON-formatted progress/log events from Python to the React renderer.

### B. Backend (Packaged Python Sidecar)
* **Runtime & Packaging:** Build a standalone Python service (using **FastAPI + Uvicorn** or structured JSON-RPC over stdio/localhost) compiled via **PyInstaller** (or Nuitka) into a single executable per target OS (`windows`, `linux`, `macos`) and bundled via `electron-builder` `extraResources`.
* **Core Libraries:**
  1. **Source Separation:** `python-audio-separator` (using ONNX Runtime backends: `onnxruntime-directml` on Windows, `onnxruntime-silicon` on macOS, `onnxruntime-gpu` / CPU on Linux) to extract `vocals`, `drums`, `bass`, `guitar`, `piano`, and `other`.
  2. **YouTube Audio Ingestion:** `yt-dlp` (integrated as a Python library or managed binary) paired with `ffmpeg-static` to download `bestaudio` and convert it to a local working WAV file.
  3. **Beat & Click Generation:** `librosa` / `madmom` / `beat_this` running specifically on the isolated `drums` stem to compute both **fixed-BPM grids** (average tempo) and **dynamic beat-tracked clicks**, generating a synthesized `click.wav` and optionally mixing it with target stems via `ffmpeg`.
  4. **Lyrics Transcription:** `faster-whisper` (CTranslate2) running on the isolated `vocals` stem to export plain `.txt` or timestamped `.lrc` lyrics.
  5. **Drum MIDI Transcription (Experimental):** `ADTOF` or onset-based drum-to-MIDI transcription running on the isolated `drums` stem to export `.mid` files.

---

## 3. UI/UX Specification: The 4-Level Swiper Wizard & Modals

### Global / Level 1 Corner Control: Model Storage Manager ("Gear" Icon)
* **Placement:** Top-right corner of the Level 1 viewport, render a subtle **Settings Gear icon**.
* **Behavior:** Clicking the gear opens a clean modal/drawer displaying:
  * The **non-configurable** internal application cache directory where AI models are stored (e.g., `app.getPath('userData')/models`).
  * A list of currently downloaded AI models (separation models, Whisper models, drum transcription weights) and the **exact disk space occupied** by each and in total (formatted in MB/GB).
  * A single prominent **"Free Up Space" ("Fai spazio")** button that deletes all cached model weights from disk and refreshes the storage readout to `0 MB`.

---

### Level 1: Audio Source Input & Inspection
* **Horizontal Slide 1 — Input Selection:**
  * **Option A (Local File):** Drag-and-drop zone / file picker accepting audio files (`.mp3`, `.wav`, `.flac`, `.ogg`, `.m4a`).
  * **Option B (YouTube URL):** Input field to paste a YouTube link with a "Fetch Audio" button (uses `yt-dlp` + `ffmpeg-static` to fetch metadata and audio stream).
* **Horizontal Slide 2 — Track Details:**
  * Displays parsed metadata of the loaded file or fetched YouTube track: Title, Duration, Sample Rate, Bitrate/Codec, Thumbnail/Cover art (if available), and a button to proceed downward to Level 2.

---

### Level 2: Separation Target Selection
Users choose what stems they want to extract from the audio track:
1. **Quick Minus-One Modes (2 Stems):**
   * **Drumless:** `drums` + `no_drums` (rest of the mix).
   * **Guitarless:** `guitar` + `no_guitar`.
   * **Bassless:** `bass` + `no_bass`.
   * **Karaoke / Acapella:** `vocals` + `instrumental`.
2. **Full Multi-Stem Separation:**
   * Extracts individual stems: **Vocals, Drums, Bass, Guitar, Piano, Other**.

---

### Level 3: Musician Tools & Post-Processing Options
Options dynamically enable/highlight based on available stems (or automatically trigger extracting the required auxiliary stem like `drums` or `vocals` if needed):
1. **Click / Metronome Generator (Requires `drums` stem):**
   * Toggle: `Off` / `On`.
   * Mode: **Fixed BPM** (calculates median/average BPM from `drums` stem and builds a strict mathematical grid) vs. **Dynamic / Groove** (follows beat tracking on `drums` stem) vs. **Probabilistic Beat Tracking**.
   * Output Routing: **Export as separate `click` track** OR **Mix click directly into the target stem(s)** (using `ffmpeg`).
2. **Lyrics Extraction (Requires `vocals` stem):**
   * Toggle: `Off` / `On`.
   * Format: **Plain Text (`.txt`)** vs. **Synchronized Lyrics (`.lrc`)**.
   * Language: `Auto-detect` (default) or selectable common languages.
3. **Drum Sheet / MIDI Transcription — Experimental (Requires `drums` stem):**
   * Toggle: `Off` / `On` (generates a `.mid` file from the isolated drum track).

---

### Level 4: Execution, Performance & Output
* **Output Configuration:**
  * Output folder picker button + path display.
  * Export audio format selector (`WAV 24-bit`, `FLAC`, `MP3 320kbps`).
* **Performance & Quality Profile:**
  * **Hardware Acceleration Toggle:** `Use GPU Acceleration` (enables DirectML/CUDA/CoreML for ONNX & CUDA for `faster-whisper`, with graceful fallback to CPU).
  * **Execution Mode:**
    * **Fast Mode:** Uses single-pass `htdemucs_6s` for separation and `faster-whisper` (`small`) for lyrics.
    * **High-Precision Mode:** Uses a 2-pass cascade (`Mel-Band RoFormer` for clean vocal/instrumental split + `htdemucs_6s` for instruments) and `faster-whisper` (`large-v3-turbo`) for lyrics.
* **Execution Controls & Progress:**
  * Prominent **START** button.
  * Multi-stage progress bar and status log showing current step (e.g., `[1/4] Preparing audio`, `[2/4] Separating stems`, `[3/4] Generating click & lyrics`, `[4/4] Exporting files`) and an **"Open Output Folder"** button upon completion.

---

## 4. On-Demand Model Download Modal (Critical UX Requirement)
Do **NOT** bundle multi-gigabyte AI model weights inside the installer. Instead:
1. **Pre-Flight Model Check:** Whenever the user selects an option or combination of options (across Levels 2, 3, and 4) that requires an AI model not yet present in the fixed internal model cache directory:
   * Immediately present a **blocking Modal Dialog** informing the user that a required AI tool/model must be downloaded for first-time use (displaying the model name and approximate size).
2. **Download Progress & Cancellation:**
   * Start downloading the model into the fixed `userData/models` directory.
   * Display a **determinate progress bar (`0% - 100%`)** whenever HTTP `Content-Length` / stream progress is available, or a smooth **indeterminate progress bar** if the server/library does not expose total byte size.
   * Include a clear **"Cancel"** button inside the modal that aborts the HTTP stream/download process cleanly, deletes any partial `.tmp` files, closes the modal, and reverts the selected option cleanly without crashing or leaving corrupted weights.

---

## 5. Step-by-Step Implementation Plan
Execute the build in the following sequence:
1. **Clone & Audit:** Clone `https://github.com/AntosDR/ganzo-video-converter.git`, install Node dependencies, and verify the Electron + React + Swiper build runs cleanly.
2. **Model Registry & Storage Manager:** Implement the Electron Main Process module that manages the fixed `userData/models` folder, checks installed weights, calculates disk usage (for the Level 1 Gear Modal), handles "Free Up Space", and executes cancellable downloads with progress IPC events.
3. **Python Sidecar Setup:** Create the `backend/` Python project with `python-audio-separator`, `yt-dlp`, `librosa`/`madmom`, `faster-whisper`, and MIDI transcription, exposing clean endpoints/events for:
   * `GET /models/status` & `POST /models/download` (with cancellation support)
   * `POST /youtube/fetch`
   * `POST /process` (full pipeline with step-by-step progress streaming)
4. **Frontend 4-Level Swiper UI:** Adapt the React/Swiper views to implement Levels 1 through 4, the Level 1 Gear Modal, and the On-Demand Model Download Modal.
5. **Packaging & Cross-Platform Build:** Configure PyInstaller build scripts and update `electron-builder` configuration to bundle the compiled Python sidecar alongside `ffmpeg-static` for Windows, Linux, and macOS.