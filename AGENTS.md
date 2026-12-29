# Agent Instructions

## Project

Ganzo Audio Separator is a cross-platform Electron desktop application with a
React/Swiper renderer and a Python AI sidecar.

## Architecture

- Keep context isolation, renderer sandboxing, and strict IPC sender validation.
- Keep filesystem access and child-process management in Electron's main
  process. Expose only narrow, typed operations through `src/main/preload.ts`.
- The Python sidecar binds only to loopback, uses a per-launch bearer token, and
  stores model weights in Electron's fixed `userData/models` directory.
- Keep runtime model weights out of the installer. MIDI transcription is
  intentionally a placeholder.
- Keep `package.json` and `package-lock.json` synchronized. Do not configure
  release publishing without explicit authorization.
- Put product documentation in `docs/`.
- Keep all user-facing copy, including labels, statuses, progress messages, and
  error messages, in English.

## Validation

- `npm exec tsc -- --noEmit`
- `npm run test:unit`
- `npm run test:e2e`
- `npm run build`
- `python -m py_compile backend/main.py backend/build.py`
