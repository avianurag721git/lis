import dns from "dns";
import https from "https";
import net, { type LookupFunction } from "net";
import { AppError } from "../errors/AppError";
import { HTTP_STATUS } from "../constants/httpStatus";

/**
 * SSRF-hardened outbound GET for user/tenant-supplied URLs (logos, signatures).
 * https only; every resolved address (pre-check and at connect time) must be public.
 */

export const LOGO_IMAGE_CONTENT_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/jpg"];

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;

const BLOCKED_HOSTNAME = /(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/i;

const unsafe = (message: string): AppError => new AppError(message, HTTP_STATUS.BAD_REQUEST, "UNSAFE_URL");

const ipv4ToInt = (ip: string): number | null => {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
};

const IPV4_BLOCKED: ReadonlyArray<[string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3]
];

const isPrivateIPv4 = (ip: string): boolean => {
  const n = ipv4ToInt(ip);
  if (n === null) return true;
  return IPV4_BLOCKED.some(([base, bits]) => {
    const b = ipv4ToInt(base)!;
    const size = 2 ** (32 - bits);
    return n >= b && n < b + size;
  });
};

const parseIPv6 = (raw: string): number[] | null => {
  let ip = raw.split("%")[0] ?? "";
  const tail: number[] = [];
  if (ip.includes(".")) {
    const idx = ip.lastIndexOf(":");
    const v4 = ipv4ToInt(ip.slice(idx + 1));
    if (v4 === null) return null;
    tail.push(Math.floor(v4 / 65536), v4 % 65536);
    ip = ip.slice(0, idx + 1);
    if (!ip.endsWith("::")) ip = ip.slice(0, -1);
  }
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const toHextets = (s: string): number[] | null => {
    if (s === "") return [];
    const out: number[] = [];
    for (const h of s.split(":")) {
      if (!/^[0-9a-f]{1,4}$/i.test(h)) return null;
      out.push(parseInt(h, 16));
    }
    return out;
  };
  const head = toHextets(halves[0] ?? "");
  const rest = halves.length === 2 ? toHextets(halves[1] ?? "") : [];
  if (!head || !rest) return null;
  const known = head.length + rest.length + tail.length;
  if (halves.length === 1 && known !== 8) return null;
  if (known > 8) return null;
  return [...head, ...new Array<number>(8 - known).fill(0), ...rest, ...tail];
};

const embeddedV4 = (h: number[]): string =>
  [h[6]! >> 8, h[6]! & 0xff, h[7]! >> 8, h[7]! & 0xff].join(".");

const isPrivateIPv6 = (ip: string): boolean => {
  const h = parseIPv6(ip);
  if (!h) return true;
  const zeroUntil = (n: number): boolean => h.slice(0, n).every((x) => x === 0);
  if (zeroUntil(8)) return true; // ::
  if (zeroUntil(7) && h[7] === 1) return true; // ::1
  if (zeroUntil(5) && h[5] === 0xffff) return isPrivateIPv4(embeddedV4(h)); // ::ffff:a.b.c.d
  if (zeroUntil(6)) return isPrivateIPv4(embeddedV4(h)); // ::a.b.c.d (deprecated compat)
  if (h[0] === 0x64 && h[1] === 0xff9b) return isPrivateIPv4(embeddedV4(h)); // NAT64
  if (h[0] === 0x2002) {
    return isPrivateIPv4([h[1]! >> 8, h[1]! & 0xff, h[2]! >> 8, h[2]! & 0xff].join(".")); // 6to4
  }
  const first = h[0]!;
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((first & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
  if ((first & 0xff00) === 0xff00) return true; // multicast
  if (first === 0x2001 && (h[1] === 0x0db8 || h[1] === 0)) return true; // documentation, Teredo
  if (first === 0x0100 && zeroUntil(4)) return true; // 100::/64 discard
  return false;
};

export const isPrivateAddress = (address: string): boolean => {
  const family = net.isIP(address);
  if (family === 4) return isPrivateIPv4(address);
  if (family === 6) return isPrivateIPv6(address);
  return true;
};

/** Synchronous URL shape check (safe to use on save). */
export const assertSafeUrlShape = (rawUrl: string): URL => {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw unsafe("Invalid URL");
  }
  if (url.protocol !== "https:") throw unsafe("Only https URLs are allowed");
  if (url.username || url.password) throw unsafe("URLs with credentials are not allowed");
  if (url.port && url.port !== "443") throw unsafe("Only the default https port is allowed");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host || BLOCKED_HOSTNAME.test(host)) throw unsafe("Host is not allowed");
  if (net.isIP(host) && isPrivateAddress(host)) throw unsafe("Private or reserved addresses are not allowed");
  return url;
};

/** Shape check plus DNS resolution; every resolved address must be public. */
export const assertPublicHttpsUrl = async (rawUrl: string): Promise<URL> => {
  const url = assertSafeUrlShape(rawUrl);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) return url;
  let addresses: dns.LookupAddress[];
  try {
    addresses = await dns.promises.lookup(host, { all: true });
  } catch {
    throw unsafe("Host could not be resolved");
  }
  if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) {
    throw unsafe("Host resolves to a private or reserved address");
  }
  return url;
};

// Re-validates at connect time so DNS rebinding between the pre-check and the request cannot reach internal hosts.
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) {
      callback(err, "", 4);
      return;
    }
    const list = addresses as dns.LookupAddress[];
    if (list.length === 0 || list.some((a) => isPrivateAddress(a.address))) {
      const blocked: NodeJS.ErrnoException = new Error(`Blocked private address for ${hostname}`);
      blocked.code = "EBLOCKED";
      callback(blocked, "", 4);
      return;
    }
    if (options.all) {
      callback(null, list);
    } else {
      callback(null, list[0]!.address, list[0]!.family);
    }
  });
};

export type SafeFetchOptions = {
  timeoutMs?: number;
  maxBytes?: number;
  /** Lower-case media types (without parameters). Omit to accept any. */
  allowedContentTypes?: readonly string[];
  /** Each hop is re-validated. Defaults to 0 (redirects rejected). */
  maxRedirects?: number;
};

export type SafeFetchResult = { buffer: Buffer; contentType: string; finalUrl: string };

type HopResult = { redirect: string } | SafeFetchResult;

const requestOnce = (url: URL, opts: Required<SafeFetchOptions>, deadline: number): Promise<HopResult> =>
  new Promise<HopResult>((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      reject(unsafe("Request timed out"));
      return;
    }
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    const req = https.request(
      url,
      {
        method: "GET",
        lookup: guardedLookup,
        agent: false,
        headers: { Accept: opts.allowedContentTypes.length ? opts.allowedContentTypes.join(", ") : "*/*" }
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          finish(() => resolve({ redirect: next }));
          req.destroy();
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          finish(() => reject(unsafe(`Upstream responded with HTTP ${status}`)));
          req.destroy();
          return;
        }
        const contentType = String(res.headers["content-type"] ?? "")
          .split(";")[0]!
          .trim()
          .toLowerCase();
        if (opts.allowedContentTypes.length && !opts.allowedContentTypes.includes(contentType)) {
          finish(() => reject(unsafe(`Content type ${contentType || "unknown"} is not allowed`)));
          req.destroy();
          return;
        }
        const declared = Number(res.headers["content-length"] ?? 0);
        if (declared > opts.maxBytes) {
          finish(() => reject(unsafe("Response exceeds maximum size")));
          req.destroy();
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > opts.maxBytes) {
            finish(() => reject(unsafe("Response exceeds maximum size")));
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () =>
          finish(() => resolve({ buffer: Buffer.concat(chunks), contentType, finalUrl: url.toString() }))
        );
        res.on("error", (err) => finish(() => reject(err)));
      }
    );

    const timer = setTimeout(() => {
      finish(() => reject(unsafe("Request timed out")));
      req.destroy();
    }, remaining);

    req.on("error", (err: NodeJS.ErrnoException) =>
      finish(() => reject(err.code === "EBLOCKED" ? unsafe("Host resolves to a private or reserved address") : err))
    );
    req.end();
  });

export const safeFetch = async (rawUrl: string, options: SafeFetchOptions = {}): Promise<SafeFetchResult> => {
  const opts: Required<SafeFetchOptions> = {
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxBytes: options.maxBytes ?? DEFAULT_MAX_BYTES,
    allowedContentTypes: (options.allowedContentTypes ?? []).map((t) => t.toLowerCase()),
    maxRedirects: options.maxRedirects ?? 0
  };
  const deadline = Date.now() + opts.timeoutMs;
  let current = rawUrl;
  for (let hop = 0; hop <= opts.maxRedirects; hop += 1) {
    const url = await assertPublicHttpsUrl(current);
    const result = await requestOnce(url, opts, deadline);
    if (!("redirect" in result)) return result;
    current = result.redirect;
  }
  throw unsafe("Too many redirects");
};

/** Fetches a tenant logo/signature image; returns null on any failure. */
export const fetchSafeImage = async (rawUrl: string): Promise<Buffer | null> => {
  try {
    const { buffer } = await safeFetch(rawUrl, { allowedContentTypes: LOGO_IMAGE_CONTENT_TYPES });
    return buffer.length > 0 ? buffer : null;
  } catch {
    return null;
  }
};
