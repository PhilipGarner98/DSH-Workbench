#!/bin/sh
set -eu
cd -- "$(dirname -- "$0")"
systemctl --user show-environment >/dev/null
if systemctl --user --quiet is-active dsh-desk-host.service; then
    echo "The host is running. When its current jobs finish, run systemctl --user stop dsh-desk-host.service and retry installation." >&2
    exit 1
fi
npm ci --omit=dev --engine-strict --no-audit --no-fund
exec sh deploy/nuc/install.sh --prebuilt
