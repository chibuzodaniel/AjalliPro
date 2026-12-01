"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRoleSafe } from "@/lib/auth-helpers";
import { logActivity } from "@/lib/activity";
import { isSmsConfigured, sendSms } from "@/lib/sms";
import { isEmailConfigured, sendPlainEmail } from "@/lib/mail";
import { loadMessages, recordMessage, errorText, MESSAGE_VIEW_ROLES, type MessageRow, type MessageKind } from "@/lib/messageLog";

export type MessageTarget = { customerId: string } | { driverId: string } | { packerId: string } | { staffId: string };

/** Message history for one customer, driver, packer or staff member — shown on their profile. */
export async function getMessageHistory(
  target: MessageTarget
): Promise<{ ok: boolean; error?: string; messages?: MessageRow[] }> {
  const guard = await requireRoleSafe([...MESSAGE_VIEW_ROLES]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const t = target as Partial<Record<"customerId" | "driverId" | "packerId" | "staffId", string>>;
  // Exactly one id, so a crafted call can never list everything.
  const ids = [t.customerId, t.driverId, t.packerId, t.staffId].filter((v) => typeof v === "string" && v);
  if (ids.length !== 1) return { ok: false, error: "Pick one person." };
  const messages = await loadMessages({ customerId: t.customerId, driverId: t.driverId, packerId: t.packerId, staffId: t.staffId });
  return { ok: true, messages };
}

/**
 * Sends a failed message again, exactly as it was. The retry is saved as its
 * own history entry (sent or failed), and the original is marked as retried.
 */
export async function retryMessage(id: string): Promise<{ ok: boolean; error?: string }> {
  const guard = await requireRoleSafe([...MESSAGE_VIEW_ROLES]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;

  const msg = await prisma.messageLog.findUnique({ where: { id } });
  if (!msg) return { ok: false, error: "Message not found." };
  if (msg.status !== "FAILED") return { ok: false, error: "This message was already sent." };
  if (msg.retriedAt) return { ok: false, error: "This message has already been retried — retry the newer copy instead." };

  // Claim the retry first so a double click can't send it twice.
  const claimed = await prisma.messageLog.updateMany({
    where: { id, retriedAt: null },
    data: { retriedAt: new Date() },
  });
  if (claimed.count === 0) return { ok: false, error: "This message has already been retried." };

  const isEmail = msg.channel === "EMAIL";
  if (isEmail ? !isEmailConfigured() : !isSmsConfigured()) {
    await prisma.messageLog.update({ where: { id }, data: { retriedAt: null } });
    return { ok: false, error: `${isEmail ? "Email" : "SMS"} isn't configured yet.` };
  }

  let error: string | null = null;
  try {
    if (isEmail) await sendPlainEmail(msg.to, msg.recipientName, msg.subject ?? "Message from Cusica International", msg.body);
    else await sendSms(msg.to, msg.body);
  } catch (err) {
    error = errorText(err, `Could not send ${isEmail ? "email" : "SMS"}`);
  }

  await recordMessage({
    channel: isEmail ? "EMAIL" : "SMS",
    kind: msg.kind as MessageKind,
    customerId: msg.customerId,
    driverId: msg.driverId,
    packerId: msg.packerId,
    staffId: msg.staffId,
    recipientType: msg.recipientType,
    recipientName: msg.recipientName,
    to: msg.to,
    subject: msg.subject,
    body: msg.body,
    error,
    sentById: user.id,
  });
  await logActivity(
    `${user.name} retried a failed ${isEmail ? "email" : "SMS"} to "${msg.recipientName}" — ${error ? "failed again" : "sent"}.`,
    user.id
  );
  revalidatePath("/messages");
  return error ? { ok: false, error: `Retry failed: ${error}` } : { ok: true };
}
