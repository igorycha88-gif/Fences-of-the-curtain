#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/nginx-switch.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
NGINX_ROUTE_LOG="$tmp/route"
NGINX_UPSTREAM_FILE="$tmp/upstream"
log() { echo "$1" >> "$tmp/deploy"; }
pgrep() { echo 101; }
sleep() { :; }
nginx() { [[ $1 != -s || $mode != rejected ]]; }
curl() {
    local id
    while [[ $1 != -H ]]; do shift; done
    id=${2#X-Fences-Probe: }
    echo "${id} 200 127.0.0.1:${actual} ${worker}" >> "$NGINX_ROUTE_LOG"
    echo '{"status":"ok"}'
}

for mode in stale wrong_port rejected success; do
    echo original > "$NGINX_UPSTREAM_FILE"
    worker=102 actual=3003
    case $mode in
        stale) worker=101 ;;
        wrong_port) actual=3001 ;;
    esac
    if switch_nginx 3003; then
        [[ $mode == success ]]
        grep -q 'server 127.0.0.1:3003;' "$NGINX_UPSTREAM_FILE"
    else
        [[ $mode != success ]]
        grep -qx original "$NGINX_UPSTREAM_FILE"
    fi
    echo "PASS: $mode"
done
grep -q 'nginx rollback failed' "$tmp/deploy"
grep -q 'confirmed HTTPS' "$tmp/deploy"
