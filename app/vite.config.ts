import { existsSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { REALISTIC } from "./src/config.ts";

const GARMENT_ID = /^[a-z0-9-]+$/;
const MAX_BODY = 5 * 1024 * 1024;
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
// This PC and phones on the Wi-Fi. Any other Host (a DNS-rebinding site) gets no token.
const APP_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})(:\d+)?$/;

// Dev only: Realistic mode gets a short-lived Decart client token from GET /__api/decart-token. The permanent
// DECART_API_KEY is read from app/.env on every request (no restart after adding it) and never leaves this process.
function decartToken(): Plugin {
  return {
    name: "decart-token",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__api/decart-token", async (req, res) => {
        const reply = (status: number, body: Record<string, string>) => {
          res.statusCode = status;
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          res.end(JSON.stringify(body));
        };
        if (req.method !== "GET") return reply(405, { error: "forbidden", message: "GET only" });
        const host = req.headers.host ?? "";
        const origin = `${"encrypted" in req.socket ? "https" : "http"}://${host}`;
        // Only the app's own pages: browsers mark other sites' requests cross-site and send their Origin.
        if (
          !APP_HOST.test(host) ||
          req.headers["sec-fetch-site"] !== "same-origin" ||
          (req.headers.origin && req.headers.origin !== origin)
        ) {
          return reply(403, { error: "forbidden", message: "only the mirror's own pages may request a token" });
        }
        const apiKey = loadEnv(server.config.mode, server.config.envDir, "").DECART_API_KEY?.trim();
        if (!apiKey) return reply(503, { error: "no-key", message: "No Decart API key: add DECART_API_KEY=... to app/.env" });
        try {
          const { createDecartClient } = await import("@decartai/sdk");
          const token = await createDecartClient({ apiKey, telemetry: false }).tokens.create({
            allowedModels: [REALISTIC.model],
            allowedOrigins: [origin],
            constraints: { realtime: { maxSessionDuration: REALISTIC.maxStreamMs / 1000 + 15 } },
          });
          reply(200, { apiKey: token.apiKey, expiresAt: token.expiresAt });
        } catch (error) {
          const status = (error as { data?: { status?: unknown } }).data?.status;
          if (status === 401 || status === 403) return reply(502, { error: "auth", message: `Decart rejected the API key (${status})` });
          if (status === 402) return reply(502, { error: "credits", message: "Decart account is out of credits (402)" });
          const detail = String((error as { message?: unknown }).message ?? error).replaceAll(apiKey, "***").slice(0, 300);
          reply(502, { error: "network", message: `Decart token request failed: ${detail}` });
        }
      });
    },
  };
}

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
        // Only this PC may write: blocks other devices on the Wi-Fi (npm run dev listens on the LAN) and other sites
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
  plugins: [garmentApi(), decartToken()],
  build: {
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL("index.html", import.meta.url)),
        editor: fileURLToPath(new URL("editor.html", import.meta.url)),
      },
    },
  },
});
