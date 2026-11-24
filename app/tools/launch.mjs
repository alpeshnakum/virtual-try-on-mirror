import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";

// mirror: open the app full screen · gate: run the Phase 1 test and save results · stats <seconds>: print live stats
// FAKE_VIDEO=<file.y4m|.mjpeg> replaces the phone camera with a looping test clip; FAKE_VIDEO=pattern uses Chrome's test pattern.
const mode = process.argv[2] ?? "mirror";
const label = process.argv[3] ?? "phase1-gate";
const fake = process.env.FAKE_VIDEO;
const query = { mirror: "", gate: "?test", stats: "?debug" }[mode] ?? "";
const root = fileURLToPath(new URL("..", import.meta.url));
const url = "http://localhost:5173/";

const running = await fetch(url).then(() => true, () => false);
const server = running ? null : await createServer({ root, server: { port: 5173, strictPort: true } });
await server?.listen();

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
  const page = await browser.newPage({ viewport: null });
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error("[page]", msg.text());
  });
  await page.goto(`${url}${query}`);

  if (mode === "gate") {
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
  } else {
    await new Promise((resolve) => browser.on("disconnected", resolve));
  }
} finally {
  await browser.close().catch(() => undefined);
  await server?.close();
}
