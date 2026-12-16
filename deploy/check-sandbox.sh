#!/usr/bin/env bash
# Runs probes inside the same sandbox as the service and reports what is reachable.
# Re-run after changing deploy/install-systemd.sh or adding data sources.
set -euo pipefail
cd "$(dirname "$0")/.."
source deploy/env.sh
FF="$(dirname "$(compgen -G "$FIREFOX_DIR/*/places.sqlite" | head -1)")"

mapfile -t props < <(deploy/install-systemd.sh --print | sed -n '/^\[Service\]/,$p' |
  grep -E '^[A-Z][A-Za-z]+=' | grep -vE '^(Type|ExecStart|Nice)=')
args=(); for p in "${props[@]}"; do args+=(-p "$p"); done

systemd-run --user --quiet --pipe --wait --collect -E ORG_DIR="$ORG_DIR" -E DATA_DIR="$DATA_DIR" -E FF="$FF" -E CHROME_DIR="$CHROME_DIR" "${args[@]}" /bin/bash -s <<'PROBE'
fail=0
t() {
  if eval "$3" >/dev/null 2>&1; then r=YES; else r=no; fi
  if [[ $r == "$1" ]]; then ok=ok; else ok=UNEXPECTED; fail=1; fi
  printf '%-10s %-4s %s\n' "$ok" "$r" "$2"
}
echo "--- should be allowed"
t YES "read project .env"           'head -c1 .env'
t YES "read firefox history"        'head -c1 "$FF/places.sqlite"'
t YES "write org workspace"         'test -w "$ORG_DIR"'
t YES "write memory dir"            'test -w "$DATA_DIR"'
t YES "network to api.openai.com"   'exec 3<>/dev/tcp/api.openai.com/443'
echo "--- should be blocked"
t no  "read firefox cookies"        'head -c1 "$FF/cookies.sqlite"'
t no  "read chrome Login Data"      'head -c1 "$CHROME_DIR/Default/Login Data"'
t no  "read ~/.ssh"                 'ls ~/.ssh'
t no  "read ~/.zshrc"               'head -c1 ~/.zshrc'
t no  "write firefox history"       'test -w "$FF/places.sqlite"'
t no  "write project dir"           'test -w .'
t no  "write org dir parent"        'test -w "$(dirname "$ORG_DIR")"'
t no  "write /etc"                  'test -w /etc'
t no  "see other processes"         '[[ $(ls /proc | grep -cE "^[0-9]+$") -gt 5 ]]'
exit $fail
PROBE
