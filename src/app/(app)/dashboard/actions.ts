"use server";

import { prisma } from "@/lib/prisma";
import { requireRoleSafe } from "@/lib/auth-helpers";
import { logActivity } from "@/lib/activity";
import { revalidatePath } from "next/cache";
import { isSmsConfigured, sendSms } from "@/lib/sms";
import { recordMessage, errorText } from "@/lib/messageLog";
import { timeOfDayGreeting } from "@/lib/greeting";
import { announcementSchema } from "@/lib/validation/announcement";

export interface AnnouncementResult {
  ok: boolean;
  sent: number;
  failed: number;
  skipped: number;
  error?: string;
}

type RecipientType = "STAFF" | "DRIVER" | "CUSTOMER" | "PACKER";
type Recipient = { id: string; name: string; phone: string | null; type: RecipientType };
const withType =
  (type: RecipientType) =>
  (rows: { id: string; name: string; phone: string | null }[]): Recipient[] =>
    rows.map((r) => ({ ...r, type }));

const AUDIENCE_LABEL: Record<string, string> = {
  STAFF: "Staff",
  DRIVERS: "Drivers",
  CUSTOMERS: "Customers",
  PACKERS: "Packers",
  INDIVIDUAL: "an individual",
};

async function fetchAudience(audience: "STAFF" | "DRIVERS" | "CUSTOMERS" | "PACKERS"): Promise<Recipient[]> {
  switch (audience) {
    case "STAFF":
      return prisma.user.findMany({ select: { id: true, name: true, phone: true } }).then(withType("STAFF"));
    case "DRIVERS":
      return prisma.driver.findMany({ select: { id: true, name: true, phone: true } }).then(withType("DRIVER"));
    case "CUSTOMERS":
      return prisma.customer.findMany({ select: { id: true, name: true, phone: true } }).then(withType("CUSTOMER"));
    case "PACKERS":
      return prisma.packer.findMany({ select: { id: true, name: true, phone: true } }).then(withType("PACKER"));
  }
}

async function fetchOne(
  type: "STAFF" | "DRIVER" | "CUSTOMER" | "PACKER",
  id: string
): Promise<Recipient | null> {
  const select = { id: true, name: true, phone: true } as const;
  let row: { id: string; name: string; phone: string | null } | null;
  switch (type) {
    case "STAFF":
      row = await prisma.user.findUnique({ where: { id }, select });
      break;
    case "DRIVER":
      row = await prisma.driver.findUnique({ where: { id }, select });
      break;
    case "CUSTOMER":
      row = await prisma.customer.findUnique({ where: { id }, select });
      break;
    case "PACKER":
      row = await prisma.packer.findUnique({ where: { id }, select });
      break;
  }
  return row ? { ...row, type } : null;
}

function personalize(message: string, recipientName: string): string {
  return message
    .replace(/\{\{\s*name\s*\}\}/gi, recipientName)
    .replace(/\{\{\s*greetings?\s*\}\}/gi, timeOfDayGreeting());
}

/**
 * Broadcasts (or sends one-off, via audience "INDIVIDUAL") an SMS to a
 * filtered group — Staff, Drivers, Customers, Packers, or a single picked
 * person across any of those. {{name}} and {{greeting}} are personalized
 * per recipient, not just once for the whole batch.
 */
export async function sendAnnouncement(input: unknown): Promise<AnnouncementResult> {
  const guard = await requireRoleSafe(["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, sent: 0, failed: 0, skipped: 0, error: guard.error };
  const admin = guard.user;

  if (!isSmsConfigured()) {
    return {
      ok: false,
      sent: 0,
      failed: 0,
      skipped: 0,
      error: "SMS isn't configured yet — set BULKSMSNIGERIA_API_TOKEN and BULKSMSNIGERIA_SENDER_ID in .env first.",
    };
  }

  const parsed = announcementSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, sent: 0, failed: 0, skipped: 0, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { audience, individualType, individualId, message } = parsed.data;

  let recipients: Recipient[];
  if (audience === "INDIVIDUAL") {
    if (!individualType || !individualId) {
      return { ok: false, sent: 0, failed: 0, skipped: 0, error: "Pick who this should go to." };
    }
    const one = await fetchOne(individualType, individualId);
    if (!one) return { ok: false, sent: 0, failed: 0, skipped: 0, error: "Recipient not found." };
    recipients = [one];
  } else {
    recipients = await fetchAudience(audience);
  }

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const r of recipients) {
    if (!r.phone) {
      skipped++;
      continue;
    }
    const body = personalize(message, r.name);
    const logBase = {
      channel: "SMS" as const,
      kind: (audience === "INDIVIDUAL" ? "DIRECT" : "ANNOUNCEMENT") as "DIRECT" | "ANNOUNCEMENT",
      customerId: r.type === "CUSTOMER" ? r.id : null,
      driverId: r.type === "DRIVER" ? r.id : null,
      packerId: r.type === "PACKER" ? r.id : null,
      staffId: r.type === "STAFF" ? r.id : null,
      recipientName: r.name,
      to: r.phone,
      body,
      sentById: admin.id,
    };
    try {
      await sendSms(r.phone, body);
      await recordMessage({ ...logBase, error: null });
      sent++;
    } catch (err) {
      await recordMessage({ ...logBase, error: errorText(err, "Could not send SMS") });
      failed++;
    }
  }

  await logActivity(
    `${admin.name} sent an announcement to ${AUDIENCE_LABEL[audience]} (${sent} sent${failed ? `, ${failed} failed` : ""}${skipped ? `, ${skipped} skipped` : ""}).`,
    admin.id
  );

  revalidatePath("/messages");
  return { ok: true, sent, failed, skipped };
}
