#!/usr/bin/env bash
# Start the DailyTracker backend (serves API + Angular SPA on :8080).
#
# All storage paths are pinned to absolute locations derived from this script's
# own directory, so the app opens the real database no matter which directory
# you launch it from. Running `java -jar` directly from backend/target instead
# makes the relative ./data paths resolve there and silently creates an empty
# database, which looks like "nobody can log in".
set -euo pipefail

BACKEND_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA_DIR="$BACKEND_DIR/data"
JAR="$BACKEND_DIR/target/dailytracker-backend-1.0.0.jar"
LOG="$BACKEND_DIR/app.log"

export DT_DB_PATH="$DATA_DIR/dailytracker.db"
export DT_FILES_PATH="$DATA_DIR/files"
export DT_PICTURES_PATH="$DATA_DIR/pictures"
export DT_AVATARS_PATH="$DATA_DIR/avatars"
export DT_VIDEOS_PATH="$DATA_DIR/videos"
export DT_TTS_DIR="$DATA_DIR/tts"

# HTTPS on :8443 so voice (mic, speech recognition) works from other computers too —
# browsers only allow it on secure pages or localhost. A self-signed certificate is
# created once, covering localhost, this machine's name and its current LAN addresses;
# delete data/tls to regenerate it (e.g. after the machine's IP changes).
TLS_DIR="$DATA_DIR/tls"
export DT_KEYSTORE="$TLS_DIR/keystore.p12"
if [ ! -f "$DT_KEYSTORE" ] && command -v keytool >/dev/null 2>&1; then
  mkdir -p "$TLS_DIR"
  openssl rand -hex 16 > "$TLS_DIR/keystore.pass"
  chmod 600 "$TLS_DIR/keystore.pass"
  SAN="dns:localhost,ip:127.0.0.1,dns:$(hostname)"
  for ip in $(ifconfig 2>/dev/null | awk '/inet / && $2 != "127.0.0.1" { print $2 }'); do SAN="$SAN,ip:$ip"; done
  keytool -genkeypair -alias dailytracker -keyalg RSA -keysize 2048 -validity 3650 \
    -dname "CN=DailyTracker" -ext "san=$SAN" -storetype PKCS12 \
    -keystore "$DT_KEYSTORE" -storepass "$(cat "$TLS_DIR/keystore.pass")" >/dev/null 2>&1 \
    && echo "Created a self-signed HTTPS certificate for: $SAN"
fi
[ -f "$TLS_DIR/keystore.pass" ] && export DT_KEYSTORE_PASSWORD="$(cat "$TLS_DIR/keystore.pass")"

if [ ! -f "$JAR" ]; then
  echo "Jar not found: $JAR" >&2
  echo "Build it first:  cd $BACKEND_DIR && mvn -Pprod clean package" >&2
  exit 1
fi

if [ ! -f "$DT_DB_PATH" ]; then
  echo "WARNING: no database at $DT_DB_PATH — a new empty one will be created" >&2
fi

if lsof -nP -iTCP:8080 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port 8080 is already in use. Stop it first:  $BACKEND_DIR/stop.sh" >&2
  exit 1
fi

nohup java -jar "$JAR" > "$LOG" 2>&1 &
PID=$!
echo "$PID" > "$BACKEND_DIR/app.pid"
echo "DailyTracker starting (pid $PID), logging to $LOG"

for _ in $(seq 1 40); do
  if curl -fsS -o /dev/null http://localhost:8080/ 2>/dev/null; then
    echo "Ready: http://localhost:8080"
    if [ -f "$DT_KEYSTORE" ]; then
      for ip in $(ifconfig 2>/dev/null | awk '/inet / && $2 != "127.0.0.1" { print $2 }'); do
        echo "  From other computers (voice works here): https://$ip:8443"
      done
    fi
    exit 0
  fi
  if ! kill -0 "$PID" 2>/dev/null; then
    echo "Process died during startup; last lines of $LOG:" >&2
    tail -20 "$LOG" >&2
    exit 1
  fi
  sleep 1
done

echo "Still not responding after 40s; check $LOG" >&2
exit 1
