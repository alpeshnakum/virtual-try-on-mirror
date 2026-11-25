import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

// mirror: open the app full screen · gate: run the Phase 1 test and save results · overlay [label]: same for the Phase 3 test
// stats <seconds>: print live stats · shots <label> <s,s,...>: screenshots to results/<label>-<s>s.png, s seconds after the camera is live
// FAKE_VIDEO=<file.y4m|.mjpeg> replaces the phone camera with a looping test clip; FAKE_VIDEO=pattern uses Chrome's test pattern.
// PORT=<port> uses another dev server port (default 5173); DEBUG=1 opens shots with ?debug; QUERY=<k=v&...> adds
// query parameters, e.g. QUERY=mode=3d.
const mode = process.argv[2] ?? "mirror";
const label = process.argv[3] ?? (mode === "overlay" ? "phase3-gate" : "phase1-gate");
const fake = process.env.FAKE_VIDEO;
const query = { mirror: "", gate: "?test", overlay: "?test=overlay", stats: "?debug", shots: process.env.DEBUG ? "?debug" : "" }[mode] ?? "";
const root = fileURLToPath(new URL("..", import.meta.url));
const port = Number(process.env.PORT ?? 5173);
const url = `http://localhost:${port}/`;

const up = () => fetch(url).then(() => true, () => false);

// The full dev server, so phones on the Wi-Fi can open the same app while the mirror runs.
const server = (await up())
  ? null
  : spawn(process.execPath, [`${root}tools/dev-server.mjs`], { env: { ...process.env, PORT: String(port) }, stdio: ["ignore", "inherit", "inherit"] });
for (let i = 0; server && i < 240 && !(await up()); i++) await new Promise((r) => setTimeout(r, 250));

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  headless: false,
  args: [
    "--use-fake-ui-for-media-stream",
    "--ignore-gpu-blocklist",
    "--start-fullscreen",
    ...(fake ? ["--use-fake-device-for-media-stream"] : []),
    ...(fake && fake !== "pattern" ? [`--use-file-for-fake-video-capture=${fake}`] : []),
  ],
});
// Chrome must not outlive this script: a leftover tab keeps /dev/video0 open and blocks scrcpy.
try {
  // --start-fullscreen is ignored on this Wayland desktop (the window opens small), so shots fix the mirror's 1920×1080 size.
  const page = await browser.newPage({ viewport: mode === "shots" ? { width: 1920, height: 1080 } : null });
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error("[page]", msg.text());
  });
  const extra = process.env.QUERY;
  await page.goto(`${url}${query}${extra ? `${query ? "&" : "?"}${extra}` : ""}`);

  if (mode === "gate" || mode === "overlay") {
    await page.waitForFunction(() => window.__done === true, null, { timeout: 60 * 60 * 1000, polling: 1000 });
    const results = await page.evaluate(() => window.__results);
    mkdirSync(`${root}results`, { recursive: true });
    writeFileSync(`${root}results/${label}.json`, JSON.stringify(results, null, 2));
    console.log(JSON.stringify(results, null, 2));
  } else if (mode === "stats") {
    const seconds = Number(process.argv[3] ?? 15);
    for (let i = 0; i < seconds; i++) {
      await page.waitForTimeout(1000);
      console.log(JSON.stringify(await page.evaluate(() => window.__stats ?? null)));
    }
  } else if (mode === "shots") {
    const at = (process.argv[4] ?? "5").split(",").map(Number);
    await page.waitForFunction(() => window.__stats?.camera === "live", null, { timeout: 60 * 1000, polling: 250 });
    const live = Date.now();
    mkdirSync(`${root}results`, { recursive: true });
    const ticks = Array.from({ length: Math.ceil(Math.max(...at)) }, (_, i) => i + 1);
    for (const s of [...new Set([...ticks, ...at])].sort((a, b) => a - b)) {
      await page.waitForTimeout(Math.max(0, live + s * 1000 - Date.now()));
      if (at.includes(s)) await page.screenshot({ path: `${root}results/${label}-${s}s.png`, fullPage: true });
      if (ticks.includes(s)) console.log(s, JSON.stringify(await page.evaluate(() => window.__stats ?? null)));
    }
  } else {
    await new Promise((resolve) => browser.on("disconnected", resolve));
  }
} finally {
  await browser.close().catch(() => undefined);
  server?.kill("SIGTERM");
}
