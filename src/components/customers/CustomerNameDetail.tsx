"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Modal from "@/components/ui/Modal";
import MessageHistory from "@/components/messages/MessageHistory";
import WalletPanel from "@/components/wallets/WalletPanel";
import { formatMoney } from "@/lib/money";
import { updateCustomerDetails } from "@/app/(app)/customers/actions";

const fieldStyle: React.CSSProperties = {
  width: "100%",
  padding: "9px 11px",
  borderRadius: 8,
  background: "var(--panel-2)",
  border: "1px solid var(--border)",
  color: "var(--text)",
  fontSize: 13.5,
};

export default function CustomerNameDetail({
  customerId,
  name,
  email,
  phone,
  address,
  pricePerBag,
  weeklyBags,
  yearlyBags,
  canEdit,
  canSetPricing,
}: {
  customerId: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  pricePerBag: number;
  weeklyBags: number;
  yearlyBags: number;
  canEdit?: boolean;
  /** Admin/Super Admin — the price field shows in the edit form. */
  canSetPricing?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [nameValue, setNameValue] = useState(name);
  const [emailValue, setEmailValue] = useState(email ?? "");
  const [phoneValue, setPhoneValue] = useState(phone ?? "");
  const [addressValue, setAddressValue] = useState(address ?? "");
  const [priceValue, setPriceValue] = useState(String(pricePerBag));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function startEdit() {
    setNameValue(name);
    setEmailValue(email ?? "");
    setPhoneValue(phone ?? "");
    setAddressValue(address ?? "");
    setPriceValue(String(pricePerBag));
    setError(null);
    setEditing(true);
  }

  async function handleSave() {
    setLoading(true);
    setError(null);
    const result = await updateCustomerDetails(customerId, {
      name: nameValue,
      email: emailValue,
      phone: phoneValue,
      address: addressValue,
      ...(canSetPricing ? { pricePerBag: Math.max(0, Math.round(Number(priceValue) || 0)) } : {}),
    });
    setLoading(false);
    if (!result.ok) {
      setError(result.error ?? "Could not save");
      return;
    }
    setEditing(false);
    router.refresh();
  }

  return (
    <>
      <div>
        <button
          onClick={() => setOpen(true)}
          style={{ background: "none", border: "none", color: "var(--accent)", cursor: "pointer", padding: 0, font: "inherit", textDecoration: "underline" }}
        >
          {name}
        </button>
        {canEdit && (
          <button
            className="icon-btn no-print"
            title="Edit customer details"
            style={{ marginLeft: 6 }}
            onClick={() => {
              startEdit();
              setOpen(true);
            }}
          >
            ✎
          </button>
        )}
        {address && <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>{address}</div>}
      </div>
      <Modal open={open} onClose={() => { setOpen(false); setEditing(false); }} title={editing ? `Edit — ${name}` : name}>
        {editing ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13.5 }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Name</label>
              <input type="text" value={nameValue} onChange={(e) => setNameValue(e.target.value)} style={fieldStyle} />
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Phone</label>
              <input type="tel" value={phoneValue} onChange={(e) => setPhoneValue(e.target.value)} style={fieldStyle} />
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Email</label>
              <input type="email" value={emailValue} onChange={(e) => setEmailValue(e.target.value)} style={fieldStyle} />
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Address</label>
              <input type="text" value={addressValue} onChange={(e) => setAddressValue(e.target.value)} style={fieldStyle} />
            </div>
            {canSetPricing && (
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Price per bag for truck deliveries (₦) — 0 uses the factory price</label>
                <input type="number" min={0} value={priceValue} onChange={(e) => setPriceValue(e.target.value)} style={fieldStyle} />
              </div>
            )}
            {error && <div className="field-error">{error}</div>}
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button className="btn btn-ghost" onClick={() => setEditing(false)} disabled={loading}>
                Cancel
              </button>
              <button className="btn btn-sm btn-approve" style={{ padding: "10px 18px" }} onClick={handleSave} disabled={loading}>
                {loading ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 13.5 }}>
            <div>
              <div style={{ color: "var(--text-faint)", fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em" }}>
                Phone
              </div>
              <div>{phone || "Not available"}</div>
            </div>
            <div>
              <div style={{ color: "var(--text-faint)", fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em" }}>
                Address
              </div>
              <div>{address || "Not available"}</div>
            </div>
            <div>
              <div style={{ color: "var(--text-faint)", fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em" }}>
                Email
              </div>
              <div>{email || "Not available"}</div>
            </div>
            <div className="calc-box">
              <span>Price / bag (truck deliveries)</span>
              <b>{pricePerBag > 0 ? formatMoney(pricePerBag) : "Not set — uses factory price"}</b>
            </div>
            <div className="calc-box">
              <span>This week / year-to-date</span>
              <b>
                {weeklyBags} / {yearlyBags} bags
              </b>
            </div>
            {canEdit && (
              <button className="btn btn-ghost" style={{ alignSelf: "flex-start" }} onClick={startEdit}>
                Edit details
              </button>
            )}
            {canEdit && open && <WalletPanel owner={{ customerId }} />}
            {canEdit && open && <MessageHistory target={{ customerId }} />}
          </div>
        )}
      </Modal>
    </>
  );
}
