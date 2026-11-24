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

  frameArrived() {
    this.lastFrame = performance.now();
    if (this.status !== "live") this.setStatus("live");
  }

  async open() {
    this.close();
    this.setStatus("connecting");
    try {
      const device = await findDevice();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: { exact: device.deviceId },
          width: { ideal: CAMERA.width },
          height: { ideal: CAMERA.height },
          frameRate: { ideal: CAMERA.fps },
        },
        audio: false,
      });
      this.stream = stream;
      this.label = device.label;
      this.error = "";
      stream.getVideoTracks()[0].addEventListener("ended", () => this.lost("track ended"));
      this.video.srcObject = stream;
      this.lastFrame = performance.now();
      await this.video.play();
      this.onOpened();
    } catch (error) {
      this.lost(String(error));
    }
  }

  private lost(reason: string) {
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
