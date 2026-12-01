"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { retryMessage } from "@/app/(app)/messages/actions";
import type { MessageRow } from "@/lib/messageLog";

const KIND_LABEL: Record<string, string> = {
  DIRECT: "Direct",
  ANNOUNCEMENT: "Announcement",
  WEEKLY: "Weekly summary",
  PAYMENT: "Payment notice",
};

const RECIPIENT_LABEL: Record<string, string> = {
  CUSTOMER: "customer",
  DRIVER: "driver",
  PACKER: "packer",
  STAFF: "staff",
};

function fmtWhen(iso: string) {
  return new Date(iso).toLocaleString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });
}

function StatusBadge({ m }: { m: MessageRow }) {
  const sent = m.status === "SENT";
  const color = sent ? "var(--green)" : m.retriedAt ? "var(--text-faint)" : "var(--red)";
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 8px",
        borderRadius: 999,
        fontSize: 11,
        fontWeight: 600,
        color,
        background: `color-mix(in srgb, ${color} 16%, transparent)`,
        whiteSpace: "nowrap",
      }}
    >
      {sent ? "✓ Sent" : m.retriedAt ? "Failed · retried" : "✕ Failed"}
    </span>
  );
}

/**
 * Message history list. `showRecipient` adds who it went to (the all-messages
 * page); a profile popup leaves it off. `onChanged` runs after a retry.
 */
export default function MessageList({
  messages,
  showRecipient,
  onChanged,
}: {
  messages: MessageRow[];
  showRecipient?: boolean;
  onChanged?: () => void;
}) {
  const router = useRouter();
  const [retrying, setRetrying] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  async function handleRetry(id: string) {
    setRetrying(id);
    setErrors((e) => ({ ...e, [id]: "" }));
    const result = await retryMessage(id);
    setRetrying(null);
    if (!result.ok) setErrors((e) => ({ ...e, [id]: result.error ?? "Retry failed" }));
    if (onChanged) onChanged();
    else router.refresh();
  }

  if (messages.length === 0) return <div className="empty">No messages sent yet.</div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {messages.map((m) => {
        const long = m.body.length > 180;
        const open = expanded[m.id];
        return (
          <div
            key={m.id}
            style={{
              border: "1px solid var(--border)",
              borderRadius: 10,
              padding: "10px 12px",
              display: "flex",
              flexDirection: "column",
              gap: 6,
              minWidth: 0,
            }}
          >
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, fontSize: 12 }}>
              <StatusBadge m={m} />
              <b style={{ fontSize: 12 }}>{m.channel === "EMAIL" ? "Email" : "SMS"}</b>
              <span style={{ color: "var(--text-dim)" }}>{KIND_LABEL[m.kind] ?? m.kind}</span>
              {showRecipient && (
                <span>
                  to <b>{m.recipientName}</b>{" "}
                  <span style={{ color: "var(--text-faint)" }}>
                    ({RECIPIENT_LABEL[m.recipientType] ?? "customer"}
                    {m.recipientExists ? "" : ", deleted"})
                  </span>
                </span>
              )}
              <span style={{ color: "var(--text-faint)" }}>{m.to}</span>
              <span style={{ marginLeft: "auto", color: "var(--text-faint)" }}>{fmtWhen(m.createdAt)}</span>
            </div>
            {m.subject && <div style={{ fontSize: 12.5, fontWeight: 600 }}>{m.subject}</div>}
            <div style={{ fontSize: 13, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {long && !open ? `${m.body.slice(0, 180)}…` : m.body}
              {long && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ marginLeft: 6, padding: "0 6px", fontSize: 11.5 }}
                  onClick={() => setExpanded((x) => ({ ...x, [m.id]: !open }))}
                >
                  {open ? "Less" : "More"}
                </button>
              )}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, fontSize: 11.5, color: "var(--text-faint)" }}>
              <span>Sent by {m.sentByName ?? "—"}</span>
              {m.status === "FAILED" && m.error && (
                <span style={{ color: "var(--red)", overflowWrap: "anywhere" }}>Reason: {m.error}</span>
              )}
              {m.status === "FAILED" && !m.retriedAt && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ marginLeft: "auto" }}
                  disabled={retrying === m.id}
                  onClick={() => handleRetry(m.id)}
                >
                  {retrying === m.id ? "Retrying…" : "↻ Retry"}
                </button>
              )}
            </div>
            {errors[m.id] && <div className="field-error">{errors[m.id]}</div>}
          </div>
        );
      })}
    </div>
  );
}
