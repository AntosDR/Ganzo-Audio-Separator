# Feature Roadmap

The current implementation establishes the Electron/React desktop workflow and
its local Python sidecar.

## In scope

- Local audio files and YouTube audio ingestion.
- Demucs source separation through `python-audio-separator`, including quick
  minus-one modes and six-stem output.
- Click-track generation, lyrics transcription, and WAV/FLAC/MP3 export.
- On-demand model caching, storage reporting, and cancellable downloads.
- Platform-specific PyInstaller sidecar packaging.

## Deferred

- **Drum MIDI Transcription (Experimental):** intentionally unimplemented and
  reserved for later targeted experiments.
- Cross-platform hardware-provider builds and performance tuning require
  validation on each target OS and GPU.
