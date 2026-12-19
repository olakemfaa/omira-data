#!/bin/sh
# Starts OMIRA DATA inside Docker. The Brain uses Claude (key in Admin, Connections).
# The speech model for call recordings is fetched in the background the first time, so the app opens at once;
# transcripts start working when the download finishes. SPEECH_MODEL=off skips it.
set -eu
echo "Starting OMIRA DATA at $(date -u +%H:%M:%S)"
mkdir -p /data/models /data/logs
# Records moved from Windows arrive writable by everyone. Only this app's user may change them.
# Going through every file on each start kept the site down for minutes after a deploy, so it now runs
# in the background and only touches files that are still writable by others.
( find /data -xdev ! -type l -perm /022 -exec chmod go-w {} + 2>/dev/null || true ) &

fetch() { # url, file
  [ -s "$2" ] && return 0
  echo "Downloading $(basename "$2")"
  if curl -fL --retry 5 --retry-delay 10 -C - -o "$2.part" "$1"; then mv "$2.part" "$2"; echo "Ready: $(basename "$2")"
  else echo "Could not download $(basename "$2"). It will be tried again at the next start."; fi
}

if [ "${SPEECH_MODEL:-on}" != "off" ]; then
  (
    HF=https://huggingface.co
    fetch "$HF/ggerganov/whisper.cpp/resolve/main/$(basename "$WHISPER_MODEL")" "$WHISPER_MODEL"
  ) >> /data/logs/models.log 2>&1 &
fi

exec node server/main.ts
