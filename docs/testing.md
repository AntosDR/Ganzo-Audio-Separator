# Testing

Run unit tests with `npm run test:unit`. Run the full suite with `npm test`,
which also builds the app and runs the Electron E2E tests.

`npm run test:e2e` prepares the real-model tests before launching Playwright.
It reuses the app's model cache when present; otherwise, it downloads only the
required Demucs htdemucs and Whisper small models to a persistent cache outside
the repository. The first run needs internet access and approximately 600 MB of
free disk space. Later runs reuse the cached files. Model downloads use the
FFmpeg binary bundled with the app, so a system FFmpeg installation is not
required.

Set `GANZO_E2E_MODEL_DIR` to use a different persistent model cache. Set
`GANZO_E2E_PYTHON` to select the Python interpreter used for downloads; by
default the script uses `backend/.venv` when available, then `PYTHON` or the
system Python.

The real-model tests use the MP3 fixtures in `e2e/support/`, may take several
minutes, and use GPU acceleration when available with CPU fallback. Models are
hard-linked into each temporary Electron profile when possible, with copying as
a fallback, so the source cache is not modified.
