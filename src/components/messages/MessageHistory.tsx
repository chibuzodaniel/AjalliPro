"use client";

import { useCallback, useEffect, useState } from "react";
import { getMessageHistory, type MessageTarget } from "@/app/(app)/messages/actions";
import type { MessageRow } from "@/lib/messageLog";
import MessageList from "./MessageList";

/** Messages sent to one customer, driver, packer or staff member — loads when shown. */
export default function MessageHistory({ target }: { target: MessageTarget }) {
  const [messages, setMessages] = useState<MessageRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(target);

  const load = useCallback(async () => {
    const result = await getMessageHistory(target);
    if (!result.ok) setError(result.error ?? "Could not load messages");
    else {
      setError(null);
      setMessages(result.messages ?? []);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    let cancelled = false;
    getMessageHistory(target).then((result) => {
      if (cancelled) return;
      if (!result.ok) setError(result.error ?? "Could not load messages");
      else setMessages(result.messages ?? []);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return (
    <div>
      <div style={{ color: "var(--text-faint)", fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 6 }}>
        Messages sent
      </div>
      {error ? (
        <div className="field-error">{error}</div>
      ) : messages === null ? (
        <div style={{ fontSize: 12.5, color: "var(--text-faint)" }}>Loading…</div>
      ) : (
        <div style={{ maxHeight: 320, overflowY: "auto" }}>
          <MessageList messages={messages} onChanged={load} />
        </div>
      )}
    </div>
  );
}
