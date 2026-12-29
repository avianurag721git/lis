import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import type { IncomingMessage } from "node:http";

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
  "analytics"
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
  plugins: [react()],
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
