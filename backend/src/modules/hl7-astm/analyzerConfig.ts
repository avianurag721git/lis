import { createHash, timingSafeEqual } from "crypto";
import { env } from "../../config/env";

/**
 * Analyzer gateway configuration (all env, parsed once):
 * - ANALYZER_TCP_HOST: bind address for the TCP gateway (default 127.0.0.1).
 * - ANALYZER_TENANT_MAP: `ip=tenantId,ip2=tenantId2` — each analyzer source IP mapped to its lab.
 * - ANALYZER_ALLOWED_IPS: extra source IPs allowed to connect (they use ANALYZER_DEFAULT_TENANT_ID,
 *   only when ANALYZER_TENANT_MAP is empty — single-lab deployments).
 * - ANALYZER_DEVICE_KEYS: `tenantId:key,...` for HTTP device ingest (X-Analyzer-Key header).
 * With nothing configured only loopback clients are accepted.
 */
export const normalizeIp = (ip: string | undefined | null): string => {
  const v = (ip ?? "").trim();
  return v.startsWith("::ffff:") ? v.slice("::ffff:".length) : v;
};

const parseList = (raw: string | undefined): string[] =>
  (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const tenantByIp = new Map<string, string>();
for (const pair of parseList(process.env.ANALYZER_TENANT_MAP)) {
  const [ip, tenantId] = pair.split("=").map((s) => s.trim());
  if (ip && tenantId) tenantByIp.set(normalizeIp(ip), tenantId);
}

const allowedIps = new Set(parseList(process.env.ANALYZER_ALLOWED_IPS).map(normalizeIp));
const LOOPBACK = new Set(["127.0.0.1", "::1"]);

const deviceKeyHashes: Array<{ tenantId: string; hash: Buffer }> = [];
for (const pair of parseList(process.env.ANALYZER_DEVICE_KEYS)) {
  const idx = pair.indexOf(":");
  if (idx <= 0) continue;
  const tenantId = pair.slice(0, idx).trim();
  const key = pair.slice(idx + 1).trim();
  if (tenantId && key.length >= 24) {
    deviceKeyHashes.push({ tenantId, hash: createHash("sha256").update(key).digest() });
  }
}

export const analyzerTcpHost = (): string => process.env.ANALYZER_TCP_HOST?.trim() || "127.0.0.1";

/** Tenant for a TCP analyzer connection, or null when the source IP is not authorized. */
export const resolveAnalyzerTenantForIp = (remoteAddress: string | undefined): string | null => {
  const ip = normalizeIp(remoteAddress);
  if (!ip) return null;
  if (tenantByIp.size > 0) {
    return tenantByIp.get(ip) ?? null;
  }
  if (allowedIps.has(ip) || LOOPBACK.has(ip)) {
    return env.analyzerDefaultTenantId || null;
  }
  return null;
};

/** Tenant bound to an analyzer device key (HTTP ingest), or null. */
export const resolveAnalyzerTenantForKey = (key: string | undefined): string | null => {
  if (!key || key.length < 24) return null;
  const given = createHash("sha256").update(key).digest();
  let match: string | null = null;
  for (const entry of deviceKeyHashes) {
    if (timingSafeEqual(entry.hash, given)) match = entry.tenantId;
  }
  return match;
};
