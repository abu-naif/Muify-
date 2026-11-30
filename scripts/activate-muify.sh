#!/usr/bin/env bash
# Run as the owning Ubuntu user after building and choosing an administrator.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
systemctl --user show-environment >/dev/null
install -m 644 muify.service "$HOME/.config/systemd/user/muify.service"
systemctl --user daemon-reload
if [[ -f "$HOME/.config/systemd/user/senak.service" ]]; then
  systemctl --user disable --now senak.service
fi
systemctl --user enable --now muify.service
systemctl --user is-active --quiet muify.service
if [[ -L "$HOME/Senak" && "$(readlink "$HOME/Senak")" == Muify ]]; then
  rm -- "$HOME/Senak"
fi
printf '%s\n' 'Muify is running. Open /admin after signing in with an administrator account.'
