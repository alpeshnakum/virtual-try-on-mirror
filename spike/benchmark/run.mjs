import { writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const mode = process.argv[2] ?? "bench";
const label = process.argv[3] ?? mode;
const extra = process.argv[4] ? `&${process.argv[4]}` : "";
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  headless: false,
  args: [
    "--use-fake-ui-for-media-stream",
    "--ignore-gpu-blocklist",
    "--enable-gpu-rasterization",
    mode === "latency" ? "--start-fullscreen" : "--window-size=1800,1000",
  ],
});
const page = await browser.newPage({ viewport: null });
page.on("console", (msg) => {
  if (msg.type() === "error") console.error("[page]", msg.text());
});
await page.goto(`http://localhost:5173/?auto=${mode}${extra}`);
await page.waitForFunction(() => window.__done === true, null, { timeout: 15 * 60 * 1000, polling: 1000 });
const results = await page.evaluate(() => window.__results);
const log = await page.evaluate(() => window.__log);
await page.screenshot({ path: `results/${label}.png` });
await browser.close();
writeFileSync(`results/${label}.json`, JSON.stringify({ results, log }, null, 2));
console.log(JSON.stringify(results, null, 2));
