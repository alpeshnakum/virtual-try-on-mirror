#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p public/models
rm -rf public/wasm
cp -r node_modules/@mediapipe/tasks-vision/wasm public/wasm

BASE=https://storage.googleapis.com/mediapipe-models
MODELS=(
  pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task
  pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task
  pose_landmarker/pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task
  image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite
  image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite
  hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task
)
for model in "${MODELS[@]}"; do
  file="public/models/$(basename "$model")"
  [ -f "$file" ] || curl -sSfL -o "$file" "$BASE/$model"
done
echo "MediaPipe wasm and models ready in public/"
