import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const GARMENT_ID = /^[a-z0-9-]+$/;
const MAX_BODY = 5 * 1024 * 1024;
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const cert = (file: string) => readFileSync(fileURLToPath(new URL(`.cert/${file}`, import.meta.url)));

// Dev only: the Garment Editor saves garment.json files through POST /__api/garments/<id>.
function garmentApi(): Plugin {
  return {
    name: "garment-api",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__api/garments", (req, res, next) => {
        if (req.method !== "POST") return next();
        const reply = (status: number, text: string) => {
          res.statusCode = status;
          res.setHeader("Content-Type", "text/plain");
          res.end(text);
        };
        const id = (req.url ?? "").split("?")[0].replace(/^\//, "");
        const dir = join(server.config.publicDir, "garments", id);
        if (!GARMENT_ID.test(id) || !existsSync(dir)) return reply(404, `unknown garment "${id}"`);
        // Only this PC may write: blocks other devices on the Wi-Fi (npm run lan) and other sites
        // open in the browser (no-cors text/plain POST) from overwriting garments.
        const origin = req.headers.origin;
        if (
          !LOOPBACK.has(req.socket.remoteAddress ?? "") ||
          !req.headers["content-type"]?.startsWith("application/json") ||
          (origin && origin.replace(/^https?:\/\//, "") !== req.headers.host)
        ) {
          return reply(403, "forbidden");
        }
        const chunks: Buffer[] = [];
        let size = 0;
        req.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size <= MAX_BODY) chunks.push(chunk);
        });
        req.on("end", () => {
          if (size > MAX_BODY) return reply(413, "body too large");
          let body: unknown;
          try {
            body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch {
            return reply(400, "body is not JSON");
          }
          if (typeof body !== "object" || body === null || (body as { id?: unknown }).id !== id) {
            return reply(400, `body.id must be "${id}"`);
          }
          const file = join(dir, "garment.json");
          writeFileSync(`${file}.tmp`, `${JSON.stringify(body, null, 2)}\n`);
          renameSync(`${file}.tmp`, file);
          reply(200, "saved");
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [garmentApi()],
  server: process.env.LAN === "1" ? { host: true, https: { key: cert("dev.key"), cert: cert("dev.crt") } } : {},
  build: {
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL("index.html", import.meta.url)),
        editor: fileURLToPath(new URL("editor.html", import.meta.url)),
      },
    },
  },
});
