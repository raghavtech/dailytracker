#!/usr/bin/env bash
# Installs the on-device neural voice (Kokoro, Apache-2.0) and talking avatars used by
# the Second Brain to speak. Everything lands in backend/data/tts — delete that folder to uninstall.
set -euo pipefail

BACKEND_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TTS_DIR="${DT_TTS_DIR:-$BACKEND_DIR/data/tts}"
PYTHON="${PYTHON:-$(command -v python3.12 || command -v python3)}"
RELEASE="https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"

mkdir -p "$TTS_DIR"
echo "Creating Python environment in $TTS_DIR/venv (using $PYTHON)"
"$PYTHON" -m venv "$TTS_DIR/venv"
"$TTS_DIR/venv/bin/pip" install --quiet --upgrade pip
"$TTS_DIR/venv/bin/pip" install --quiet "kokoro-onnx==0.6.1" soundfile

for f in kokoro-v1.0.onnx voices-v1.0.bin; do
  if [ ! -s "$TTS_DIR/$f" ]; then
    echo "Downloading $f"
    curl -fL --progress-bar -o "$TTS_DIR/$f.part" "$RELEASE/$f"
    mv "$TTS_DIR/$f.part" "$TTS_DIR/$f"
  fi
done

# Talking-head avatars from the TalkingHead project (free for non-commercial use:
# avaturn.glb by Avaturn, avatarsdk.glb by Avatar SDK).
AVATARS="https://raw.githubusercontent.com/met4citizen/TalkingHead/eed58d198076a7e1e825f804802921c4d3804d46/avatars"
mkdir -p "$TTS_DIR/avatars"
for f in avaturn.glb avatarsdk.glb; do
  if [ ! -s "$TTS_DIR/avatars/$f" ]; then
    echo "Downloading avatar $f"
    curl -fL --progress-bar -o "$TTS_DIR/avatars/$f.part" "$AVATARS/$f"
    mv "$TTS_DIR/avatars/$f.part" "$TTS_DIR/avatars/$f"
  fi
done

cp "$BACKEND_DIR/src/main/resources/tts/kokoro_server.py" "$TTS_DIR/kokoro_server.py"
echo "Done. Restart the backend; the brain will speak with the natural voice."
