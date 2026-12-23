import axios from "axios";
import { env } from "../../utils/env";

export type KioskCatalog = {
  tests: Array<{ id: string; name: string; code: string | null; priceMinor: number }>;
  packages: Array<{ id: string; name: string; code: string | null; priceMinor: number }>;
};

export type QueueToken = {
  id: string;
  tokenLabel: string;
  queueNumber: number;
  amountMinor: number;
  paymentStatus: string;
  orderId: string;
};

export type KioskPaymentClaim = {
  token: QueueToken;
  paymentVerification: "VERIFIED" | "PENDING_DESK_VERIFICATION";
};

const KIOSK_KEY_STORAGE = "lis.kioskDeviceKey";

/**
 * The kiosk device key is provisioned by a lab admin as `?k=<key>` on the kiosk URL. It is moved into
 * localStorage on first load and stripped from the address bar so it is not shown or shared further.
 */
const kioskDeviceKey = (): string | null => {
  const url = new URL(window.location.href);
  const fromUrl = url.searchParams.get("k");
  if (fromUrl) {
    window.localStorage.setItem(KIOSK_KEY_STORAGE, fromUrl);
    url.searchParams.delete("k");
    window.history.replaceState(window.history.state, "", url.toString());
    return fromUrl;
  }
  return window.localStorage.getItem(KIOSK_KEY_STORAGE);
};

export const isKioskProvisioned = (): boolean => Boolean(kioskDeviceKey());

const deviceHeaders = (): Record<string, string> => {
  const key = kioskDeviceKey();
  return key ? { "x-kiosk-key": key } : {};
};

export const kioskApi = {
  async catalog(): Promise<KioskCatalog> {
    const { data } = await axios.get<{ success: boolean; data: KioskCatalog }>(`${env.apiUrl}/api/kiosk/catalog`, {
      headers: deviceHeaders()
    });
    return data.data;
  },

  async book(input: {
    mobile: string;
    patientName?: string;
    testIds: string[];
  }): Promise<{ order: { orderNumber: string; netAmountMinor: number }; token: QueueToken; upiUri: string | null }> {
    const { data } = await axios.post(`${env.apiUrl}/api/kiosk/book`, input, { headers: deviceHeaders() });
    return data.data;
  },

  /** Submits the patient's UPI reference; the desk verifies it before the bill is marked paid. */
  async confirmPayment(tokenId: string, transactionReference: string): Promise<KioskPaymentClaim> {
    const { data } = await axios.post(
      `${env.apiUrl}/api/kiosk/confirm-payment`,
      { tokenId, transactionReference },
      { headers: deviceHeaders() }
    );
    return data.data as KioskPaymentClaim;
  }
};
