"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Modal from "@/components/ui/Modal";
import { getPackerProductionBreakdown, updatePackerDetails, type PackerProductionDay } from "@/app/(app)/packers/actions";
import { formatMoney } from "@/lib/money";

const labelStyle = {
  color: "var(--text-faint)",
  fontSize: 11,
  textTransform: "uppercase" as const,
  letterSpacing: ".04em",
};

export default function PackerNameDetail({
  packerId,
  name,
  phone,
  bagsPacked,
  owing,
  paid,
  balanceAdjustment,
  canAdjust,
  canEdit,
}: {
  packerId: string;
  name: string;
  phone: string | null;
  bagsPacked: number;
  owing: number;
  paid: number;
  balanceAdjustment: number;
  /** Super Admin — the balance adjustment shows in the edit form. */
  canAdjust?: boolean;
  /** Admin Staff and up can edit the packer's details. */
  canEdit?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [days, setDays] = useState<PackerProductionDay[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [nameValue, setNameValue] = useState(name);
  const [phoneValue, setPhoneValue] = useState(phone ?? "");
  const [adjustmentValue, setAdjustmentValue] = useState(String(balanceAdjustment));
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const canEditAnything = canEdit || canAdjust;

  function startEdit() {
    setNameValue(name);
    setPhoneValue(phone ?? "");
    setAdjustmentValue(String(balanceAdjustment));
    setEditError(null);
    setEditing(true);
  }

  async function handleSave() {
    setSaving(true);
    setEditError(null);
    const result = await updatePackerDetails(packerId, {
      name: nameValue,
      phone: phoneValue,
      ...(canAdjust ? { balanceAdjustment: Math.round(Number(adjustmentValue) || 0) } : {}),
    });
    setSaving(false);
    if (!result.ok) {
      setEditError(result.error ?? "Could not save");
      return;
    }
    setEditing(false);
    router.refresh();
  }

  async function handleOpen() {
    setOpen(true);
    if (days !== null) return;
    setLoading(true);
    setError(null);
    try {
      setDays(await getPackerProductionBreakdown(packerId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load production history");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <button
          onClick={handleOpen}
          style={{ background: "none", border: "none", color: "var(--accent)", cursor: "pointer", padding: 0, font: "inherit", textDecoration: "underline" }}
        >
          {name}
        </button>
        {canEditAnything && (
          <button
            type="button"
            className="icon-btn no-print"
            title="Edit packer details"
            onClick={() => {
              handleOpen();
              startEdit();
            }}
          >
            ✎
          </button>
        )}
      </span>
      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          setEditing(false);
        }}
        title={editing ? `Edit — ${name}` : name}
        maxWidth={460}
      >
        {editing ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13.5 }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Name</label>
              <input type="text" value={nameValue} maxLength={80} onChange={(e) => setNameValue(e.target.value)} />
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Phone</label>
              <input type="tel" value={phoneValue} onChange={(e) => setPhoneValue(e.target.value)} />
            </div>
            {canAdjust && (
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Balance adjustment (₦) — positive adds to what&apos;s owing, negative reduces it</label>
                <input type="number" value={adjustmentValue} onChange={(e) => setAdjustmentValue(e.target.value)} />
              </div>
            )}
            <div className="hint" style={{ margin: 0 }}>
              Their past production and pay stay with them. After a rename, type the new name on the Daily Record form.
            </div>
            {editError && <div className="field-error">{editError}</div>}
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button className="btn btn-ghost" onClick={() => setEditing(false)} disabled={saving}>
                Cancel
              </button>
              <button
                className="btn btn-sm btn-approve"
                style={{ padding: "10px 18px" }}
                onClick={handleSave}
                disabled={saving || !nameValue.trim()}
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 13.5 }}>
            <div>
              <div style={labelStyle}>Phone</div>
              <div>{phone || "Not available"}</div>
            </div>
            <div className="calc-box">
              <span>Bags packed</span>
              <b>{bagsPacked}</b>
            </div>
            <div className="calc-box">
              <span>Amount owing</span>
              <b style={{ color: owing > 0 ? "var(--red)" : undefined }}>{formatMoney(owing)}</b>
            </div>
            <div className="calc-box">
              <span>Amount paid</span>
              <b>{formatMoney(paid)}</b>
            </div>
            {balanceAdjustment !== 0 && (
              <div className="calc-box">
                <span>Balance adjustment</span>
                <b>{formatMoney(balanceAdjustment)}</b>
              </div>
            )}
            {canEditAnything && (
              <button className="btn btn-ghost" style={{ alignSelf: "flex-start" }} onClick={startEdit}>
                Edit details
              </button>
            )}

            <div>
              <div style={{ ...labelStyle, marginBottom: 6 }}>Production by day</div>
              {loading && <div className="empty">Loading…</div>}
              {error && <div className="field-error">{error}</div>}
              {days && days.length === 0 && <div className="empty">No production recorded yet.</div>}
              {days && days.length > 0 && (
                <div className="table-wrap" style={{ maxHeight: 260, overflowY: "auto" }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Bags</th>
                        <th>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {days.map((d, i) => (
                        <tr key={i}>
                          <td>{d.date}</td>
                          <td>{d.bags}</td>
                          <td>{formatMoney(d.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
