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
/** Sunday–Saturday, the same weeks the dashboard and incentives use. */
function weekOf(dateStr: string): [string, string] {
  const start = addDays(dateStr, -utc(dateStr).getUTCDay());
  return [start, addDays(start, 6)];
}
function monthOf(year: number, month: number): [string, string] {
  return [iso(new Date(Date.UTC(year, month, 1))), iso(new Date(Date.UTC(year, month + 1, 0)))];
}

/** Text search, From/To dates and week/month shortcuts for the Expenses page — keeps the paid/unpaid tab. */
export default function ExpenseDateFilter({
  status,
  from: initialFrom,
  to: initialTo,
  q: initialQ,
  today,
}: {
  status: string;
  from: string;
  to: string;
  q: string;
  today: string;
}) {
  const router = useRouter();
  const [q, setQ] = useState(initialQ);
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const active = !!(initialFrom || initialTo || initialQ);

  function go(nextQ: string, nextFrom: string, nextTo: string) {
    const params = new URLSearchParams({ status });
    if (nextQ.trim()) params.set("q", nextQ.trim());
    if (nextFrom) params.set("from", nextFrom);
    if (nextTo) params.set("to", nextTo);
    router.push(`/expenses?${params.toString()}`);
  }

  function pick([f, t]: [string, string]) {
    setFrom(f);
    setTo(t);
    go(q, f, t);
  }

  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  const thisWeek = weekOf(today);
  const lastWeek = weekOf(addDays(thisWeek[0], -1));
  const thisMonth = monthOf(year, month);
  const lastMonth = monthOf(year, month - 1);
  // Last 24 months for the month picker, newest first.
  const monthChoices = Array.from({ length: 24 }, (_, i) => {
    const d = new Date(Date.UTC(year, month - i, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    return { value: `${y}-${String(m + 1).padStart(2, "0")}`, label: `${MONTHS[m]} ${y}`, range: monthOf(y, m) };
  });
  const selectedMonth = monthChoices.find((c) => c.range[0] === initialFrom && c.range[1] === initialTo)?.value ?? "";
  const isActive = (r: [string, string]) => r[0] === initialFrom && r[1] === initialTo;

  const presets: { label: string; range: [string, string] }[] = [
    { label: "This week", range: thisWeek },
    { label: "Last week", range: lastWeek },
    { label: "This month", range: thisMonth },
    { label: "Last month", range: lastMonth },
  ];

  return (
    <div className="no-print" style={{ marginBottom: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginBottom: 8 }}>
        {presets.map((p) => (
          <button
            key={p.label}
            type="button"
            className={`btn btn-sm ${isActive(p.range) ? "btn-primary" : "btn-ghost"}`}
            onClick={() => pick(p.range)}
          >
            {p.label}
          </button>
        ))}
        <select
          aria-label="Pick a month"
          value={selectedMonth}
          onChange={(e) => {
            const choice = monthChoices.find((c) => c.value === e.target.value);
            if (choice) pick(choice.range);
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
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go(q, from, to);
        }}
        style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end" }}
      >
        <div className="field" style={{ marginBottom: 0, flex: "1 1 200px" }}>
          <label>Search</label>
          <input
            type="search"
            value={q}
            maxLength={80}
            placeholder="e.g. diesel, rolls, a packer's name"
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label>From</label>
          <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label>To</label>
          <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </div>
        <button type="submit" className="btn btn-primary" disabled={!q.trim() && !from && !to && !active}>
          Search
        </button>
        {active && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setQ("");
              setFrom("");
              setTo("");
              go("", "", "");
            }}
          >
            Clear
          </button>
        )}
      </form>
    </div>
  );
}
