"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getWalletDetails, addWalletDeposit, removeWalletDeposit, type WalletDetails } from "@/app/(app)/wallets/actions";
import type { WalletOwner } from "@/lib/wallets";
import { formatMoney } from "@/lib/money";
import { formatDay } from "@/lib/week";
import ClampText from "@/components/ui/ClampText";

const labelStyle = {
  color: "var(--text-faint)",
  fontSize: 11,
  textTransform: "uppercase" as const,
  letterSpacing: ".04em",
};

/** Wallet balance, add-deposit form and full history — inside a customer's or driver's popup. */
export default function WalletPanel({ owner }: { owner: WalletOwner }) {
  const router = useRouter();
  const [details, setDetails] = useState<WalletDetails | null>(null);
  const [adding, setAdding] = useState(false);
  const [amount, setAmount] = useState("");
  const [bankAccountId, setBankAccountId] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(owner);

  const load = useCallback(async () => {
    setDetails(await getWalletDetails(owner));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    let cancelled = false;
    getWalletDetails(owner).then((d) => {
      if (!cancelled) setDetails(d);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  async function handleAdd() {
    setBusy(true);
    setError(null);
    const result = await addWalletDeposit(owner, { amount, bankAccountId, note });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not add the deposit");
      return;
    }
    setAmount("");
    setNote("");
    setAdding(false);
    await load();
    router.refresh();
  }

  async function handleRemove(id: string, amt: number) {
    if (!window.confirm(`Remove this ${formatMoney(amt)} deposit? The wallet balance will be recalculated.`)) return;
    setBusy(true);
    setError(null);
    const result = await removeWalletDeposit(id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not remove the deposit");
      return;
    }
    await load();
    router.refresh();
  }

  if (!details) return <div style={{ fontSize: 12.5, color: "var(--text-faint)" }}>Loading wallet…</div>;
  if (!details.ok || !details.wallet) return <div className="field-error">{details.error ?? "Could not load the wallet"}</div>;
  const w = details.wallet;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={labelStyle}>Wallet</div>
      <div className="calc-box">
        <span>Balance (paid in advance)</span>
        <b style={{ color: w.balance > 0 ? "var(--green)" : undefined }}>{formatMoney(w.balance)}</b>
      </div>
      <div style={{ fontSize: 12, color: "var(--text-faint)" }}>
        {formatMoney(w.totalDeposited)} deposited · {formatMoney(w.totalUsed)} used on purchases
        {w.pendingPurchases > 0
          ? ` · ${formatMoney(w.pendingPurchases)} of purchases waiting for approval (taken from the wallet once approved)`
          : ""}
      </div>

      {adding ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, border: "1px solid var(--border)", borderRadius: 10, padding: 10 }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Amount (₦)</label>
            <input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Paid into</label>
            <select value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)}>
              <option value="">Cash (not banked)</option>
              {(details.bankAccounts ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Note (optional)</label>
            <input type="text" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Transfer ref 1234" />
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button type="button" className="btn btn-ghost" onClick={() => setAdding(false)} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="btn btn-sm btn-approve" style={{ padding: "8px 14px" }} onClick={handleAdd} disabled={busy || !amount}>
              {busy ? "Saving…" : "Add deposit"}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn-ghost" style={{ alignSelf: "flex-start" }} onClick={() => setAdding(true)}>
          + Add deposit
        </button>
      )}
      {error && <div className="field-error">{error}</div>}

      <div style={{ ...labelStyle, marginTop: 4 }}>Wallet history</div>
      {w.ledger.length === 0 ? (
        <div style={{ fontSize: 12.5, color: "var(--text-faint)" }}>No deposits or purchases yet.</div>
      ) : (
        <div className="table-wrap" style={{ maxHeight: 320, overflowY: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>What</th>
                <th>Amount</th>
                <th>From wallet</th>
                <th>Cash</th>
                <th>Balance after</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {w.ledger.map((e, i) => (
                <tr key={e.depositId ?? `p-${i}`}>
                  <td style={{ whiteSpace: "nowrap" }}>{formatDay(e.date)}</td>
                  <td>
                    {e.kind === "DEPOSIT" ? (
                      <>
                        <b style={{ color: "var(--green)" }}>Deposit</b>
                        <ClampText
                          text={`${e.bankAccountName ?? "Cash"} · by ${e.createdByName}${e.note ? ` · ${e.note}` : ""}`}
                          lines={2}
                          maxWidth={240}
                          style={{ fontSize: 11.5, color: "var(--text-faint)" }}
                        />
                      </>
                    ) : (
                      e.description
                    )}
                  </td>
                  <td>{e.kind === "DEPOSIT" ? `+${formatMoney(e.amount)}` : formatMoney(e.amount)}</td>
                  <td>{e.kind === "DEPOSIT" ? "—" : e.fromWallet > 0 ? `−${formatMoney(e.fromWallet)}` : "—"}</td>
                  <td>{e.kind === "DEPOSIT" ? "—" : e.cash > 0 ? formatMoney(e.cash) : "—"}</td>
                  <td>{formatMoney(e.balanceAfter)}</td>
                  <td>
                    {e.kind === "DEPOSIT" && details.canRemove && e.depositId && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        style={{ padding: "2px 8px", fontSize: 11.5, color: "var(--red)" }}
                        disabled={busy}
                        onClick={() => handleRemove(e.depositId!, e.amount)}
                      >
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
