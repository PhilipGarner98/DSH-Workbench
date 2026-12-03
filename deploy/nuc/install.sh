#!/bin/sh
set -eu
umask 077

repo=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd -P)
if [ "${1-}" = '--prebuilt' ]; then
    cli="$repo/node_modules/@deepseek-ai/dsh/lib/bin.js"
    index="$repo/node_modules/@deepseek-ai/dsh-web-frontend/dist/index.html"
    pnpm_bin="$repo/node_modules/.bin/pnpm"
else
    cli="$repo/apps/cli/lib/bin.js"
    index="$repo/apps/web/dist/index.html"
    pnpm_bin=$(command -v pnpm)
fi
if [ ! -f "$cli" ] || [ ! -f "$index" ] || [ ! -x "$pnpm_bin" ]; then
    echo "Runtime missing. Run the prebuilt kit's install.sh, or build the source checkout with pnpm install --frozen-lockfile and pnpm run build." >&2
    exit 1
fi

node_bin=$(node -p 'process.execPath')
systemctl --user show-environment >/dev/null

root="$HOME/.local/share/dsh-desk-host"
units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p "$root/bin" "$root/data" "$root/workspace" "$units"
ln -sfnT "$node_bin" "$root/bin/node"
ln -sfnT "$pnpm_bin" "$root/bin/pnpm"
ln -sfnT "$cli" "$root/bin/dsh.js"
ln -sfnT "$repo" "$root/checkout"
install -m 0644 "$repo/deploy/nuc/dsh-desk-host.service" "$units/dsh-desk-host.service"
systemctl --user daemon-reload
systemctl --user enable --now dsh-desk-host.service
echo "DSH Workbench host enabled. To see the current login link after startup:"
echo '  sed -n "s/^dsh web: //p" "$XDG_RUNTIME_DIR/dsh-desk-host/startup.log"'
