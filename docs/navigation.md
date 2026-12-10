# Application Navigation

Ganzo Audio Separator keeps the template's vertical-stage and horizontal-input
Swiper navigation. Forward navigation is gated on the selections required by
the current stage.

1. **Source** — choose a local audio file or fetch audio from YouTube, then
   review its metadata. The gear button opens the model storage manager.
2. **Separation** — choose Drumless, Guitarless, Bassless, Karaoke/Acapella, or
   full multi-stem output. A required model is downloaded before the selection
   is committed.
3. **Musician tools** — optionally generate a click track or transcribe lyrics.
   The experimental drum-to-MIDI feature remains an empty placeholder.
4. **Export** — select quality profile, output format, acceleration preference,
   and destination, then run the processing pipeline and open its results.

The renderer accesses files and the Python sidecar only through the isolated
preload API. The Electron main process validates renderer requests and forwards
progress events from the local sidecar.
