"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function iso(d: Date) {
  return d.toISOString().slice(0, 10);
}
function utc(dateStr: string) {
  return new Date(dateStr + "T00:00:00Z");
}
function addDays(dateStr: string, days: number) {
  const d = utc(dateStr);
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}
/** Sunday–Saturday, the same weeks as the "This Week" tab. */
function weekOf(dateStr: string): [string, string] {
  const start = addDays(dateStr, -utc(dateStr).getUTCDay());
  return [start, addDays(start, 6)];
}
function monthOf(year: number, month: number): [string, string] {
  return [iso(new Date(Date.UTC(year, month, 1))), iso(new Date(Date.UTC(year, month + 1, 0)))];
}

/** Last week / last month / any month / custom dates for the Reports page. */
export default function ReportPeriodPicker({ today, from, to }: { today: string; from: string; to: string }) {
  const router = useRouter();
  const [customFrom, setCustomFrom] = useState(from);
  const [customTo, setCustomTo] = useState(to);

  function go(f: string, t: string) {
    const params = new URLSearchParams({ range: "custom" });
    if (f) params.set("from", f);
    if (t) params.set("to", t);
    router.push(`/reports?${params.toString()}`);
  }

  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  const lastWeek = weekOf(addDays(weekOf(today)[0], -1));
  const lastMonth = monthOf(year, month - 1);
  const monthChoices = Array.from({ length: 24 }, (_, i) => {
    const d = new Date(Date.UTC(year, month - i, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    return { value: `${y}-${String(m + 1).padStart(2, "0")}`, label: `${MONTHS[m]} ${y}`, range: monthOf(y, m) };
  });
  const selectedMonth = monthChoices.find((c) => c.range[0] === from && c.range[1] === to)?.value ?? "";
  const isActive = (r: [string, string]) => r[0] === from && r[1] === to;

  return (
    <div className="no-print" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end", marginBottom: 14 }}>
      <button
        type="button"
        className={`btn btn-sm ${isActive(lastWeek) ? "btn-primary" : "btn-ghost"}`}
        onClick={() => go(...lastWeek)}
      >
        Last week
      </button>
      <button
        type="button"
        className={`btn btn-sm ${isActive(lastMonth) ? "btn-primary" : "btn-ghost"}`}
        onClick={() => go(...lastMonth)}
      >
        Last month
      </button>
      <select
        aria-label="Pick a month"
        value={selectedMonth}
        onChange={(e) => {
          const choice = monthChoices.find((c) => c.value === e.target.value);
          if (choice) go(...choice.range);
        }}
        style={{ width: "auto" }}
      >
        <option value="">Pick a month…</option>
        {monthChoices.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go(customFrom, customTo);
        }}
        style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end" }}
      >
        <div className="field" style={{ marginBottom: 0 }}>
          <label>From</label>
          <input type="date" value={customFrom} max={customTo || undefined} onChange={(e) => setCustomFrom(e.target.value)} />
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label>To</label>
          <input type="date" value={customTo} min={customFrom || undefined} onChange={(e) => setCustomTo(e.target.value)} />
        </div>
        <button type="submit" className="btn btn-sm btn-primary" disabled={!customFrom && !customTo}>
          Show
        </button>
      </form>
    </div>
  );
}
