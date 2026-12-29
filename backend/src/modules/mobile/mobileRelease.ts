import { existsSync, readFileSync } from "fs";
import os from "os";
import path from "path";
import { Router } from "express";

const mobileDist = path.resolve(__dirname, "../../../../mobile/dist");

const lanAddress = (): string => {
  const ranked: Array<{ address: string; score: number }> = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    const label = name.toLowerCase();
    if (/virtual|vbox|vmware|hyper-v|bluetooth|loopback|npcap|tunnel|wsl/.test(label)) continue;
    for (const entry of entries ?? []) {
      const family = String(entry.family) === "IPv4" || String(entry.family) === "4";
      if (!family || entry.internal) continue;
      let score = 0;
      if (/wi-?fi|wlan|wireless/.test(label)) score += 100;
      if (entry.address.startsWith("192.168.1.") || entry.address.startsWith("192.168.0.")) score += 40;
      else if (entry.address.startsWith("192.168.") || entry.address.startsWith("10.")) score += 20;
      else score += 5;
      ranked.push({ address: entry.address, score });
    }
  }
  ranked.sort((a, b) => b.score - a.score);
  return ranked[0]?.address ?? "127.0.0.1";
};

const readRelease = (): { version: string; builtAt: string } => {
  const file = path.join(mobileDist, "release.json");
  if (!existsSync(file)) {
    return { version: "dev", builtAt: new Date(0).toISOString() };
  }
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { version?: string; builtAt?: string };
    return {
      version: parsed.version || "dev",
      builtAt: parsed.builtAt || new Date(0).toISOString()
    };
  } catch {
    return { version: "dev", builtAt: new Date(0).toISOString() };
  }
};

export const mobileReleaseRouter = Router();

mobileReleaseRouter.get("/release", (req, res) => {
  const release = readRelease();
  const rawHost = req.get("x-forwarded-host") || req.get("host") || "";
  const protoHeader = (req.get("x-forwarded-proto") || req.protocol || "http").split(",")[0]?.trim() || "http";
  const isLoopback = !rawHost || /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawHost);
  const baseOrigin = isLoopback ? `http://${lanAddress()}:5000` : `${protoHeader}://${rawHost}`;
  res.setHeader("Cache-Control", "no-store");
  res.json({
    version: release.version,
    builtAt: release.builtAt,
    apiUrl: baseOrigin,
    webUrl: `${baseOrigin}/mobile-app/`
  });
});
