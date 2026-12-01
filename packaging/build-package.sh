#!/usr/bin/env bash
# Builds the app and assembles a shareable folder + zip:
#   dist/dailytracker/       dailytracker.jar, dailytracker.sh, dailytracker.bat, README.txt
#   dist/dailytracker.zip    the same, ready to send
# The recipient unzips it anywhere and runs ./dailytracker.sh start (or dailytracker.bat).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/dist/dailytracker"

(cd "$ROOT/backend" && mvn -q -Pprod clean package)

rm -rf "$ROOT/dist"
mkdir -p "$OUT"
cp "$ROOT/backend/target/dailytracker-backend-1.0.0.jar" "$OUT/dailytracker.jar"
cp "$ROOT/packaging/dailytracker.sh" "$ROOT/packaging/dailytracker.bat" "$ROOT/packaging/README.txt" "$OUT/"
chmod +x "$OUT/dailytracker.sh"
# Windows wants CRLF line endings in .bat and .txt files.
perl -pi -e 's/\r?\n/\r\n/' "$OUT/dailytracker.bat" "$OUT/README.txt"

(cd "$ROOT/dist" && zip -qr dailytracker.zip dailytracker)
echo "Built $ROOT/dist/dailytracker.zip ($(du -h "$ROOT/dist/dailytracker.zip" | cut -f1))"
