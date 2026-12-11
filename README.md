# Ganzo Audio Separator

Cross-platform desktop application for separating audio stems and preparing
musician-friendly outputs. The desktop client is built with Electron, React,
and Swiper; audio analysis runs in a packaged Python sidecar.

## Development

Requirements: Node.js 24+, npm 10+, Python 3.11 (for the sidecar).

```sh
npm ci
python -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt
npm run dev
```

On Windows, activate `backend/.venv` and use `python -m pip` to install the
backend requirements.

## Build

Build and package on the target operating system and architecture (sidecars
are platform-specific):

```sh
python -m pip install -r backend/requirements-build.txt
npm run package
```

AI model weights are downloaded on demand to the application's internal model
cache. They are not included in the installer.

## Project notes

- [Migration plan](./migration-plan.md)
- The experimental drum-to-MIDI feature is intentionally left as a placeholder.
