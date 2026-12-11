import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendPushToUsers, isPushConfigured } from "@/lib/push";
import { SUMMARY_ALERT_ROLES, lagosToday, weekEnding } from "@/lib/weeklySummaryAlert";

/**
 * Triggered by Vercel Cron (see vercel.json) every Saturday evening — reminds
 * Admin Staff, Admins and Super Admin to download the week's summary report.
 * The in-app bell and dashboard show the same reminder Saturday–Monday, so
 * nobody misses it if push isn't set up on their device.
 */
export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization");
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isPushConfigured()) return NextResponse.json({ ok: true, sent: 0, note: "Push isn't configured" });

  const week = weekEnding(lagosToday());
  const users = await prisma.user.findMany({
    where: { role: { in: [...SUMMARY_ALERT_ROLES] } },
    select: { id: true },
  });
  await sendPushToUsers(
    users.map((u) => u.id),
    {
      title: "Weekly summary ready",
      body: `The summary for ${week.label} is ready — open Reports and download the PDF.`,
      url: week.href,
    }
  );
  return NextResponse.json({ ok: true, sent: users.length });
}
