# Sourced by the deploy scripts. Resolves every local directory the job uses, so the
# systemd unit, the sandbox check and the app (src/mastra/lib/config.ts) agree.
# Values come from the shell environment first, then .env, then the defaults below.

PROJECT="$(realpath "$(dirname "${BASH_SOURCE[0]}")/..")"

# Load ACTIVITY_* settings from .env without overriding variables already set in the shell.
if [[ -f "$PROJECT/.env" ]]; then
  while IFS= read -r line || [[ -n $line ]]; do
    [[ $line =~ ^[[:space:]]*(ACTIVITY_[A-Z_]+)=(.*)$ ]] || continue
    name="${BASH_REMATCH[1]}" value="${BASH_REMATCH[2]}"
    value="${value%%[[:space:]]#*}"                    # strip trailing comment
    value="${value%"${value##*[![:space:]]}"}"         # strip trailing space
    value="${value#\"}" value="${value%\"}" value="${value#\'}" value="${value%\'}"
    [[ -z ${!name+x} ]] && export "$name=$value"
  done < "$PROJECT/.env"
fi

expand() { local p="$1"; [[ $p == "~"* ]] && p="$HOME${p:1}"; realpath -m "$p"; }

ORG_DIR="$(expand "${ACTIVITY_ORG_DIR:-$HOME/Documents/org/agent}")"
DATA_DIR="$(expand "${ACTIVITY_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/activity-summary}")"
FIREFOX_DIR="$(expand "${ACTIVITY_FIREFOX_DIR:-$HOME/.mozilla/firefox}")"
CHROME_DIR="$(expand "${ACTIVITY_CHROME_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/google-chrome}")"
CHROMIUM_DIR="$(expand "${ACTIVITY_CHROMIUM_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/chromium}")"
BROWSERS="${ACTIVITY_BROWSERS:-}"

# Is this browser enabled? (ACTIVITY_BROWSERS empty = all)
browser_enabled() { [[ -z $BROWSERS ]] || [[ ",${BROWSERS// /}," == *",$1,"* ]]; }

# History db files for the enabled browsers, one per line.
history_files() {
  local f
  shopt -s nullglob
  if browser_enabled firefox; then for f in "$FIREFOX_DIR"/*/places.sqlite; do echo "$f"; done; fi
  if browser_enabled chrome; then for f in "$CHROME_DIR"/{Default,Profile\ *}/History; do echo "$f"; done; fi
  if browser_enabled chromium; then for f in "$CHROMIUM_DIR"/{Default,Profile\ *}/History; do echo "$f"; done; fi
  shopt -u nullglob
}
