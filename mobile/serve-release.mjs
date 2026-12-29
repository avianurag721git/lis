import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, "dist");
const port = Number(process.env.MOBILE_PORT || 5174);
const apiPort = Number(process.env.API_PORT || 5000);

const apiPrefixes = [
  "/tenants",
  "/auth",
  "/health",
  "/mobile",
  "/api",
  "/orders",
  "/samples",
  "/pathologist",
  "/reports",
  "/logistics",
  "/analytics",
  "/lab-results",
  "/patients",
  "/socket.io"
];

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json"
};

const proxy = (req, res) => {
  const headers = { ...req.headers, host: `127.0.0.1:${apiPort}` };
  const upstream = http.request(
    { hostname: "127.0.0.1", port: apiPort, path: req.url, method: req.method, headers },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    }
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ message: "Lab API is not running on this PC." }));
  });
  req.pipe(upstream);
};

const proxyUpgrade = (req, socket, head) => {
  const headers = { ...req.headers, host: `127.0.0.1:${apiPort}` };
  const upstream = http.request({
    hostname: "127.0.0.1",
    port: apiPort,
    path: req.url,
    method: req.method,
    headers
  });
  upstream.on("upgrade", (upstreamRes, upstreamSocket, upstreamHead) => {
    socket.write(
      `HTTP/1.1 ${upstreamRes.statusCode} ${upstreamRes.statusMessage}\r\n` +
        Object.entries(upstreamRes.headers)
          .flatMap(([key, value]) => (Array.isArray(value) ? value.map((item) => `${key}: ${item}`) : [`${key}: ${value}`]))
          .join("\r\n") +
        "\r\n\r\n"
    );
    if (upstreamHead?.length) socket.write(upstreamHead);
    upstreamSocket.pipe(socket);
    socket.pipe(upstreamSocket);
  });
  upstream.on("error", () => socket.destroy());
  upstream.end(head);
};

const sendFile = (res, filePath) => {
  const ext = path.extname(filePath);
  res.writeHead(200, {
    "content-type": contentTypes[ext] || "application/octet-stream",
    "cache-control": ext === ".html" || ext === ".json" ? "no-store" : "public, max-age=60"
  });
  createReadStream(filePath).pipe(res);
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  if (apiPrefixes.some((prefix) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`))) {
    proxy(req, res);
    return;
  }
  const relative = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  const candidate = path.resolve(dist, relative || "index.html");
  const safe = candidate.startsWith(dist);
  if (safe && existsSync(candidate) && statSync(candidate).isFile()) {
    sendFile(res, candidate);
    return;
  }
  const index = path.join(dist, "index.html");
  if (existsSync(index)) {
    sendFile(res, index);
    return;
  }
  res.writeHead(503, { "content-type": "text/plain" });
  res.end("Mobile release is not built yet.");
});

server.on("upgrade", (req, socket, head) => {
  if ((req.url || "").startsWith("/socket.io")) proxyUpgrade(req, socket, head);
  else socket.destroy();
});

server.listen(port, "0.0.0.0", () => {
  const release = existsSync(path.join(dist, "release.json"))
    ? readFileSync(path.join(dist, "release.json"), "utf8")
    : "no release.json";
  console.log(`DiagLab field app listening on http://0.0.0.0:${port}`);
  console.log(release);
});
