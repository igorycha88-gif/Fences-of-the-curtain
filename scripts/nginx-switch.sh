#!/usr/bin/env bash
# Shared by deploy and rollback. The caller supplies log() and NGINX_UPSTREAM_FILE.
verify_nginx_route() {
    local port=$1 previous_workers=${2:-} id row pid
    local journal=${NGINX_ROUTE_LOG:-/var/log/nginx/fences-route.log}
    id=$(openssl rand -hex 16) || return 1
    curl -fsS --noproxy '*' --resolve zabor-i-naves.ru:443:127.0.0.1 \
        --max-time 3 -H "X-Fences-Probe: $id" https://zabor-i-naves.ru/api/health |
        grep -q '"status":"ok"' || return 1
    row=$(tail -n 50 "$journal" | awk -v id="$id" '$1 == id {print}') || return 1
    pid=${row##* }
    [[ $pid =~ ^[0-9]+$ && $row == "$id 200 127.0.0.1:$port $pid" &&
        " $previous_workers " != *" $pid "* ]]
}

switch_nginx() {
    local port=$1 file=$NGINX_UPSTREAM_FILE backup workers attempt
    [[ $port == 3001 || $port == 3003 ]] || return 1
    workers=$(pgrep -x nginx | paste -sd ' ' -) || return 1
    backup=$(mktemp "${file}.previous.XXXXXX") || return 1
    cp -p "$file" "$backup" || return 1
    if printf 'upstream app {\n    server 127.0.0.1:%s;\n    keepalive 32;\n}\n' "$port" > "$file" &&
        nginx -t && nginx -s reload; then
        for attempt in {1..12}; do
            if verify_nginx_route "$port" "$workers"; then
                rm -f "$backup"
                log "nginx: confirmed HTTPS /api/health via 127.0.0.1:$port"
                return 0
            fi
            sleep 0.5
        done
    fi
    log "ERROR: nginx switch to $port unconfirmed; restoring previous upstream"
    mv -f "$backup" "$file" && nginx -t && nginx -s reload ||
        log "ERROR: nginx rollback failed; check running workers"
    return 1
}
