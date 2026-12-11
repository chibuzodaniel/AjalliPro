import { prisma } from "./prisma";
import { sendPushToUsers } from "./push";
import { formatDay } from "./week";

/**
 * End-of-week "download the summary" alert. It fires once Saturday's daily
 * record is approved (whenever that happens), once per week: a push to Admin
 * Staff, Admins and Super Admin, plus a bell item and dashboard banner for
 * the next few days.
 */

/** Roles that get the alert. */
export const SUMMARY_ALERT_ROLES = ["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"] as const;

/** How long the bell item and dashboard banner stay up after the alert fires. */
const SHOW_FOR_MS = 3 * 24 * 60 * 60 * 1000;

export function getsSummaryAlert(role: string): boolean {
  return (SUMMARY_ALERT_ROLES as readonly string[]).includes(role);
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isSaturday(dateStr: string): boolean {
  return new Date(dateStr + "T00:00:00Z").getUTCDay() === 6;
}

export interface SummaryWeek {
  from: string;
  to: string;
  label: string;
  /** Reports page showing exactly that week, ready to export. */
  href: string;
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

/**
 * Call after a daily record becomes APPROVED. If it's a Saturday's record and
 * this week hasn't been alerted yet, records the alert and pushes it. Never throws.
 */
export async function alertWeeklySummaryIfSaturday(record: { date: string; status: string }): Promise<void> {
  if (record.status !== "APPROVED" || !isSaturday(record.date)) return;
  try {
    // The unique weekEnd makes this once per week, even if the record is approved again later.
    const created = await prisma.weeklySummaryAlert.createMany({ data: [{ weekEnd: record.date }], skipDuplicates: true });
    if (created.count === 0) return;
    const week = weekEnding(record.date);
    const users = await prisma.user.findMany({
      where: { role: { in: [...SUMMARY_ALERT_ROLES] } },
      select: { id: true },
    });
    await sendPushToUsers(
      users.map((u) => u.id),
      {
        title: "Weekly summary ready",
        body: `Saturday's record is approved — the summary for ${week.label} is ready to download.`,
        url: week.href,
      }
    );
  } catch (err) {
    console.error("alertWeeklySummaryIfSaturday failed", err);
  }
}

/** The week to show in the bell and on the dashboard, while its alert is recent. */
export async function getActiveSummaryAlert(): Promise<SummaryWeek | null> {
  const latest = await prisma.weeklySummaryAlert.findFirst({
    where: { createdAt: { gte: new Date(Date.now() - SHOW_FOR_MS) } },
    orderBy: { weekEnd: "desc" },
  });
  return latest ? weekEnding(latest.weekEnd) : null;
}
