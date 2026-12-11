"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRoleSafe } from "@/lib/auth-helpers";
import { logActivity } from "@/lib/activity";
import { customerSchema, customerPricingSchema, customerDetailsSchema, customerSmsSchema } from "@/lib/validation/customer";
import { getApprovedRecordsSorted, getAllApprovedRecordsEverSorted } from "@/lib/records";
import { computeIncentiveData, weeklyThresholdBonus } from "@/lib/incentives";
import { currentWeekKey } from "@/lib/week";
import { getWeeklyIncentiveSettings, getEmailTemplateSettings } from "@/lib/settings";
import { isEmailConfigured, sendWeeklyCustomerEmail, weeklyCustomerEmailContent } from "@/lib/mail";
import { isSmsConfigured, sendWeeklyCustomerSms, weeklyCustomerSmsText, sendSms } from "@/lib/sms";
import { recordMessage, errorText } from "@/lib/messageLog";

export async function createCustomer(input: unknown) {
  const guard = await requireRoleSafe(["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false as const, error: guard.error };
  const user = guard.user;
  const parsed = customerSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const customer = await prisma.customer.create({
    data: {
      name: parsed.data.name,
      email: parsed.data.email || null,
      phone: parsed.data.phone || null,
      address: parsed.data.address || null,
      pricePerBag: parsed.data.pricePerBag,
      createdById: user.id,
    },
  });
  await logActivity(`${user.name} added customer "${customer.name}".`, user.id);
  revalidatePath("/", "layout");
  return { ok: true as const };
}

export interface UpdateCustomerPricingResult {
  ok: boolean;
  error?: string;
}

export async function updateCustomerPricing(id: string, input: unknown): Promise<UpdateCustomerPricingResult> {
  const guard = await requireRoleSafe(["ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const parsed = customerPricingSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const customer = await prisma.customer.update({
    where: { id },
    data: { pricePerBag: parsed.data.pricePerBag },
  });
  await logActivity(`${user.name} set "${customer.name}"'s price to ₦${parsed.data.pricePerBag}/bag.`, user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface UpdateCustomerDetailsResult {
  ok: boolean;
  error?: string;
}

export async function updateCustomerDetails(id: string, input: unknown): Promise<UpdateCustomerDetailsResult> {
  const guard = await requireRoleSafe(["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const parsed = customerDetailsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const customer = await prisma.customer.findUnique({ where: { id } });
  if (!customer) return { ok: false, error: "Customer not found." };
  const clash = await prisma.customer.findFirst({
    where: { id: { not: id }, name: { equals: parsed.data.name, mode: "insensitive" } },
    select: { name: true },
  });
  if (clash) return { ok: false, error: `Another customer is already called "${clash.name}". Pick a different name.` };

  const priceChanged = parsed.data.pricePerBag !== undefined && parsed.data.pricePerBag !== customer.pricePerBag;
  if (priceChanged && user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
    return { ok: false, error: "Only an Admin or the Super Admin can change the price." };
  }

  await prisma.customer.update({
    where: { id },
    data: {
      name: parsed.data.name,
      email: parsed.data.email || null,
      phone: parsed.data.phone || null,
      address: parsed.data.address || null,
      ...(priceChanged ? { pricePerBag: parsed.data.pricePerBag } : {}),
    },
  });
  if (priceChanged) {
    await logActivity(`${user.name} set "${parsed.data.name}"'s price to ₦${parsed.data.pricePerBag}/bag.`, user.id);
  }
  await logActivity(
    parsed.data.name !== customer.name
      ? `${user.name} renamed customer "${customer.name}" to "${parsed.data.name}" and updated their details.`
      : `${user.name} updated "${customer.name}"'s details.`,
    user.id
  );
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface DeleteCustomerResult {
  ok: boolean;
  error?: string;
}

export async function deleteCustomer(id: string): Promise<DeleteCustomerResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const customer = await prisma.customer.findUnique({ where: { id } });
  if (!customer) {
    return { ok: false, error: "Customer not found." };
  }

  const [factorySales, driverSales, truckDeliveries] = await Promise.all([
    prisma.dailyRecord.count({ where: { factoryCustomerId: id } }),
    prisma.driverSale.count({ where: { customerId: id } }),
    prisma.truckDelivery.count({ where: { customerId: id } }),
  ]);
  const linked = factorySales + driverSales + truckDeliveries;
  if (linked > 0) {
    return {
      ok: false,
      error: `Can't delete "${customer.name}" — linked to ${linked} sale${linked === 1 ? "" : "s"}. Remove or edit those daily records first.`,
    };
  }

  const walletDeposits = await prisma.walletDeposit.count({ where: { customerId: id } });
  if (walletDeposits > 0) {
    return {
      ok: false,
      error: `Can't delete "${customer.name}" — they have ${walletDeposits} wallet deposit${walletDeposits === 1 ? "" : "s"}. Remove the deposits first.`,
    };
  }
  await prisma.mailLog.deleteMany({ where: { customerId: id } });
  await prisma.customer.delete({ where: { id } });
  await logActivity(`${user.name} deleted customer "${customer.name}".`, user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface SendCustomerSmsResult {
  ok: boolean;
  error?: string;
}

/** One-off SMS to a single customer's phone (via BulkSMSNigeria) — separate from the automated weekly summary. */
export async function sendCustomerSms(customerId: string, input: unknown): Promise<SendCustomerSmsResult> {
  const guard = await requireRoleSafe(["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;

  if (!isSmsConfigured()) {
    return {
      ok: false,
      error: "SMS isn't configured yet — set BULKSMSNIGERIA_API_TOKEN and BULKSMSNIGERIA_SENDER_ID in .env first.",
    };
  }

  const parsed = customerSmsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const customer = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!customer) {
    return { ok: false, error: "Customer not found." };
  }
  if (!customer.phone) {
    return { ok: false, error: `"${customer.name}" has no phone number on file.` };
  }

  const logBase = {
    channel: "SMS" as const,
    kind: "DIRECT" as const,
    customerId: customer.id,
    recipientName: customer.name,
    to: customer.phone,
    body: parsed.data.message,
    sentById: user.id,
  };
  try {
    await sendSms(customer.phone, parsed.data.message);
  } catch (err) {
    const error = errorText(err, "Could not send SMS");
    await recordMessage({ ...logBase, error });
    revalidatePath("/messages");
    return { ok: false, error };
  }
  await recordMessage({ ...logBase, error: null });
  revalidatePath("/messages");

  await logActivity(`${user.name} sent an SMS to "${customer.name}".`, user.id);
  return { ok: true };
}

export interface MailPreviewEntry {
  customerId: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  weeklyBags: number;
  yearlyBags: number;
  qualifies: boolean;
  /** Bonus earned this week (once per full threshold); the base bonus when not yet qualified. */
  bonus: number;
}

async function computeWeeklyMailEntries() {
  const [customers, approvedRecords, allApprovedRecordsEver, weeklySettings] = await Promise.all([
    prisma.customer.findMany({ orderBy: { name: "asc" } }),
    getApprovedRecordsSorted(),
    getAllApprovedRecordsEverSorted(),
    getWeeklyIncentiveSettings(),
  ]);
  // Weekly qualification reflects the current session; year-to-date keeps counting through an archive.
  const { customerWeekly } = computeIncentiveData(approvedRecords);
  const { customerYearly } = computeIncentiveData(allApprovedRecordsEver);
  const wk = currentWeekKey();
  const year = new Date().getFullYear();

  const entries = customers.map((c) => {
    const weeklyBags = customerWeekly.get(c.id)?.[wk] ?? 0;
    const yearlyBags = customerYearly.get(c.id)?.[year] ?? 0;
    return {
      customerId: c.id,
      name: c.name,
      email: c.email,
      phone: c.phone,
      address: c.address,
      weeklyBags,
      yearlyBags,
      qualifies: weeklyBags >= weeklySettings.customerWeeklyThreshold,
      /** Bonus earned this week — once per full threshold reached; the base bonus when not yet qualified (for the "bags away" line). */
      bonus:
        weeklyBags >= weeklySettings.customerWeeklyThreshold
          ? weeklyThresholdBonus(weeklyBags, weeklySettings.customerWeeklyThreshold, weeklySettings.customerWeeklyBonus)
          : weeklySettings.customerWeeklyBonus,
    };
  });

  return { entries, weeklySettings, weekKey: wk };
}

export async function generateWeeklyMailPreview(): Promise<MailPreviewEntry[]> {
  const guard = await requireRoleSafe(["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) throw new Error(guard.error);
  const { entries } = await computeWeeklyMailEntries();
  return entries;
}

type WeeklyMailEntry = Awaited<ReturnType<typeof computeWeeklyMailEntries>>["entries"][number];
type WeeklySettings = Awaited<ReturnType<typeof computeWeeklyMailEntries>>["weeklySettings"];

async function sendWeeklyEmails(
  entries: WeeklyMailEntry[],
  weeklySettings: WeeklySettings,
  weekKey: string,
  template: Awaited<ReturnType<typeof getEmailTemplateSettings>>,
  sentById: string
) {
  let sent = 0;
  let failed = 0;
  for (const entry of entries) {
    if (!entry.email) continue;
    const emailLog = {
      channel: "EMAIL" as const,
      kind: "WEEKLY" as const,
      customerId: entry.customerId,
      recipientName: entry.name,
      to: entry.email,
      sentById,
    };
    const mailPayload = {
      to: entry.email,
      customerName: entry.name,
      weeklyBags: entry.weeklyBags,
      yearlyBags: entry.yearlyBags,
      qualifies: entry.qualifies,
      threshold: weeklySettings.customerWeeklyThreshold,
      bonus: entry.bonus,
      weekKey,
      template,
    };
    try {
      const mail = await sendWeeklyCustomerEmail(mailPayload);
      await prisma.mailLog.create({ data: { customerId: entry.customerId, weekKey } });
      await recordMessage({ ...emailLog, subject: mail.subject, body: mail.text, error: null });
      sent += 1;
    } catch (err) {
      const content = weeklyCustomerEmailContent(mailPayload);
      await recordMessage({
        ...emailLog,
        subject: content.subject,
        body: content.text,
        error: errorText(err, "Could not send email"),
      });
      failed += 1;
    }
  }
  return { sent, failed };
}

async function sendWeeklySms(entries: WeeklyMailEntry[], weeklySettings: WeeklySettings, sentById: string) {
  let smsSent = 0;
  let smsFailed = 0;
  for (const entry of entries) {
    if (!entry.phone) continue;
    const payload = {
      to: entry.phone,
      customerName: entry.name,
      weeklyBags: entry.weeklyBags,
      yearlyBags: entry.yearlyBags,
      qualifies: entry.qualifies,
      threshold: weeklySettings.customerWeeklyThreshold,
      bonus: entry.bonus,
    };
    const smsLog = {
      channel: "SMS" as const,
      kind: "WEEKLY" as const,
      customerId: entry.customerId,
      recipientName: entry.name,
      to: entry.phone,
      sentById,
    };
    try {
      const body = await sendWeeklyCustomerSms(payload);
      await recordMessage({ ...smsLog, body, error: null });
      smsSent += 1;
    } catch (err) {
      await recordMessage({ ...smsLog, body: weeklyCustomerSmsText(payload), error: errorText(err, "Could not send SMS") });
      smsFailed += 1;
    }
  }
  return { smsSent, smsFailed };
}

export interface SendWeeklyMailResult {
  ok: boolean;
  sent: number;
  failed: number;
  smsSent: number;
  smsFailed: number;
  error?: string;
}

export async function sendWeeklyMailNow(customerIds?: string[]): Promise<SendWeeklyMailResult> {
  const guard = await requireRoleSafe(["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, sent: 0, failed: 0, smsSent: 0, smsFailed: 0, error: guard.error };
  const user = guard.user;

  const emailOn = isEmailConfigured();
  const smsOn = isSmsConfigured();
  if (!emailOn && !smsOn) {
    return {
      ok: false,
      sent: 0,
      failed: 0,
      smsSent: 0,
      smsFailed: 0,
      error:
        "Neither email nor SMS is configured yet — set BREVO_API_KEY/BREVO_FROM_EMAIL and/or BULKSMSNIGERIA_API_TOKEN/BULKSMSNIGERIA_SENDER_ID in .env first.",
    };
  }

  const [{ entries: allEntries, weeklySettings, weekKey }, template] = await Promise.all([
    computeWeeklyMailEntries(),
    getEmailTemplateSettings(),
  ]);
  const idSet = customerIds ? new Set(customerIds) : null;
  const entries = idSet ? allEntries.filter((e) => idSet.has(e.customerId)) : allEntries;
  if (entries.length === 0) {
    return { ok: false, sent: 0, failed: 0, smsSent: 0, smsFailed: 0, error: "No customers selected." };
  }

  const { sent, failed } = emailOn ? await sendWeeklyEmails(entries, weeklySettings, weekKey, template, user.id) : { sent: 0, failed: 0 };
  const { smsSent, smsFailed } = smsOn ? await sendWeeklySms(entries, weeklySettings, user.id) : { smsSent: 0, smsFailed: 0 };

  await logActivity(
    `${user.name} sent the weekly customer mail (${sent} sent${failed ? `, ${failed} failed` : ""}) and SMS (${smsSent} sent${smsFailed ? `, ${smsFailed} failed` : ""}).`,
    user.id
  );
  revalidatePath("/customers");
  revalidatePath("/messages");
  return { ok: true, sent, failed, smsSent, smsFailed };
}

export interface SendWeeklySmsResult {
  ok: boolean;
  smsSent: number;
  smsFailed: number;
  error?: string;
}

/** SMS-only weekly summary — same content as sendWeeklyMailNow's SMS half, independent of email. */
export async function sendWeeklySmsNow(customerIds?: string[]): Promise<SendWeeklySmsResult> {
  const guard = await requireRoleSafe(["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, smsSent: 0, smsFailed: 0, error: guard.error };
  const user = guard.user;

  if (!isSmsConfigured()) {
    return {
      ok: false,
      smsSent: 0,
      smsFailed: 0,
      error: "SMS isn't configured yet — set BULKSMSNIGERIA_API_TOKEN and BULKSMSNIGERIA_SENDER_ID in .env first.",
    };
  }

  const { entries: allEntries, weeklySettings } = await computeWeeklyMailEntries();
  const idSet = customerIds ? new Set(customerIds) : null;
  const entries = idSet ? allEntries.filter((e) => idSet.has(e.customerId)) : allEntries;
  if (entries.length === 0) {
    return { ok: false, smsSent: 0, smsFailed: 0, error: "No customers selected." };
  }
  const { smsSent, smsFailed } = await sendWeeklySms(entries, weeklySettings, user.id);

  await logActivity(
    `${user.name} sent the weekly customer SMS (${smsSent} sent${smsFailed ? `, ${smsFailed} failed` : ""}).`,
    user.id
  );
  revalidatePath("/customers");
  revalidatePath("/messages");
  return { ok: true, smsSent, smsFailed };
}
