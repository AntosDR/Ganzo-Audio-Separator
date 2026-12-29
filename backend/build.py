"""Build the platform-specific Python sidecar with PyInstaller."""

from __future__ import annotations

from importlib.util import find_spec
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"
WORK = ROOT / "build"


def main() -> int:
    if find_spec("PyInstaller") is None:
        print(
            f"PyInstaller is not installed for {sys.executable}. Run "
            "`python -m pip install -r backend/requirements-build.txt` "
            "with the same Python interpreter.",
            file=sys.stderr,
        )
        return 1

    DIST.mkdir(exist_ok=True)
    command = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onefile",
        "--name",
        "ganzo-sidecar",
        "--distpath",
        str(DIST),
        "--workpath",
        str(WORK),
        "--specpath",
        str(WORK),
        "--collect-all",
        "audio_separator",
        "--collect-all",
        "faster_whisper",
        "--collect-all",
        "ctranslate2",
        "--collect-all",
        "torch",
        "--collect-all",
        "onnxruntime",
        "--collect-all",
        "librosa",
        "--collect-all",
        "soundfile",
        "--collect-all",
        "fastapi",
        "--collect-all",
        "uvicorn",
        "--collect-all",
        "yt_dlp",
        str(ROOT / "main.py"),
    ]
    return subprocess.run(command, cwd=ROOT.parent, check=False).returncode


if __name__ == "__main__":
    raise SystemExit(main())
