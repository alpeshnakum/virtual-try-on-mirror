#!/usr/bin/env bash
# Self-signed HTTPS certificate for opening the dev server from a phone on the same Wi-Fi:
# phone browsers only allow the camera on https pages (or localhost). Regenerated when the PC's IP changes.
set -euo pipefail
cd "$(dirname "$0")/.."

san="DNS:localhost,IP:127.0.0.1"
for ip in $(hostname -I); do
  [[ $ip == *:* ]] || san+=",IP:$ip"
done
if [ -f .cert/dev.crt ] && [ "$(cat .cert/san 2>/dev/null)" = "$san" ]; then exit 0; fi

mkdir -p .cert
openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=try-on-mirror-dev" \
  -addext "subjectAltName=$san" -keyout .cert/dev.key -out .cert/dev.crt 2>/dev/null
echo "$san" > .cert/san
echo "Created a self-signed certificate for: $san"
