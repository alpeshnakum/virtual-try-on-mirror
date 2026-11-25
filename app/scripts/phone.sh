#!/usr/bin/env bash
# Opens the mirror in the phone's browser over the USB cable. adb reverse makes the phone's
# localhost:5173 reach this PC, and localhost is the only plain-http address Chrome lets use the camera.
set -euo pipefail
cd "$(dirname "$0")/.."

camera="${1:-front}"
if pgrep -f scrcpy.bin >/dev/null; then
  echo "Note: the webcam stream (scrcpy) is running. The phone browser will take the camera and stop it."
fi

adb reverse tcp:5173 tcp:5173
if ! curl -s -o /dev/null http://localhost:5173/; then
  npx vite --port 5173 --strictPort &
  trap 'kill $!' EXIT
  until curl -s -o /dev/null http://localhost:5173/; do sleep 0.5; done
fi
adb shell am start -a android.intent.action.VIEW -d "http://localhost:5173/?camera=${camera}&debug" >/dev/null
echo "Opened http://localhost:5173/?camera=${camera}&debug on the phone (Ctrl+C here to stop)."
wait
