#!/bin/sh
set -eu

local_port=${1:-43180}
case "$local_port" in
    ''|*[!0-9]*) echo "Expected a numeric local port." >&2; exit 2 ;;
esac
if [ "${#local_port}" -gt 5 ] || [ "$local_port" -lt 1 ] || [ "$local_port" -gt 65535 ]; then
    echo "Expected a local port between 1 and 65535." >&2
    exit 2
fi

log=${XDG_RUNTIME_DIR:?Missing systemd user runtime directory}/dsh-desk-host/startup.log
tries=0
while [ "$tries" -lt 30 ]; do
    if [ -r "$log" ]; then
        url=$(sed -n "s|^dsh web: http://127\.0\.0\.1:[0-9]*/?token=|http://127.0.0.1:$local_port/?token=|p" "$log" | tail -n 1)
        if [ -n "$url" ]; then
            printf 'Paste this private link into DSH Workbench:\n%s\n' "$url"
            exec cat >/dev/null
        fi
    fi
    tries=$((tries + 1))
    sleep 1
done
echo "No host login link yet. Check systemctl --user status dsh-desk-host.service on the Linux host." >&2
exit 1
