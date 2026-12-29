import { env } from "@lis/utils/env";
import { getStoredApiUrl, isNativeApp, setStoredApiUrl } from "@lis/utils/nativeApp";

const VERSION_KEY = "dlms_mobile_release";

type ReleaseInfo = {
  version?: string;
  webUrl?: string;
  apiUrl?: string;
};

export const absorbApiQueryParam = (): void => {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  const api = params.get("api");
  if (api) {
    setStoredApiUrl(api);
    params.delete("api");
    const cleanSearch = params.toString();
    const nextUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ""}${window.location.hash}`;
    window.history.replaceState(null, "", nextUrl);
  }
};

export const getCurrentMobileVersion = (): string => {
  if (typeof window === "undefined") return "bundled";
  return localStorage.getItem(VERSION_KEY) || "bundled";
};

const readRelease = async (apiUrl: string): Promise<ReleaseInfo | null> => {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch(`${apiUrl.replace(/\/$/, "")}/mobile/release`, {
      cache: "no-store",
      signal: controller.signal
    });
    if (!response.ok) return null;
    return (await response.json()) as ReleaseInfo;
  } finally {
    window.clearTimeout(timer);
  }
};

/** Bundled APK jumps to the live field app on the lab server so later builds auto-update without reinstalling. */
export const applyLiveUpdate = async (overrideApiUrl?: string): Promise<boolean> => {
  const apiUrl = (overrideApiUrl ?? getStoredApiUrl()) || (!isNativeApp() ? env.apiUrl : "");
  if (!apiUrl || apiUrl === "https://localhost" || apiUrl === "http://localhost") return false;
  try {
    const release = await readRelease(apiUrl);
    if (!release?.webUrl || !release.version) return false;
    const liveUrl = new URL(release.webUrl);
    const onLiveApp =
      window.location.origin === liveUrl.origin && window.location.pathname.startsWith(liveUrl.pathname.replace(/\/$/, ""));
    const previous = localStorage.getItem(VERSION_KEY);
    localStorage.setItem(VERSION_KEY, release.version);
    if (isNativeApp() && !onLiveApp) {
      liveUrl.searchParams.set("api", release.apiUrl || apiUrl);
      window.location.replace(liveUrl.toString());
      return true;
    }
    if (onLiveApp && previous && previous !== release.version) {
      window.location.reload();
      return true;
    }
    return false;
  } catch {
    // Stay on the bundled app when the lab server is unreachable.
    return false;
  }
};

export const watchLiveUpdate = (): void => {
  window.setInterval(() => {
    void applyLiveUpdate();
  }, 20000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void applyLiveUpdate();
    }
  });
};
