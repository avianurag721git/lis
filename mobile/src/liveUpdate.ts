import { env } from "@lis/utils/env";
import { isNativeApp } from "@lis/utils/nativeApp";

const VERSION_KEY = "dlms_mobile_release";

type ReleaseInfo = {
  version?: string;
  webUrl?: string;
  apiUrl?: string;
};

const readRelease = async (apiUrl: string): Promise<ReleaseInfo | null> => {
  const response = await fetch(`${apiUrl.replace(/\/$/, "")}/mobile/release`, { cache: "no-store" });
  if (!response.ok) return null;
  return (await response.json()) as ReleaseInfo;
};

/** Bundled APK jumps to the live field app on this PC so later UI builds do not need a new install. */
export const applyLiveUpdate = async (): Promise<void> => {
  const apiUrl = env.apiUrl;
  if (!apiUrl) return;
  try {
    const release = await readRelease(apiUrl);
    if (!release?.webUrl || !release.version) return;
    const liveOrigin = new URL(release.webUrl).origin;
    const onLiveApp = window.location.origin === liveOrigin;
    const previous = localStorage.getItem(VERSION_KEY);
    localStorage.setItem(VERSION_KEY, release.version);
    if (isNativeApp() && !onLiveApp) {
      window.location.replace(release.webUrl);
      await new Promise(() => undefined);
      return;
    }
    if (onLiveApp && previous && previous !== release.version) {
      window.location.reload();
      await new Promise(() => undefined);
    }
  } catch {
    // Stay on the bundled app when the lab server is unreachable.
  }
};

export const watchLiveUpdate = (): void => {
  window.setInterval(() => {
    void applyLiveUpdate();
  }, 20000);
};
