import { getStoredApiUrl } from "./nativeApp";

const fromEnv = import.meta.env.VITE_API_URL as string | undefined;
const saasRootDomain = (import.meta.env.VITE_SAAS_ROOT_DOMAIN as string | undefined)?.trim().toLowerCase() ?? "";

/**
 * Dev default: same-origin (Vite proxies API to backend on :5000).
 * Set VITE_API_URL explicitly to call the API directly (e.g. http://127.0.0.1:5000).
 * The installed phone app stores a lab-server URL so it can reach this PC on the LAN.
 */
const defaultDevApiUrl = "";

const resolveApiUrl = (): string => {
  const stored = getStoredApiUrl();
  if (stored) return stored;
  const trimmed = fromEnv?.trim();
  if (trimmed) return trimmed.replace(/\/$/, "");
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    const lanHost =
      host.startsWith("192.168.") || host.startsWith("10.") || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);
    // Phone opened the live field app from this PC. Talk to the API on the same host.
    if (lanHost) return `${window.location.protocol}//${host}:5000`;
  }
  if (import.meta.env.DEV) return defaultDevApiUrl;
  // Production SPA served by nginx — API & Socket.IO on the same host
  if (typeof window !== "undefined") return window.location.origin;
  return "";
};

export const env = {
  get apiUrl(): string {
    return resolveApiUrl();
  },
  /** e.g. `example.com` — only `{tenant}.example.com` hosts map to a tenant (mirrors backend SAAS_ROOT_DOMAIN). */
  saasRootDomain
} as const;
