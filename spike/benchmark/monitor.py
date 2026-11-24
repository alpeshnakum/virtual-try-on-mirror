import atexit
import csv
import json
import re
import subprocess
import sys
import threading
import time

minutes = float(sys.argv[1]) if len(sys.argv) > 1 else 10
label = sys.argv[2] if len(sys.argv) > 2 else "monitor"
device = sys.argv[3] if len(sys.argv) > 3 else None
interval = 30

adb = ["adb"] + (["-s", device] if device else [])
frames = 0
last_frame_at = time.time()
stalls: list[dict] = []
lock = threading.Lock()


def read_ffmpeg():
    global frames, last_frame_at
    proc = subprocess.Popen(
        ["ffmpeg", "-hide_banner", "-nostats", "-loglevel", "fatal", "-f", "v4l2", "-i", "/dev/video0",
         "-fps_mode", "passthrough", "-f", "null", "-", "-progress", "pipe:1"],
        stdout=subprocess.PIPE, text=True,
    )
    # an orphaned reader keeps /dev/video0 busy and blocks the next scrcpy sink
    atexit.register(proc.kill)
    for line in proc.stdout:
        if line.startswith("frame="):
            count = int(line.split("=")[1])
            now = time.time()
            with lock:
                if count > frames:
                    gap = now - last_frame_at
                    if gap > 1.0:
                        stalls.append({"at": time.strftime("%H:%M:%S"), "seconds": round(gap, 1)})
                    frames = count
                    last_frame_at = now


def phone_stats():
    try:
        battery = subprocess.run(adb + ["shell", "dumpsys", "battery"], capture_output=True, text=True, timeout=10).stdout
        thermal = subprocess.run(adb + ["shell", "dumpsys", "thermalservice"], capture_output=True, text=True, timeout=10).stdout
    except subprocess.TimeoutExpired:
        return {"level": None, "battery_c": None, "powered": None, "thermal_status": None, "cpu_max_c": None}
    level = re.search(r"level: (\d+)", battery)
    temp = re.search(r"temperature: (\d+)", battery)
    powered = any(re.search(rf"{k} powered: true", battery) for k in ("AC", "USB", "Wireless"))
    status = re.search(r"Thermal Status: (\d+)", thermal)
    cpus = [float(v) for v in re.findall(r"mValue=([\d.]+), mType=0,", thermal)]
    return {
        "level": int(level.group(1)) if level else None,
        "battery_c": int(temp.group(1)) / 10 if temp else None,
        "powered": powered,
        "thermal_status": int(status.group(1)) if status else None,
        "cpu_max_c": max(cpus[:16]) if cpus else None,
    }


threading.Thread(target=read_ffmpeg, daemon=True).start()
rows = []
start = time.time()
prev_frames = 0
end = start + minutes * 60
while time.time() < end:
    time.sleep(interval)
    with lock:
        current = frames
        since_last = time.time() - last_frame_at
    row = {
        "elapsed_min": round((time.time() - start) / 60, 1),
        "fps": round((current - prev_frames) / interval, 1),
        "frames_total": current,
        "stalled_now": since_last > 1.0,
        **phone_stats(),
    }
    prev_frames = current
    rows.append(row)
    print(json.dumps(row), flush=True)

with open(f"results/{label}.csv", "w", newline="") as f:
    writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    writer.writeheader()
    writer.writerows(rows)
fps_values = [r["fps"] for r in rows]
summary = {
    "minutes": minutes,
    "avg_fps": round(sum(fps_values) / len(fps_values), 1),
    "min_fps": min(fps_values),
    "stalls_over_1s": stalls,
    "battery_start": rows[0]["level"],
    "battery_end": rows[-1]["level"],
    "battery_c_max": max((r["battery_c"] or 0) for r in rows),
    "cpu_c_max": max((r["cpu_max_c"] or 0) for r in rows),
    "thermal_status_max": max((r["thermal_status"] or 0) for r in rows),
}
json.dump(summary, open(f"results/{label}-summary.json", "w"), indent=2)
print("SUMMARY", json.dumps(summary))
