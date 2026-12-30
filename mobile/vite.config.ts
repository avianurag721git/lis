import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import type { IncomingMessage } from "node:http";

const writeReleaseManifest = (): Plugin => ({
  name: "write-mobile-release-manifest",
  closeBundle() {
    const outDir = path.resolve(mobileRoot, "dist");
    if (!fs.existsSync(outDir)) return;
    const now = new Date();
    const version = now.toISOString().replace(/[-:T.Z]/g, "").slice(0, 14);
    fs.writeFileSync(
      path.join(outDir, "release.json"),
      JSON.stringify({ version, builtAt: now.toISOString() }, null, 2)
    );
  }
});

const mobileRoot = path.dirname(fileURLToPath(import.meta.url));
const apiTarget = "http://127.0.0.1:5000";

const apiProxyPaths = [
  "tenants",
  "auth",
  "health",
  "api",
  "orders",
  "samples",
  "pathologist",
  "reports",
  "logistics",
  "analytics",
  "mobile"
];

const bypassSpaNavigation = (req: IncomingMessage): string | undefined => {
  const accept = req.headers.accept ?? "";
  if (req.method === "GET" && accept.includes("text/html")) {
    return "/index.html";
  }
  return undefined;
};

const proxyEntry = (): ProxyOptions => ({
  target: apiTarget,
  changeOrigin: true,
  bypass: bypassSpaNavigation
});

const devProxy = Object.fromEntries(apiProxyPaths.map((route) => [`/${route}`, proxyEntry()]));

export default defineConfig({
  base: "./",
  plugins: [react(), writeReleaseManifest()],
  resolve: {
    dedupe: ["react", "react-dom"],
    alias: {
      "@lis": path.resolve(mobileRoot, "../frontend/src"),
      react: path.resolve(mobileRoot, "../node_modules/react"),
      "react-dom": path.resolve(mobileRoot, "../node_modules/react-dom")
    }
  },
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
    fs: {
      allow: [mobileRoot, path.resolve(mobileRoot, "../frontend"), path.resolve(mobileRoot, "../node_modules")]
    },
    proxy: devProxy
  }
});
