#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
RECENT="$ROOT/recent-screenshots"

pass() { echo "ok - $1"; }
fail() { echo "not ok - $1" >&2; exit 1; }

TMP="$(realpath "$(mktemp -d)")"
trap 'rm -rf "$TMP"' EXIT

export HOME="$TMP/home"
unset XDG_STATE_HOME XDG_DATA_HOME XDG_CONFIG_HOME XDG_PICTURES_DIR XDG_DOCUMENTS_DIR
unset OMASNAP_SCREENSHOT_DIR OMARCHY_SCREENSHOT_DIR
export PATH="$TMP/bin:/usr/bin:/bin"

SHOTS="$HOME/Pictures/Screenshots"
XERAHS_DB="$HOME/.local/state/xerahs/History/History.db"
SHAREX_DB="$HOME/Documents/ShareX/History.db"
mkdir -p "$TMP/bin" "$SHOTS/2026-12" "$SHOTS/.hidden" "$(dirname "$XERAHS_DB")" "$(dirname "$SHAREX_DB")"

shot() { printf '\x89PNG\r\n\x1a\nfake' > "$1"; touch -d "$2" "$1"; }
shot "$SHOTS/2026-12/old.png" "2026-12-01 10:00"
shot "$SHOTS/2026-12/xerahs_a.png" "2026-12-02 10:00"
shot "$SHOTS/2026-12/sharex it's.png" "2026-12-03 10:00"
shot "$SHOTS/screenshot-2026-12-04_10-00-00.png" "2026-12-04 10:00"
shot "$SHOTS/.hidden/hidden.png" "2026-12-09 10:00"
shot "$SHOTS/notes.txt" "2026-12-09 10:00"
: > "$SHOTS/empty.png"
shot "$TMP/outside.png" "2026-12-09 10:00"
ln -s "$TMP/outside.png" "$SHOTS/link.png"
printf '<svg xmlns="http://www.w3.org/2000/svg"/>' > "$SHOTS/vector.png"
printf '%%PDF-1.7' > "$SHOTS/document.jpg"
touch -d "2026-12-09 10:00" "$SHOTS/vector.png" "$SHOTS/document.jpg"

python3 -I - "$XERAHS_DB" "$SHAREX_DB" "$SHOTS" <<'PY'
import sqlite3, sys
xerahs, sharex, shots = sys.argv[1:]
def write(path, rows):
    db = sqlite3.connect(path)
    db.execute("CREATE TABLE History (FilePath TEXT, DateTime TEXT, URL TEXT, ShortenedURL TEXT)")
    db.executemany("INSERT INTO History VALUES (?, ?, ?, ?)", rows)
    db.commit()
    db.close()
write(xerahs, [(shots + "/2026-12/xerahs_a.png", "2026-12-02T10:00:00", "https://x.invalid/a.png", ""),
               (shots + "/screenshot-2026-12-04_10-00-00.png", "2026-12-04T10:00:00", "javascript:alert(1)", None)])
write(sharex, [(shots + "/2026-12/sharex it's.png", "2026-12-03T10:00:00", "https://s.invalid/long.png", "https://s.invalid/s")])
PY

summary() {
  "$RECENT" list | python3 -I -c 'import json,os,sys
for i in json.load(sys.stdin)["items"]:
    print(os.path.basename(i["path"]), i["app"] or "-", i["url"] or "-", sep="|")'
}

expected="screenshot-2026-12-04_10-00-00.png|XerahS|-
sharex it's.png|ShareX|https://s.invalid/s
xerahs_a.png|XerahS|https://x.invalid/a.png"
actual="$(summary)"
[[ "$actual" == "$expected" ]] || fail "merged list was: $actual"
pass "newest three from both histories, newest first, unsafe URL dropped"

printf 'not a database' > "$SHAREX_DB"
[[ "$(summary)" == *"sharex it's.png|-|-"* ]] || fail "broken database should only lose its URLs"
pass "broken history database keeps the files listed"

cat > "$TMP/bin/wl-copy" <<SH2
#!/usr/bin/env bash
printf '%s|' "\$@" > "$TMP/wl-copy.log"
cat >> "$TMP/wl-copy.log"
SH2
chmod +x "$TMP/bin/wl-copy"
"$RECENT" copy-image "$SHOTS/2026-12/xerahs_a.png"
cmp -s "$TMP/wl-copy.log" <(printf -- '--type|image/png|'; cat "$SHOTS/2026-12/xerahs_a.png") || fail "copy-image did not feed wl-copy"
pass "copy-image pipes the file to wl-copy"

for bad in "$SHOTS/vector.png" "$SHOTS/document.jpg" "$TMP/outside.png" "$SHOTS/link.png" "$SHOTS/notes.txt" "$SHOTS/../Screenshots/2026-12/old.png" "relative.png"; do
  if "$RECENT" copy-image "$bad" >/dev/null 2>&1; then fail "copy-image accepted $bad"; fi
done
pass "actions reject wrong content and files outside the screenshot folders"

cat > "$TMP/bin/gdbus" <<SH3
#!/usr/bin/env bash
printf '%s\n' "\$@" > "$TMP/gdbus.log"
SH3
chmod +x "$TMP/bin/gdbus"
"$RECENT" show "$SHOTS/2026-12/sharex it's.png"
grep -qxF "['file://$SHOTS/2026-12/sharex%20it%27s.png']" "$TMP/gdbus.log" || fail "show passed an unencoded URI"
pass "show percent-encodes the file URI"

mkdir -p "$HOME/.config/xerahs" "$TMP/custom"
shot "$TMP/custom/custom.png" "2026-12-08 10:00"
printf '{"UseCustomScreenshotsPath":true,"CustomScreenshotsPath":"%s"}' "$TMP/custom" > "$HOME/.config/xerahs/ApplicationConfig.json"
[[ "$(summary | head -n1)" == "custom.png|-|-" ]] || fail "custom screenshot folder was not listed"
pass "custom screenshot folder is listed"
