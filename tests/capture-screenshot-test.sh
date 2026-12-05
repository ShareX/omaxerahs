#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
CAPTURE="$ROOT/capture-screenshot"
chmod +x "$CAPTURE"

pass() { echo "ok - $1"; }
fail() { echo "not ok - $1" >&2; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# 1. Usage validation rejects invalid modes.
set +e
"$CAPTURE" slurp >/dev/null 2>&1
code=$?
set -e
[[ "$code" -eq 2 ]] || fail "invalid mode should exit 2, got $code"
pass "invalid mode exits 2"

# 2. Host-mode omasnap success writes PNG and prints absolute path.
FAKE_BIN="$TMP/bin-host"
OUT_DIR="$TMP/shots-host"
mkdir -p "$FAKE_BIN" "$OUT_DIR"
cat > "$FAKE_BIN/omasnap" <<'SH'
#!/usr/bin/env bash
if [[ "${1:-}" == "--host-capabilities" ]]; then
  printf '{"schemaVersion":1,"ok":true,"hostMode":1,"version":"1.22.0"}\n'
  exit 0
fi
out=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --output) out="$2"; shift 2 ;;
    *) shift ;;
  esac
done
printf '\x89PNG\r\n\x1a\nfake' > "$out"
printf '{"schemaVersion":1,"status":"ok","path":"%s"}\n' "$out"
exit 0
SH
chmod +x "$FAKE_BIN/omasnap"

captured="$(OMASNAP_SCREENSHOT_DIR="$OUT_DIR" XERAHS_OMASNAP_PATH="$FAKE_BIN/omasnap" "$CAPTURE" smart)"
[[ "$captured" == "$OUT_DIR"/screenshot-*.png ]] || fail "expected PNG path in $OUT_DIR, got: $captured"
[[ -s "$captured" ]] || fail "captured file missing or empty: $captured"
pass "host-mode omasnap capture prints saved PNG path"

# 3. Host-mode omasnap cancel (exit 3) exits 0 with empty stdout.
cat > "$FAKE_BIN/omasnap-cancel" <<'SH'
#!/usr/bin/env bash
if [[ "${1:-}" == "--host-capabilities" ]]; then
  printf '{"schemaVersion":1,"ok":true,"hostMode":1,"version":"1.22.0"}\n'
  exit 0
fi
printf '{"schemaVersion":1,"status":"cancelled"}\n'
exit 3
SH
chmod +x "$FAKE_BIN/omasnap-cancel"

cancelled="$(OMASNAP_SCREENSHOT_DIR="$OUT_DIR" XERAHS_OMASNAP_PATH="$FAKE_BIN/omasnap-cancel" "$CAPTURE" region)"
[[ -z "$cancelled" ]] || fail "cancel should produce empty stdout, got: $cancelled"
pass "host-mode omasnap cancel exits 0 with empty stdout"

# 4. Stock omasnap without --host-capabilities falls back to omarchy-capture-region + grim.
FAKE_FALLBACK="$TMP/bin-fallback"
OUT_FALLBACK="$TMP/shots-fallback"
mkdir -p "$FAKE_FALLBACK" "$OUT_FALLBACK"
cat > "$FAKE_FALLBACK/omasnap" <<'SH'
#!/usr/bin/env bash
echo "omasnap: Unknown option 'host-capabilities'." >&2
exit 1
SH
cat > "$FAKE_FALLBACK/omarchy-capture-region" <<'SH'
#!/usr/bin/env bash
echo ""
echo "10,20 300x200"
SH
cat > "$FAKE_FALLBACK/grim" <<'SH'
#!/usr/bin/env bash
# grim -g "<sel>" "<path>"
out="${!#}"
printf '\x89PNG\r\n\x1a\ngrim' > "$out"
SH
chmod +x "$FAKE_FALLBACK/omasnap" "$FAKE_FALLBACK/omarchy-capture-region" "$FAKE_FALLBACK/grim"

captured_grim="$(PATH="$FAKE_FALLBACK:/usr/bin:/bin" XERAHS_OMASNAP_PATH="$FAKE_FALLBACK/omasnap" OMARCHY_SCREENSHOT_DIR="$OUT_FALLBACK" "$CAPTURE" fullscreen)"
[[ "$captured_grim" == "$OUT_FALLBACK"/screenshot-*.png ]] || fail "expected grim fallback path, got: $captured_grim"
[[ -s "$captured_grim" ]] || fail "grim fallback file missing or empty: $captured_grim"
pass "falls back to omarchy-capture-region + grim when host-mode omasnap is absent"

# 5. grim fallback cancel (empty selection) exits 0 with empty stdout.
cat > "$FAKE_FALLBACK/omarchy-capture-region" <<'SH'
#!/usr/bin/env bash
echo ""
exit 1
SH
chmod +x "$FAKE_FALLBACK/omarchy-capture-region"

cancelled_grim="$(PATH="$FAKE_FALLBACK:/usr/bin:/bin" OMAXERAHS_FORCE_GRIM=1 OMARCHY_SCREENSHOT_DIR="$OUT_FALLBACK" "$CAPTURE" smart)"
[[ -z "$cancelled_grim" ]] || fail "grim cancel should produce empty stdout, got: $cancelled_grim"
pass "grim fallback cancel exits 0 with empty stdout"

# 6. user-dirs.dirs is parsed safely without shell execution.
FAKE_HOME="$TMP/home"
MARKER="$TMP/pwned"
mkdir -p "$FAKE_HOME/.config"
cat > "$FAKE_HOME/.config/user-dirs.dirs" <<EOF
XDG_PICTURES_DIR="\$HOME/MyPics"
\$(touch "$MARKER")
EOF
userdir_out="$(HOME="$FAKE_HOME" XDG_CONFIG_HOME="$FAKE_HOME/.config" XDG_PICTURES_DIR="" OMASNAP_SCREENSHOT_DIR="" OMARCHY_SCREENSHOT_DIR="" XERAHS_OMASNAP_PATH="$FAKE_BIN/omasnap" "$CAPTURE" windows)"
[[ ! -e "$MARKER" ]] || fail "user-dirs.dirs must never be executed"
[[ "$userdir_out" == "$FAKE_HOME/MyPics/Screenshots/"screenshot-*.png ]] || fail "expected user-dirs dir, got: $userdir_out"
pass "user-dirs.dirs is parsed safely without shell execution"

# 7. Concurrent captures in the same second never share or replace a file.
FAKE_RACE="$TMP/bin-race"
OUT_RACE="$TMP/shots-race"
mkdir -p "$FAKE_RACE" "$OUT_RACE"
cat > "$FAKE_RACE/omasnap" <<'SH'
#!/usr/bin/env bash
if [[ "${1:-}" == "--host-capabilities" ]]; then
  printf '{"ok":true,"hostMode":1}\n'
  exit 0
fi
out=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --output) out="$2"; shift 2 ;;
    *) shift ;;
  esac
done
[[ "$(stat -c %a "$(dirname "$out")")" == 700 ]] || exit 9
sleep 0.3
printf '%s' "$$" > "$out"
printf '{"status":"ok"}\n'
SH
chmod +x "$FAKE_RACE/omasnap"

for run in 1 2 3 4; do
  OMASNAP_SCREENSHOT_DIR="$OUT_RACE" XERAHS_OMASNAP_PATH="$FAKE_RACE/omasnap" "$CAPTURE" smart > "$TMP/race-$run" &
done
wait
[[ "$(cat "$TMP"/race-[1-4] | sort -u | wc -l)" -eq 4 ]] || fail "concurrent captures did not get 4 distinct paths"
[[ "$(for f in "$OUT_RACE"/screenshot-*.png; do cat "$f"; echo; done | sort -u | wc -l)" -eq 4 ]] || fail "a capture was overwritten"
[[ -z "$(find "$OUT_RACE" -name '.omaxerahs-capture-*')" ]] || fail "staging folder left behind"
pass "concurrent captures keep every file"

echo "ok - capture-screenshot tests"
