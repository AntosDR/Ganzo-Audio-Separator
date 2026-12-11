# Testing

Run the fast end-to-end suite with `npm run test:e2e`. Real-model tests use the
MP3 fixtures in `e2e/support/` and run only when the model cache is available.
Point `GANZO_E2E_MODEL_DIR` at a cache containing `htdemucs.yaml`,
`955717e8-8726e21a.th`, and (for lyric transcription) the
`whisper/small/` model files:

```sh
GANZO_E2E_MODEL_DIR="$HOME/.config/ganzo-audio-separator/models" npm run test:e2e
```

These tests use GPU acceleration when available, including the CPU fallback,
and may take several minutes. They link model files into a temporary Electron
profile and do not download or modify the original cache.
