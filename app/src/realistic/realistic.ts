import type { RealTimeClient } from "@decartai/sdk";
import type { State } from "../body-state";
import { REALISTIC } from "../config";
import { garmentReference } from "./reference";

type Phase = "off" | "checking" | "paused" | "connecting" | "streaming";
type Failure = "no-key" | "no-server" | "forbidden" | "auth" | "credits" | "busy" | "policy" | "network";

const FAILURES: Record<Failure, string> = {
  "no-key": "Realistic mode unavailable: no Decart API key. Add DECART_API_KEY=… to app/.env",
  "no-server": "Realistic mode needs the app's dev server (npm run dev or npm run mirror)",
  forbidden: "Realistic mode unavailable: this page may not request Decart tokens",
  auth: "Realistic mode stopped: Decart rejected the API key",
  credits: "Realistic mode stopped: the Decart account is out of credits",
  busy: "Realistic mode stopped: Decart is busy right now. Press R to try again",
  policy: "Realistic mode stopped: Decart refused the session",
  network: "Realistic mode stopped: can't reach Decart (network)",
};

const END_REASONS: Record<string, Failure> = {
  insufficient_credits: "credits",
  moderation_violation: "policy",
  policy_violation: "policy",
  session_limit: "busy",
};

class RealisticError extends Error {
  readonly kind: Failure;
  constructor(kind: Failure, message: string) {
    super(message);
    this.kind = kind;
  }
}

function errorText(error: unknown) {
  if (typeof error === "object" && error && "message" in error) return String(error.message);
  return String(error);
}

function classify(error: unknown): Failure {
  if (error instanceof RealisticError) return error.kind;
  const { code, errorType } = (typeof error === "object" && error ? error : {}) as { code?: unknown; errorType?: unknown };
  const text = `${code ?? ""} ${errorText(error)}`.toLowerCase();
  if (errorType === "capacity" || /capacity|session limit|try again later/.test(text)) return "busy";
  if (/credit|insufficient|balance|payment|402/.test(text)) return "credits";
  if (/401|403|unauthori|forbidden|invalid api key|permission denied|not allowed|token/.test(text)) return "auth";
  if (/1008|policy|moderation/.test(text)) return "policy";
  return "network";
}

// The permanent key stays on the dev server (vite.config.ts); the SDK asks for a fresh 60 s token before every dial.
async function fetchToken(): Promise<string> {
  let res: Response;
  try {
    res = await fetch("/__api/decart-token", { cache: "no-store" });
  } catch (error) {
    throw new RealisticError("no-server", String(error));
  }
  const body = (await res.json().catch(() => null)) as { apiKey?: string; error?: string; message?: string } | null;
  if (res.ok && body?.apiKey) return body.apiKey;
  const kind = body?.error && body.error in FAILURES ? (body.error as Failure) : "no-server";
  throw new RealisticError(kind, body?.message ?? `token endpoint answered ${res.status}`);
}

// Streams the camera to Decart only while someone is in frame, and never longer than REALISTIC.maxStreamMs in one go.
export class Realistic {
  // The AI video is on screen, so the 2D garment stays hidden.
  showing = false;
  private phase: Phase = "off";
  private readonly video: HTMLVideoElement;
  private readonly badge: HTMLElement;
  private readonly source: () => MediaStream | null;
  private client: RealTimeClient | null = null;
  private track: MediaStreamTrack | null = null;
  private generation = 0;
  private garmentId: string | null = null;
  private sentId: string | null = null;
  private sending = false;
  private lastPersonAt = 0;
  private streamStart = 0;
  private connectedAt = 0;
  private streamedMs = 0;
  private failures = 0;
  private retryAt = 0;
  private message = "";
  private messageUntil = 0;

  constructor(video: HTMLVideoElement, badge: HTMLElement, source: () => MediaStream | null) {
    this.video = video;
    this.badge = badge;
    this.source = source;
    setInterval(() => this.tick(), 500);
    window.addEventListener("pagehide", () => this.teardown());
  }

  toggle() {
    if (this.phase === "off") void this.start();
    else this.stop("Realistic mode off");
  }

  // Called on every camera frame.
  update(state: State, garmentId: string | null) {
    const now = performance.now();
    if (state !== "none") this.lastPersonAt = now;
    this.garmentId = garmentId;
    if (this.phase === "paused" && state === "tracked" && garmentId && now >= this.retryAt) void this.connect();
    if (this.phase === "streaming" && !this.sending && garmentId && garmentId !== this.sentId) void this.sendGarment(garmentId);
  }

  // The clone sent to Decart would keep /dev/video0 open and block scrcpy from restarting.
  cameraLost() {
    if (this.phase === "connecting" || this.phase === "streaming") this.pause();
  }

  private async start() {
    const generation = ++this.generation;
    this.phase = "checking";
    this.failures = 0;
    this.retryAt = 0;
    this.render();
    try {
      await fetchToken();
    } catch (error) {
      if (generation === this.generation) this.fail(classify(error), errorText(error));
      return;
    }
    if (generation !== this.generation) return;
    this.phase = "paused";
    this.render();
  }

  private async connect() {
    const source = this.source()?.getVideoTracks()[0];
    const id = this.garmentId;
    if (!source || source.readyState !== "live" || !id) return;
    const generation = ++this.generation;
    this.phase = "connecting";
    // LiveKit stops the tracks it publishes on every disconnect; a clone keeps the mirror's own camera running.
    const track = (this.track = source.clone());
    this.render();
    try {
      const [{ createConsoleLogger, createDecartClient, models }, ref] = await Promise.all([
        import("@decartai/sdk"),
        garmentReference(id),
      ]);
      if (generation !== this.generation) return;
      const decart = createDecartClient({ apiKeyProvider: fetchToken, telemetry: false, logger: createConsoleLogger("warn") });
      const client = await decart.realtime.connect(new MediaStream([track]), {
        model: models.realtime(REALISTIC.model),
        initialState: { image: ref.image, prompt: { text: ref.prompt, enhance: REALISTIC.enhancePrompt } },
        // An SDK retry would publish the clone its failed attempt already stopped: retries happen here, with a new clone.
        retries: 0,
        onRemoteStream: (stream) => {
          if (generation === this.generation) this.play(stream, generation);
        },
      });
      if (generation !== this.generation) {
        client.disconnect();
        return;
      }
      this.client = client;
      this.sentId = id;
      this.phase = "streaming";
      this.connectedAt = performance.now();
      if (!this.streamStart) this.streamStart = this.connectedAt;
      // The SDK's own reconnect would also republish a stopped clone. sessionEnded (credits, policy) follows
      // "disconnected" in the same task, so the retry waits a tick to let it win.
      client.on("connectionChange", (state) => {
        if (state !== "reconnecting" && state !== "disconnected") return;
        setTimeout(() => {
          if (generation === this.generation) this.retry(new RealisticError("network", `connection ${state}`));
        });
      });
      client.on("sessionEnded", ({ reason }) => {
        if (generation === this.generation) this.fail(END_REASONS[reason] ?? "network", `session ended: ${reason}`);
      });
      client.on("error", (error) => {
        if (generation === this.generation) console.warn("[realistic]", error.code, error.message);
      });
      this.render();
    } catch (error) {
      if (generation === this.generation) this.retry(error);
    }
  }

  private play(stream: MediaStream, generation: number) {
    this.video.srcObject = stream;
    void this.video.play().catch(() => undefined);
    this.video.requestVideoFrameCallback(() => {
      if (generation !== this.generation) return;
      this.video.hidden = false;
      this.showing = true;
    });
  }

  private async sendGarment(id: string) {
    const client = this.client;
    const generation = this.generation;
    if (!client) return;
    this.sending = true;
    try {
      const ref = await garmentReference(id);
      if (generation === this.generation) await client.set({ image: ref.image, prompt: ref.prompt, enhance: REALISTIC.enhancePrompt });
    } catch (error) {
      if (generation === this.generation) console.warn("[realistic] garment switch failed:", errorText(error));
    }
    if (generation !== this.generation) return;
    this.sentId = id;
    this.sending = false;
  }

  // Connection problems retry with a fresh clone; account problems (key, credits, policy) stop at once.
  private retry(error: unknown) {
    const kind = classify(error);
    if ((kind !== "network" && kind !== "busy") || ++this.failures >= REALISTIC.connectAttempts) {
      return this.fail(kind, errorText(error));
    }
    console.warn("[realistic] retrying:", errorText(error));
    this.teardown();
    this.phase = "paused";
    this.retryAt = performance.now() + REALISTIC.retryMs;
    this.render();
  }

  private pause() {
    this.teardown();
    this.phase = "paused";
    this.streamStart = 0;
    this.failures = 0;
    this.render();
  }

  private fail(kind: Failure, detail: string) {
    console.warn("[realistic]", kind, detail);
    this.stop(FAILURES[kind]);
  }

  private stop(message: string) {
    this.teardown();
    this.phase = "off";
    this.streamStart = 0;
    this.message = message;
    this.messageUntil = performance.now() + REALISTIC.messageMs;
    this.render();
  }

  private teardown() {
    this.generation++;
    this.client?.disconnect();
    this.client = null;
    this.track?.stop();
    this.track = null;
    this.video.srcObject = null;
    this.video.hidden = true;
    this.showing = false;
    this.sending = false;
    this.sentId = null;
    if (this.connectedAt) this.streamedMs += performance.now() - this.connectedAt;
    this.connectedAt = 0;
  }

  private tick() {
    const now = performance.now();
    if (this.phase === "connecting" || this.phase === "streaming") {
      if (now - this.lastPersonAt >= REALISTIC.absentMs) this.pause();
      else if (this.streamStart && now - this.streamStart >= REALISTIC.maxStreamMs) {
        this.stop(`Realistic mode stopped after ${REALISTIC.maxStreamMs / 60_000} min of streaming. Press R to start it again`);
      }
    }
    this.render();
  }

  private render() {
    const now = performance.now();
    const seconds = (this.streamedMs + (this.connectedAt ? now - this.connectedAt : 0)) / 1000;
    const cost = `${Math.round(seconds)} s · ≈ $${(seconds * REALISTIC.dollarsPerSecond).toFixed(2)}`;
    const title = "Realistic (AI, Decart cloud)";
    let text = "";
    if (this.phase === "checking") text = "Realistic mode · checking the Decart key…";
    else if (this.phase === "connecting") text = `${title} · connecting… · camera video is sent to Decart · ${cost}`;
    else if (this.phase === "streaming") text = `${title} · camera video is sent to Decart · ${cost}`;
    else if (this.phase === "paused") text = `${title} · ${this.failures ? "reconnecting…" : "paused — step into the frame"} · ${cost}`;
    else if (now < this.messageUntil) text = seconds ? `${this.message} · ${cost} this session` : this.message;
    if (this.badge.textContent !== text) this.badge.textContent = text;
    this.badge.hidden = !text;
    this.badge.classList.toggle("live", this.phase === "connecting" || this.phase === "streaming");
    this.badge.classList.toggle("warn", this.phase === "off");
  }
}
