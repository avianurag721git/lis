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

mobileReleaseRouter.get("/release", (_req, res) => {
  const host = lanAddress();
  const release = readRelease();
  res.json({
    version: release.version,
    builtAt: release.builtAt,
    apiUrl: `http://${host}:5000`,
    webUrl: `http://${host}:5174/`
  });
});
