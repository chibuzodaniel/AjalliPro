"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Modal from "@/components/ui/Modal";
import { createManualExpense } from "@/app/(app)/expenses/actions";

/** Adds a one-off expense that didn't come through a daily record. */
export default function AddExpenseButton({ today }: { today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [paid, setPaid] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close() {
    setOpen(false);
    setError(null);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const result = await createManualExpense({ date, description, amount, paid });
    setLoading(false);
    if (!result.ok) {
      setError(result.error ?? "Could not add the expense");
      return;
    }
    setDescription("");
    setAmount("");
    setPaid(false);
    setDate(today);
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <button type="button" className="btn btn-primary no-print" onClick={() => setOpen(true)}>
        + Add expense
      </button>
      {open && (
        <Modal open={open} onClose={close} title="Add expense">
          <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13.5 }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Date</label>
              <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required />
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>What was it for?</label>
              <input
                type="text"
                value={description}
                maxLength={120}
                placeholder="e.g. Generator repair, Rolls"
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Amount (₦)</label>
              <input type="number" min={1} value={amount} placeholder="0" onChange={(e) => setAmount(e.target.value)} required />
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
              <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
              Already paid in full
            </label>
            <div className="hint" style={{ margin: 0 }}>
              It shows on the Expenses page and counts in the dashboard and report totals. Left unpaid, you can record
              payments on it later like any other expense. Typing &quot;Rolls&quot; or a packing bag type name also counts
              the material bought.
            </div>
            {error && <div className="field-error">{error}</div>}
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button type="button" className="btn btn-ghost" onClick={close} disabled={loading}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? "Saving…" : "Add expense"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
