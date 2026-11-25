import { CAMERA } from "./config";

export type CameraStatus = "connecting" | "live" | "lost";

async function findDevice() {
  let devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
  if (devices.every((d) => !d.label)) {
    const probe = await navigator.mediaDevices.getUserMedia({ video: true });
    probe.getTracks().forEach((t) => t.stop());
    devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
  }
  const device = devices.find((d) => CAMERA.labelPattern.test(d.label));
  if (!device) throw new Error(`Phone camera not found (cameras: ${devices.map((d) => d.label).join(", ") || "none"})`);
  return device;
}

// Releases /dev/video0 whenever frames stop: a reader left open blocks scrcpy from starting again.
export class Camera {
  status: CameraStatus = "connecting";
  label = "";
  error = "";
  private stream: MediaStream | null = null;
  private lastFrame = 0;
  private retryTimer = 0;
  private generation = 0;
  private readonly video: HTMLVideoElement;
  private readonly onStatus: (status: CameraStatus) => void;
  private readonly onOpened: () => void;

  constructor(video: HTMLVideoElement, onStatus: (status: CameraStatus) => void, onOpened: () => void) {
    this.video = video;
    this.onStatus = onStatus;
    this.onOpened = onOpened;
    setInterval(() => {
      if (this.stream && performance.now() - this.lastFrame > CAMERA.stallMs) this.lost("no frames");
    }, 500);
  }

  get mediaStream(): MediaStream | null {
    return this.stream;
  }

  frameArrived() {
    this.lastFrame = performance.now();
    if (this.status !== "live") this.setStatus("live");
  }

  async open() {
    const generation = ++this.generation;
    this.close();
    this.setStatus("connecting");
    clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => this.lost("camera did not open in time"), CAMERA.openTimeoutMs);
    try {
      const facing = new URLSearchParams(location.search).get("camera") ?? (navigator.maxTouchPoints > 0 ? "front" : null);
      const video: MediaTrackConstraints = {
        width: { ideal: CAMERA.width },
        height: { ideal: CAMERA.height },
        frameRate: { ideal: CAMERA.fps },
      };
      if (facing) video.facingMode = facing === "back" ? "environment" : "user";
      else video.deviceId = { exact: (await findDevice()).deviceId };
      const stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      if (generation !== this.generation) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      this.label = stream.getVideoTracks()[0].label;
      this.error = "";
      stream.getVideoTracks()[0].addEventListener("ended", () => this.lost("track ended"));
      this.video.srcObject = stream;
      this.lastFrame = performance.now();
      await this.video.play();
      if (generation !== this.generation) return;
      clearTimeout(this.retryTimer);
      this.onOpened();
    } catch (error) {
      if (generation === this.generation) this.lost(String(error));
    }
  }

  private lost(reason: string) {
    this.generation++;
    this.error = reason;
    this.close();
    this.setStatus("lost");
    clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => void this.open(), CAMERA.retryMs);
  }

  private close() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  private setStatus(status: CameraStatus) {
    this.status = status;
    this.onStatus(status);
  }
}
