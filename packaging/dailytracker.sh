#!/usr/bin/env bash
# DailyTracker — start/stop script for macOS and Linux.
#
#   ./dailytracker.sh start     start in the background (default)
#   ./dailytracker.sh stop      stop it
#   ./dailytracker.sh restart   stop, then start
#   ./dailytracker.sh status    is it running?
#
# Everything lives next to this script: the jar, and a "data" folder holding the
# database and your uploads. Copy the whole folder anywhere and run it from there.
# Needs Java 17 or newer. Set PORT to use a port other than 8080.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
JAR="$HERE/dailytracker.jar"
DATA="$HERE/data"
PID_FILE="$DATA/app.pid"
LOG="$DATA/app.log"
PORT="${PORT:-8080}"

java_cmd() {
  if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/java" ]; then echo "$JAVA_HOME/bin/java"
  elif command -v java >/dev/null 2>&1; then echo java
  else echo ""; fi
}

running_pid() {
  [ -f "$PID_FILE" ] || return 1
  local pid; pid="$(cat "$PID_FILE" 2>/dev/null)"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && echo "$pid" && return 0
  rm -f "$PID_FILE"; return 1
}

start() {
  if pid="$(running_pid)"; then
    echo "DailyTracker is already running (pid $pid): http://localhost:$PORT"; return 0
  fi
  [ -f "$JAR" ] || { echo "Can't find $JAR — keep this script in the same folder as dailytracker.jar." >&2; exit 1; }

  local java; java="$(java_cmd)"
  if [ -z "$java" ]; then
    echo "Java is not installed. Install Java 17 or newer, e.g. from https://adoptium.net, then run this again." >&2
    exit 1
  fi
  local ver; ver="$("$java" -version 2>&1 | awk -F'"' '/version/ {print $2}' | cut -d. -f1)"
  [ "$ver" = "1" ] && ver=8   # "1.8.x" means Java 8
  if [ -n "$ver" ] && [ "$ver" -lt 17 ] 2>/dev/null; then
    echo "Java $ver found, but DailyTracker needs Java 17 or newer (https://adoptium.net)." >&2
    exit 1
  fi

  if curl -fsS -o /dev/null "http://localhost:$PORT/" 2>/dev/null; then
    echo "Something else is already using port $PORT. Run with another port, e.g.:  PORT=8090 $0 start" >&2
    exit 1
  fi

  mkdir -p "$DATA"
  export DT_DB_PATH="$DATA/dailytracker.db"
  export DT_FILES_PATH="$DATA/files"
  export DT_PICTURES_PATH="$DATA/pictures"
  export DT_AVATARS_PATH="$DATA/avatars"
  export DT_VIDEOS_PATH="$DATA/videos"
  export DT_ADMIN_USERNAME="${DT_ADMIN_USERNAME:-}"   # the first account to sign up becomes admin
  # ffmpeg is optional: it converts videos browsers can't play (AVI, some MOV…) to MP4.
  if command -v ffmpeg >/dev/null 2>&1; then export FFMPEG_PATH="$(command -v ffmpeg)"; fi
  if command -v ffprobe >/dev/null 2>&1; then export FFPROBE_PATH="$(command -v ffprobe)"; fi

  echo "Starting DailyTracker…"
  nohup "$java" -jar "$JAR" --server.port="$PORT" > "$LOG" 2>&1 &
  local pid=$!
  echo "$pid" > "$PID_FILE"

  for _ in $(seq 1 60); do
    if curl -fsS -o /dev/null "http://localhost:$PORT/" 2>/dev/null; then
      echo "Ready: http://localhost:$PORT"
      echo "First time? Click Sign up — the first account becomes the admin."
      return 0
    fi
    if ! kill -0 "$pid" 2>/dev/null; then
      rm -f "$PID_FILE"
      echo "DailyTracker stopped during startup. Last lines of $LOG:" >&2
      tail -20 "$LOG" >&2
      exit 1
    fi
    sleep 1
  done
  echo "Still starting after 60 seconds — check $LOG" >&2
}

stop() {
  local pid
  if ! pid="$(running_pid)"; then echo "DailyTracker is not running."; return 0; fi
  echo "Stopping DailyTracker (pid $pid)…"
  kill "$pid" 2>/dev/null || true
  for _ in $(seq 1 20); do
    kill -0 "$pid" 2>/dev/null || { rm -f "$PID_FILE"; echo "Stopped."; return 0; }
    sleep 1
  done
  kill -9 "$pid" 2>/dev/null || true
  rm -f "$PID_FILE"
  echo "Stopped (forced)."
}

status() {
  if pid="$(running_pid)"; then echo "Running (pid $pid): http://localhost:$PORT"
  else echo "Not running."; fi
}

case "${1:-start}" in
  start)   start ;;
  stop)    stop ;;
  restart) stop; start ;;
  status)  status ;;
  *) echo "Usage: $0 {start|stop|restart|status}" >&2; exit 2 ;;
esac
