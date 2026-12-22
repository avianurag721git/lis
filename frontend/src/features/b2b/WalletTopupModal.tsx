import { FormEvent, useState } from "react";
import { Modal } from "../../components/Modal";
import { NumberField } from "../../components/NumberField";
import { B2BFranchisee } from "./b2b.service";
import { apiErrorMessage, checkTopup, devCreditWallet, startWalletTopup, TopupOutcome } from "./walletTopup";

type Props = {
  franchisee: B2BFranchisee;
  open: boolean;
  onClose: () => void;
  onCredited: () => void;
};

export const WalletTopupModal = ({ franchisee, open, onClose, onCredited }: Props): JSX.Element | null => {
  const [rupees, setRupees] = useState(1000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);

  const handleOutcome = (outcome: TopupOutcome): void => {
    switch (outcome.kind) {
      case "paid":
        setPendingOrderId(null);
        onCredited();
        onClose();
        return;
      case "dev-credited":
        setPendingOrderId(null);
        setInfo("Development credit applied (server has no payment gateway keys).");
        onCredited();
        return;
      case "pending":
        setPendingOrderId(outcome.providerOrderId || null);
        setInfo(outcome.reason);
        return;
      case "gateway-unconfigured":
        setPendingOrderId(null);
        setError("Payment gateway not configured. Contact the lab to enable Razorpay for wallet top-ups.");
        return;
    }
  };

  const run = async (action: () => Promise<TopupOutcome>, fallback: string): Promise<void> => {
    setBusy(true);
    setError("");
    setInfo("");
    try {
      handleOutcome(await action());
    } catch (err: unknown) {
      setError(apiErrorMessage(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  const amountMinor = Math.round(rupees * 100);

  const onSubmit = (e: FormEvent): void => {
    e.preventDefault();
    void run(() => startWalletTopup(franchisee, amountMinor), "Top-up failed");
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Wallet top-up"
      size="sm"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          {import.meta.env.DEV ? (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => void run(() => devCreditWallet(franchisee.id, amountMinor), "Dev credit failed")}
            >
              Dev credit
            </button>
          ) : null}
          {pendingOrderId ? (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => void run(() => checkTopup(franchisee.id, pendingOrderId), "Verification failed")}
            >
              Check payment
            </button>
          ) : null}
          <button type="submit" form="wallet-topup-form" className="btn btn-primary" disabled={busy}>
            {busy ? "Processing…" : "Pay with Razorpay"}
          </button>
        </>
      }
    >
      <p className="text-muted" style={{ marginTop: 0 }}>
        {franchisee.code} · current{" "}
        {new Intl.NumberFormat(undefined, { style: "currency", currency: "INR" }).format(
          franchisee.walletBalanceMinor / 100
        )}
      </p>
      <p className="text-muted" style={{ fontSize: 13 }}>
        The wallet is credited only after the lab server verifies the payment with Razorpay.
      </p>
      <form id="wallet-topup-form" onSubmit={onSubmit}>
        <div className="form-grid">
          <label className="form-label">
            Amount (₹)
            <NumberField min={100} value={rupees} onValueChange={setRupees} required />
          </label>
        </div>
        {info ? <p className="text-success">{info}</p> : null}
        {error ? <p className="text-danger">{error}</p> : null}
      </form>
    </Modal>
  );
};
