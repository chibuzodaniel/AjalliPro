import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { isApprover, roleLabel, canApproveDailyRecords } from "@/lib/roles";
import { isPushConfigured } from "@/lib/push";
import { getPendingIncentiveAwards } from "@/lib/incentiveAwards";
import AppShell from "@/components/shell/AppShell";
import NotificationBell, { type NotifItem } from "@/components/shell/NotificationBell";
import InactivityLogout from "@/components/shell/InactivityLogout";
import { getsSummaryAlert, getActiveSummaryAlert } from "@/lib/weeklySummaryAlert";
import { getSaturdayReminderState } from "@/lib/saturdayReminder";

function fmtTime(d: Date) {
  return d.toLocaleString("en-NG", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();

  const items: NotifItem[] = [];
  let pendingApprovalCount = 0;
  const approverRole = isApprover(user.role);

  const [dbUser, selfUser, pendingRecordsRaw, pendingDrivers, pendingIncentiveAwards, activity] = await Promise.all([
    approverRole
      ? prisma.user.findUnique({ where: { id: user.id }, select: { dailyRecordApprover: true } })
      : Promise.resolve(null),
    prisma.user.findUnique({ where: { id: user.id }, select: { stayLoggedIn: true } }),
    approverRole
      ? prisma.dailyRecord.findMany({
          where: { status: "PENDING" },
          include: { createdBy: true },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
    approverRole
      ? prisma.driver.findMany({
          where: { status: "PENDING" },
          include: { createdBy: true },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
    getPendingIncentiveAwards(),
    prisma.activityLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
  ]);

  if (approverRole) {
    const canSeeDailyRecords = canApproveDailyRecords(user.role, dbUser?.dailyRecordApprover ?? false);
    const pendingRecords = canSeeDailyRecords ? pendingRecordsRaw : [];
    pendingApprovalCount = pendingRecords.length + pendingDrivers.length;

    for (const r of pendingRecords) {
      const label = roleLabel(r.createdByRole);
      items.push({
        title: `Daily record awaiting approval — ${r.date}`,
        sub: `Submitted by ${r.createdBy.name}${label ? ` (${label})` : ""}`,
        pending: true,
        href: "/approvals",
      });
    }
    for (const d of pendingDrivers) {
      items.push({
        title: `Driver "${d.name}" awaiting approval`,
        sub: `Submitted by ${d.createdBy.name}`,
        pending: true,
        href: "/approvals",
      });
    }
  }

  for (const award of pendingIncentiveAwards) {
    items.push({
      title: `🎁 ${award.name} (${award.entityType === "CUSTOMER" ? "customer" : "driver"}) reached the weekly bonus`,
      sub: `${award.weeklyBags}/${award.threshold} bags — +${award.bonusBags} bonus bags awaiting approval`,
      pending: true,
      href: `/incentives?tab=${award.entityType === "CUSTOMER" ? "customers" : "drivers"}`,
    });
  }

  // Saturday from 4pm: until Saturday's record is in (then approved), keep it at the top of the bell.
  const saturday = await getSaturdayReminderState();
  if (saturday.kind === "record") {
    items.unshift({
      title: "⏰ Record today's (Saturday's) sales now",
      sub: "The weekly summary is waiting on it",
      pending: true,
      href: "/daily-record",
    });
  } else if (saturday.kind === "approve" && approverRole) {
    items.unshift({
      title: "⏰ Approve Saturday's record",
      sub: "The weekly summary goes out once it's approved",
      pending: true,
      href: "/approvals",
    });
  }

  // Saturday's record approved: remind staff to download the weekly summary (for a few days).
  const summaryWeek = getsSummaryAlert(user.role) ? await getActiveSummaryAlert() : null;
  if (summaryWeek) {
    items.unshift({
      title: `📊 Weekly summary ready — ${summaryWeek.label}`,
      sub: "Open Reports and download the summary PDF",
      pending: true,
      href: summaryWeek.href,
    });
  }

  for (const a of activity) {
    items.push({ title: a.text, pending: false, time: fmtTime(a.createdAt) });
  }

  return (
    <>
      <InactivityLogout exempt={selfUser?.stayLoggedIn ?? false} />
      <NotificationBell items={items} />
      <AppShell
        user={{ name: user.name ?? "", role: user.role }}
        pendingApprovalCount={pendingApprovalCount}
        pushEnabled={isPushConfigured()}
      >
        {children}
      </AppShell>
    </>
  );
}
