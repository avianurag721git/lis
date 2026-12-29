const API_URL_KEY = "dlms_api_url";

type CapacitorWindow = Window & {
  Capacitor?: { isNativePlatform?: () => boolean };
};

export const isNativeApp = (): boolean => {
  if (typeof window === "undefined") return false;
  return Boolean((window as CapacitorWindow).Capacitor?.isNativePlatform?.());
};

export const getStoredApiUrl = (): string => {
  if (typeof window === "undefined") return "";
  return (localStorage.getItem(API_URL_KEY) ?? "").trim().replace(/\/$/, "");
};

export const setStoredApiUrl = (url: string): void => {
  const trimmed = url.trim().replace(/\/$/, "");
  if (trimmed) localStorage.setItem(API_URL_KEY, trimmed);
  else localStorage.removeItem(API_URL_KEY);
};
