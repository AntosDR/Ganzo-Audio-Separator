from __future__ import annotations

import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf


class Separator:
    def __init__(self, model_file_dir: str, output_dir: str, **_options):
        self.model_file_dir = Path(model_file_dir)
        self.output_dir = Path(output_dir)
        self.progress_passes = 1

    def load_model(self, model_filename: str) -> None:
        if not (self.model_file_dir / model_filename).is_file():
            raise FileNotFoundError(model_filename)
        self.progress_passes = 2 if model_filename == "htdemucs_6s.yaml" else 1

    def separate(self, audio_file_path: str) -> list[str]:
        audio, sample_rate = sf.read(
            audio_file_path,
            always_2d=True,
            dtype="float32",
        )
        stem_name = f"{Path(audio_file_path).stem}_(Drums)_htdemucs.wav"
        sf.write(
            self.output_dir / stem_name,
            np.asarray(audio * 0.5, dtype=np.float32),
            sample_rate,
            subtype="PCM_16",
        )
        for _ in range(self.progress_passes):
            for percent in (0, 20, 50, 80, 100):
                sys.stderr.write(f"\r{percent}%|{'#' * (percent // 10)}\n")
                sys.stderr.flush()
                time.sleep(0.15)
        return [stem_name]
