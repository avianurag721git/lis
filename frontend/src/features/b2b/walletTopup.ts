import { B2BFranchisee, B2BRecharge, b2bApi } from "./b2b.service";

const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

type RazorpaySuccess = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };

type RazorpayInstance = { open: () => void; on: (event: string, cb: (resp: unknown) => void) => void };

type RazorpayCtor = new (options: Record<string, unknown>) => RazorpayInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayCtor;
  }
}

let checkoutScript: Promise<RazorpayCtor> | null = null;

const loadRazorpayCheckout = (): Promise<RazorpayCtor> => {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (!checkoutScript) {
    checkoutScript = new Promise<RazorpayCtor>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = CHECKOUT_SRC;
      script.async = true;
      script.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error("Razorpay Checkout failed to load")));
      script.onerror = () => reject(new Error("Razorpay Checkout failed to load"));
      document.body.appendChild(script);
    }).catch((err: unknown) => {
      checkoutScript = null;
      throw err;
    });
  }
  return checkoutScript;
};

export const razorpayKeyId = (recharge?: B2BRecharge): string | undefined =>
  recharge?.keyId || ((import.meta.env.VITE_RAZORPAY_KEY_ID as string | undefined)?.trim() || undefined);

export type TopupOutcome =
  /** Server had no gateway keys (development only) and credited the wallet with a DEV reference. */
  | { kind: "dev-credited" }
  /** Gateway confirmed the payment and the server settled the recharge. */
  | { kind: "paid"; franchisee: B2BFranchisee }
  /** Checkout finished or was closed but the server could not settle yet; re-check with `providerOrderId`. */
  | { kind: "pending"; providerOrderId: string; reason: string }
  /** No usable gateway: no Razorpay key id, or the server returned 503. */
  | { kind: "gateway-unconfigured"; providerOrderId?: string };

export const apiErrorMessage = (err: unknown, fallback: string): string =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
  (err as { message?: string })?.message ??
  fallback;

const isStatus = (err: unknown, status: number): boolean =>
  (err as { response?: { status?: number } })?.response?.status === status;

const openCheckout = (
  Razorpay: RazorpayCtor,
  key: string,
  recharge: B2BRecharge & { providerOrderId: string },
  franchisee: B2BFranchisee
): Promise<RazorpaySuccess | null> =>
  new Promise((resolve, reject) => {
    const rzp = new Razorpay({
      key,
      order_id: recharge.providerOrderId,
      amount: recharge.amountMinor,
      currency: "INR",
      name: "B2B wallet top-up",
      description: `${franchisee.code} · ${franchisee.name}`,
      prefill: {
        ...(franchisee.email ? { email: franchisee.email } : {}),
        ...(franchisee.phone ? { contact: franchisee.phone } : {})
      },
      handler: (resp: RazorpaySuccess) => resolve(resp),
      modal: { ondismiss: () => resolve(null) }
    });
    rzp.on("payment.failed", (resp) => {
      const description = (resp as { error?: { description?: string } })?.error?.description;
      reject(new Error(description ?? "Payment failed"));
    });
    rzp.open();
  });

/** Verifies a recharge with the server; a 409 means the gateway has not marked it paid yet. */
export const checkTopup = async (franchiseeId: string, providerOrderId: string): Promise<TopupOutcome> => {
  try {
    const franchisee = await b2bApi.confirmRecharge(franchiseeId, providerOrderId);
    return { kind: "paid", franchisee };
  } catch (err) {
    if (isStatus(err, 409)) {
      return { kind: "pending", providerOrderId, reason: apiErrorMessage(err, "Payment not completed yet") };
    }
    throw err;
  }
};

/** Creates the server recharge, runs Razorpay Checkout for its order, then has the server verify it. */
export const startWalletTopup = async (franchisee: B2BFranchisee, amountMinor: number): Promise<TopupOutcome> => {
  let recharge: B2BRecharge;
  try {
    recharge = await b2bApi.recharge(franchisee.id, amountMinor, "RAZORPAY");
  } catch (err) {
    if (isStatus(err, 503)) return { kind: "gateway-unconfigured" };
    throw err;
  }
  if (recharge.mock) return { kind: "dev-credited" };
  const providerOrderId = recharge.providerOrderId ?? recharge.paymentIntentId;
  const key = razorpayKeyId(recharge);
  if (!providerOrderId || !key) {
    return { kind: "gateway-unconfigured", ...(providerOrderId ? { providerOrderId } : {}) };
  }

  const Razorpay = await loadRazorpayCheckout();
  const result = await openCheckout(Razorpay, key, { ...recharge, providerOrderId }, franchisee);
  if (!result) {
    return { kind: "pending", providerOrderId, reason: "Checkout closed before payment completed." };
  }
  return checkTopup(franchisee.id, providerOrderId);
};

/**
 * Development helper: the server credits instantly only when it has no gateway keys. If a gateway is
 * configured, the created order is returned as pending instead of being faked as paid.
 */
export const devCreditWallet = async (franchiseeId: string, amountMinor: number): Promise<TopupOutcome> => {
  const recharge = await b2bApi.recharge(franchiseeId, amountMinor, "RAZORPAY");
  if (recharge.mock) return { kind: "dev-credited" };
  const providerOrderId = recharge.providerOrderId ?? recharge.paymentIntentId ?? "";
  return {
    kind: "pending",
    providerOrderId,
    reason: "Server has a payment gateway configured, so no dev credit was applied. Complete checkout instead."
  };
};
