#!/usr/bin/env bash
# One-time host setup: expose Muify beside StillRoom and Course Schedule.
set -euo pipefail
sudo tailscale funnel --bg --https=10000 http://127.0.0.1:8200
tailscale funnel status
echo
echo "Open on your phone:"
echo "  https://naifsiam-server.tail1a7d63.ts.net:10000/"
echo "Then use Install / Add to Home Screen."
