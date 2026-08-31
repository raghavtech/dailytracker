#!/usr/bin/env bash
# Stop the DailyTracker backend started by start.sh.
set -euo pipefail

BACKEND_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PID_FILE="$BACKEND_DIR/app.pid"

if [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
  PID="$(cat "$PID_FILE")"
else
  PID="$(lsof -nP -iTCP:8080 -sTCP:LISTEN -t 2>/dev/null | head -1 || true)"
fi

if [ -z "${PID:-}" ]; then
  echo "Not running."
  rm -f "$PID_FILE"
  exit 0
fi

kill "$PID"
for _ in $(seq 1 15); do
  kill -0 "$PID" 2>/dev/null || { echo "Stopped (pid $PID)."; rm -f "$PID_FILE"; exit 0; }
  sleep 1
done

kill -9 "$PID" 2>/dev/null || true
echo "Force-killed (pid $PID)."
rm -f "$PID_FILE"
