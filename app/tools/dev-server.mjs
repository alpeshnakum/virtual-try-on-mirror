import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { networkInterfaces } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer as createVite } from "vite";

// This PC keeps plain http://localhost (already a secure context for the camera). Phones on the Wi-Fi
// only get the camera over https, so their http requests are redirected to https on the next port,
// served with the self-signed certificate from scripts/dev-cert.sh.
const root = fileURLToPath(new URL("..", import.meta.url));
const port = Number(process.env.PORT ?? 5173);
const httpsPort = port + 1;
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

execFileSync("bash", [`${root}scripts/dev-cert.sh`], { stdio: "inherit" });
const https = createHttpsServer({ key: readFileSync(`${root}.cert/dev.key`), cert: readFileSync(`${root}.cert/dev.crt`) });
const http = createHttpServer();
const vite = await createVite({ root, server: { middlewareMode: true, hmr: { server: https } } });

https.on("request", vite.middlewares);
http.on("request", (req, res) => {
  if (LOOPBACK.has(req.socket.remoteAddress ?? "")) return vite.middlewares(req, res);
  const host = (req.headers.host ?? "").replace(/:\d+$/, "");
  res.writeHead(307, { Location: `https://${host}:${httpsPort}${req.url}` }).end();
});
http.on("upgrade", (req, socket, head) => https.emit("upgrade", req, socket, head));

for (const server of [http, https]) {
  server.on("error", (error) => {
    console.error(error.code === "EADDRINUSE" ? `Port ${error.port} is busy: stop the other npm run dev / mirror first.` : error);
    process.exit(1);
  });
}
http.listen(port);
https.listen(httpsPort, () => {
  const lan = Object.values(networkInterfaces())
    .flat()
    .find((a) => a?.family === "IPv4" && !a.internal && a.address.startsWith("192.168."))?.address;
  console.log(`\n  Mirror on this PC:  http://localhost:${port}`);
  console.log(`  Garment Editor:     http://localhost:${port}/editor.html`);
  if (lan) console.log(`  Phone on the Wi-Fi: http://${lan}:${port}  (switches to https; accept the certificate warning once)`);
  console.log("");
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    http.close();
    https.close();
    await vite.close();
    process.exit(0);
  });
}
