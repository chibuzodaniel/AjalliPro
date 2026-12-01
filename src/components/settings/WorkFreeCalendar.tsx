"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { markWorkFreeDays, unmarkWorkFreeDay, markSundayWorking } from "@/app/(app)/daily-record/actions";
import { formatDay } from "@/lib/week";

export interface WorkFreeDayRow {
  id: string;
  date: string;
  reason: string | null;
  working: boolean;
  createdByName: string;
}

export interface CalendarRecord {
  date: string;
  status: string;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function pad(n: number) {
  return String(n).padStart(2, "0");
}
function isSunday(dateStr: string) {
  return new Date(dateStr + "T00:00:00Z").getUTCDay() === 0;
}
function monthLabel(year: number, month: number) {
  return new Date(Date.UTC(year, month, 1)).toLocaleDateString("en-NG", { month: "long", year: "numeric", timeZone: "UTC" });
}

type DayKind = "approved" | "pending" | "free" | "sunday" | "workingSunday" | "open";

const KIND_STYLE: Record<DayKind, { bg: string; fg: string; label: string }> = {
  approved: { bg: "color-mix(in srgb, var(--green) 18%, transparent)", fg: "var(--green)", label: "Recorded" },
  pending: { bg: "color-mix(in srgb, var(--amber) 18%, transparent)", fg: "var(--amber)", label: "Pending" },
  free: { bg: "color-mix(in srgb, var(--accent) 22%, transparent)", fg: "var(--accent)", label: "Work-free" },
  sunday: { bg: "color-mix(in srgb, var(--accent) 10%, transparent)", fg: "var(--text-dim)", label: "Sunday off" },
  workingSunday: { bg: "color-mix(in srgb, var(--teal) 16%, transparent)", fg: "var(--teal)", label: "Working" },
  open: { bg: "transparent", fg: "var(--text-faint)", label: "" },
};

export default function WorkFreeCalendar({
  days,
  records,
  today,
  canEdit,
}: {
  days: WorkFreeDayRow[];
  records: CalendarRecord[];
  today: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [month, setMonth] = useState(Number(today.slice(5, 7)) - 1);
  const [selected, setSelected] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dayByDate = useMemo(() => new Map(days.map((d) => [d.date, d])), [days]);
  const recordByDate = useMemo(() => new Map(records.map((r) => [r.date, r])), [records]);

  function kindOf(date: string): DayKind {
    const rec = recordByDate.get(date);
    if (rec) return rec.status === "APPROVED" ? "approved" : "pending";
    const row = dayByDate.get(date);
    if (isSunday(date)) return row?.working ? "workingSunday" : row ? "free" : "sunday";
    return row ? "free" : "open";
  }

  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${year}-${pad(month + 1)}-${pad(i + 1)}`),
  ];

  function shiftMonth(delta: number) {
    const d = new Date(Date.UTC(year, month + delta, 1));
    setYear(d.getUTCFullYear());
    setMonth(d.getUTCMonth());
    setSelected(null);
    setError(null);
  }

  function pick(date: string) {
    setSelected(date === selected ? null : date);
    setReason("");
    setError(null);
  }

  async function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setLoading(true);
    setError(null);
    const result = await action();
    setLoading(false);
    if (!result.ok) {
      setError(result.error ?? "Could not save");
      return;
    }
    setReason("");
    router.refresh();
  }

  const sel = selected;
  const selKind = sel ? kindOf(sel) : null;
  const selRow = sel ? dayByDate.get(sel) : undefined;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10 }}>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => shiftMonth(-1)} aria-label="Previous month">
          ‹ Prev
        </button>
        <b style={{ fontSize: 15 }}>{monthLabel(year, month)}</b>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => shiftMonth(1)} aria-label="Next month">
          Next ›
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 4 }}>
        {WEEKDAYS.map((w) => (
          <div key={w} style={{ textAlign: "center", fontSize: 11.5, color: "var(--text-faint)", padding: "4px 0" }}>
            {w}
          </div>
        ))}
        {cells.map((date, i) => {
          if (!date) return <div key={`blank-${i}`} />;
          const kind = kindOf(date);
          const style = KIND_STYLE[kind];
          const isToday = date === today;
          const isSelected = date === selected;
          return (
            <button
              key={date}
              type="button"
              onClick={() => pick(date)}
              title={`${formatDay(date)}${style.label ? ` — ${style.label}` : ""}`}
              style={{
                minHeight: 52,
                padding: "6px 4px",
                borderRadius: 8,
                border: isSelected ? "2px solid var(--accent)" : `1px solid ${isToday ? "var(--text-dim)" : "var(--border)"}`,
                background: style.bg,
                color: "var(--text)",
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 2,
                font: "inherit",
                minWidth: 0,
              }}
            >
              <span style={{ fontSize: 13.5, fontWeight: isToday ? 700 : 500 }}>{Number(date.slice(8))}</span>
              {style.label && (
                <span
                  style={{
                    fontSize: 9.5,
                    color: style.fg,
                    lineHeight: 1.1,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    maxWidth: "100%",
                  }}
                >
                  {style.label}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 10, fontSize: 11.5, color: "var(--text-dim)" }}>
        {(["free", "sunday", "workingSunday", "approved", "pending"] as DayKind[]).map((k) => (
          <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 12, height: 12, borderRadius: 3, background: KIND_STYLE[k].bg, border: "1px solid var(--border)" }} />
            {k === "sunday" ? "Sunday (off by default)" : k === "workingSunday" ? "Sunday worked" : KIND_STYLE[k].label}
          </span>
        ))}
      </div>

      {sel && selKind && (
        <div className="calc-box" style={{ flexDirection: "column", alignItems: "stretch", gap: 8, marginTop: 14 }}>
          <b>{formatDay(sel)}</b>
          {selKind === "approved" || selKind === "pending" ? (
            <span style={{ fontSize: 13 }}>
              This day has a daily record{selKind === "pending" ? " waiting for approval" : ""}, so it&apos;s a working day.
            </span>
          ) : selKind === "sunday" ? (
            <>
              <span style={{ fontSize: 13 }}>Sundays are work-free by default — no record is needed.</span>
              {canEdit && (
                <div>
                  <button type="button" className="btn btn-sm btn-ghost" disabled={loading} onClick={() => run(() => markSundayWorking(sel))}>
                    {loading ? "Saving…" : "Mark as a working day"}
                  </button>
                </div>
              )}
            </>
          ) : selKind === "workingSunday" ? (
            <>
              <span style={{ fontSize: 13 }}>
                Marked as a working day by {selRow?.createdByName} — it needs a daily record like any other day.
              </span>
              {canEdit && selRow && (
                <div>
                  <button type="button" className="btn btn-sm btn-ghost" disabled={loading} onClick={() => run(() => unmarkWorkFreeDay(selRow.id))}>
                    {loading ? "Saving…" : "Make it work-free again"}
                  </button>
                </div>
              )}
            </>
          ) : selKind === "free" ? (
            <>
              <span style={{ fontSize: 13 }}>
                Work-free{selRow?.reason ? ` — ${selRow.reason}` : ""}. Marked by {selRow?.createdByName}.
              </span>
              {canEdit && selRow && (
                <div>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    disabled={loading}
                    onClick={() => run(() => (isSunday(sel) ? markSundayWorking(sel) : unmarkWorkFreeDay(selRow.id)))}
                  >
                    {loading ? "Saving…" : "Make it a working day"}
                  </button>
                </div>
              )}
            </>
          ) : canEdit ? (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div className="field" style={{ marginBottom: 0, flex: "1 1 180px" }}>
                <label>Reason (optional)</label>
                <input
                  type="text"
                  value={reason}
                  maxLength={120}
                  placeholder="e.g. Public holiday"
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
              <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => run(() => markWorkFreeDays([sel], reason))}>
                {loading ? "Saving…" : "Mark as work-free"}
              </button>
            </div>
          ) : (
            <span style={{ fontSize: 13 }}>A working day.</span>
          )}
          {error && <div className="field-error">{error}</div>}
        </div>
      )}
    </div>
  );
}
