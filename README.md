# Ganzo Audio Separator

Cross-platform desktop application for separating audio stems and preparing
musician-friendly outputs. The desktop client is built with Electron, React,
and Swiper; audio analysis runs in a packaged Python sidecar.

## Development

Requirements: Node.js 24+, npm 10+, Python 3.11 (for the sidecar).

```sh
npm ci
```

Create and activate the virtual environment, then install the sidecar dependencies:

```sh
# macOS / Linux
python3.11 -m venv backend/.venv
source backend/.venv/bin/activate
python -m pip install -r backend/requirements.txt
```

```powershell
# Windows (PowerShell; install Python 3.11 if it is not already available)
py -3.11 -m venv backend\.venv
.\backend\.venv\Scripts\Activate.ps1
python -m pip install -r backend\requirements.txt
```

Then start the application:

```sh
npm run dev
```

## Build

Build and package on the target operating system and architecture (sidecars
are platform-specific). Activate the virtual environment first, then install
the build dependencies and package:

```sh
python -m pip install -r backend/requirements-build.txt
npm run package
```

On Windows, run those two commands in the activated PowerShell environment.
The build script runs PyInstaller through the active Python interpreter, so the
build dependencies must be installed in that environment. Use Python 3.11
(`py -0p` lists installed Python versions); other versions are not the
documented sidecar build environment.

Separated files are saved in a subfolder named after the track inside the
output folder you choose.

AI model weights are downloaded on demand to the application's internal model
cache. They are not included in the installer.

## Project notes

- [Migration plan](./migration-plan.md)
- The experimental drum-to-MIDI feature is intentionally left as a placeholder.
