import { NextRequest, NextResponse } from "next/server";
import { sendSaturdayReminder } from "@/lib/saturdayReminder";

/**
 * Triggered by Vercel Cron (see vercel.json) several times on Saturday from
 * 4pm Lagos — keeps reminding staff to enter (then approvers to approve)
 * Saturday's record until it's approved, so the weekly summary isn't late.
 */
export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization");
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const result = await sendSaturdayReminder();
  return NextResponse.json({ ok: true, ...result });
}
