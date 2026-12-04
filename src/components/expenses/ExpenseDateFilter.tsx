"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** From/To date search for the Expenses page — keeps the paid/unpaid tab. */
export default function ExpenseDateFilter({
  status,
  from: initialFrom,
  to: initialTo,
}: {
  status: string;
  from: string;
  to: string;
}) {
  const router = useRouter();
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const active = !!(initialFrom || initialTo);

  function go(nextFrom: string, nextTo: string) {
    const params = new URLSearchParams({ status });
    if (nextFrom) params.set("from", nextFrom);
    if (nextTo) params.set("to", nextTo);
    router.push(`/expenses?${params.toString()}`);
  }

  return (
    <form
      className="no-print"
      onSubmit={(e) => {
        e.preventDefault();
        go(from, to);
      }}
      style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end", marginBottom: 12 }}
    >
      <div className="field" style={{ marginBottom: 0 }}>
        <label>From</label>
        <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
      </div>
      <div className="field" style={{ marginBottom: 0 }}>
        <label>To</label>
        <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
      </div>
      <button type="submit" className="btn btn-primary" disabled={!from && !to}>
        Search
      </button>
      {active && (
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            setFrom("");
            setTo("");
            go("", "");
          }}
        >
          Clear dates
        </button>
      )}
    </form>
  );
}
