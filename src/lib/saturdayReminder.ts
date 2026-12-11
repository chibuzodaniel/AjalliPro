import { prisma } from "./prisma";
import { sendPushToUsers } from "./push";

/**
 * Saturday "record today early" reminder, so the weekly summary isn't held
 * up. From 4pm (Lagos) it nags everyone who records daily sales until
 * Saturday's record is in; once it's in but still pending, it nags the
 * approvers instead. Stops once it's approved (that fires the summary alert).
 */

/** Who records daily sales. */
const RECORDER_ROLES = ["SALES_STAFF", "ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"] as const;
const REMINDER_HOUR = 16; // 4pm Lagos

/** Lagos date and hour right now (the server runs in UTC). */
function lagosNow(): { date: string; hour: number; day: number } {
  const now = new Date();
  const date = now.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
  const hour = Number(now.toLocaleString("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", hour12: false }));
  return { date, hour, day: new Date(date + "T00:00:00Z").getUTCDay() };
}

export type SaturdayReminderState =
  | { kind: "none" }
  | { kind: "record"; date: string }
  | { kind: "approve"; date: string };

/** What (if anything) still needs doing on a Saturday from 4pm. */
export async function getSaturdayReminderState(): Promise<SaturdayReminderState> {
  const { date, hour, day } = lagosNow();
  if (day !== 6 || hour < REMINDER_HOUR) return { kind: "none" };
  const record = await prisma.dailyRecord.findUnique({ where: { date }, select: { status: true, archivedAt: true } });
  if (!record || record.archivedAt || record.status === "REJECTED") return { kind: "record", date };
  if (record.status === "PENDING") return { kind: "approve", date };
  return { kind: "none" };
}

/** Sent by the Saturday afternoon/evening schedule (several times, until done). */
export async function sendSaturdayReminder(): Promise<{ sent: number; state: SaturdayReminderState["kind"] }> {
  const state = await getSaturdayReminderState();
  if (state.kind === "none") return { sent: 0, state: state.kind };

  if (state.kind === "record") {
    const users = await prisma.user.findMany({ where: { role: { in: [...RECORDER_ROLES] } }, select: { id: true } });
    await sendPushToUsers(
      users.map((u) => u.id),
      {
        title: "⏰ Record today's sales now",
        body: "Saturday's daily record isn't in yet. Enter it now so the weekly summary isn't delayed.",
        url: "/daily-record",
        urgent: true,
        tag: `saturday-record-${state.date}`,
      }
    );
    return { sent: users.length, state: state.kind };
  }

  const approvers = await prisma.user.findMany({
    where: { OR: [{ role: "SUPER_ADMIN" }, { role: "ADMIN", dailyRecordApprover: true }] },
    select: { id: true },
  });
  await sendPushToUsers(
    approvers.map((u) => u.id),
    {
      title: "⏰ Approve Saturday's record",
      body: "Saturday's daily record is waiting for approval. Approve it so the weekly summary can go out.",
      url: "/approvals",
      urgent: true,
      tag: `saturday-approve-${state.date}`,
    }
  );
  return { sent: approvers.length, state: state.kind };
}
