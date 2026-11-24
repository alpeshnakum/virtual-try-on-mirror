#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p public/models
rm -rf public/wasm
cp -r node_modules/@mediapipe/tasks-vision/wasm public/wasm

BASE=https://storage.googleapis.com/mediapipe-models
MODELS=(
  pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task
  pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task
  image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite
)
for model in "${MODELS[@]}"; do
  file="public/models/$(basename "$model")"
  [ -f "$file" ] || curl -sSfL -o "$file" "$BASE/$model"
done
echo "MediaPipe wasm and models ready in public/"
