import { formatDay } from "./week";

/** Roles that get the end-of-week "download the summary" reminder. */
export const SUMMARY_ALERT_ROLES = ["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"] as const;

export function getsSummaryAlert(role: string): boolean {
  return (SUMMARY_ALERT_ROLES as readonly string[]).includes(role);
}

/** Today's date in Lagos (the server runs in UTC). */
export function lagosToday(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface SummaryWeek {
  from: string;
  to: string;
  label: string;
  /** Reports page showing exactly that week, ready to export. */
  href: string;
}

/**
 * The week whose summary should be downloaded now, or null mid-week. Weeks
 * run Sunday to Saturday (same as the dashboard). On Saturday it's the week
 * ending today; on Sunday and Monday it's the week that just ended.
 */
export function summaryWeekToRemind(today = lagosToday()): SummaryWeek | null {
  const day = new Date(today + "T00:00:00Z").getUTCDay(); // 0 = Sunday … 6 = Saturday
  let to: string;
  if (day === 6) to = today;
  else if (day === 0) to = addDays(today, -1);
  else if (day === 1) to = addDays(today, -2);
  else return null;
  return weekEnding(to);
}

/** The Sunday–Saturday week that ends on `to` (a Saturday). */
export function weekEnding(to: string): SummaryWeek {
  const from = addDays(to, -6);
  return {
    from,
    to,
    label: `${formatDay(from)} to ${formatDay(to)}`,
    href: `/reports?range=custom&from=${from}&to=${to}`,
  };
}
