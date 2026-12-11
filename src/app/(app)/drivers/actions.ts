"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole, requireRoleSafe } from "@/lib/auth-helpers";
import { needsApproval } from "@/lib/roles";
import { logActivity } from "@/lib/activity";
import { notifyReviewers, sendPushToUsers } from "@/lib/push";
import { driverSchema, driverPricingSchema, driverDetailsSchema, driverSmsSchema } from "@/lib/validation/driver";
import { isSmsConfigured, sendSms } from "@/lib/sms";
import { recordMessage, errorText } from "@/lib/messageLog";

export async function createDriver(input: unknown) {
  const guard = await requireRoleSafe(["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false as const, error: guard.error };
  const user = guard.user;
  const parsed = driverSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const pending = needsApproval(user.role);
  const driver = await prisma.driver.create({
    data: {
      name: parsed.data.name,
      phone: parsed.data.phone || null,
      pricePerBag: parsed.data.pricePerBag,
      loadingFee: parsed.data.loadingFee,
      status: pending ? "PENDING" : "APPROVED",
      createdById: user.id,
      approvedById: pending ? null : user.id,
    },
  });
  await logActivity(
    `${user.name} added driver "${driver.name}" (${pending ? "pending" : "approved"}).`,
    user.id
  );
  if (pending) {
    after(() =>
      notifyReviewers(
        {
          title: "New driver awaiting approval",
          body: `${user.name} added "${driver.name}".`,
          url: "/approvals",
        },
        user.id
      )
    );
  }
  revalidatePath("/", "layout");
  return { ok: true as const };
}

export async function updateDriverPricing(id: string, input: unknown) {
  const guard = await requireRoleSafe(["ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false as const, error: guard.error };
  const user = guard.user;
  const parsed = driverPricingSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const driver = await prisma.driver.update({
    where: { id },
    data: { pricePerBag: parsed.data.pricePerBag, loadingFee: parsed.data.loadingFee },
  });
  await logActivity(
    `${user.name} set "${driver.name}"'s price to ₦${parsed.data.pricePerBag}/bag and loading fee to ₦${parsed.data.loadingFee}/bag.`,
    user.id
  );
  revalidatePath("/", "layout");
  return { ok: true as const };
}

export interface UpdateDriverDetailsResult {
  ok: boolean;
  error?: string;
}

export async function updateDriverDetails(id: string, input: unknown): Promise<UpdateDriverDetailsResult> {
  const guard = await requireRoleSafe(["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const parsed = driverDetailsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const driver = await prisma.driver.findUnique({ where: { id } });
  if (!driver) return { ok: false, error: "Driver not found." };
  const clash = await prisma.driver.findFirst({
    where: { id: { not: id }, name: { equals: parsed.data.name, mode: "insensitive" } },
    select: { name: true },
  });
  if (clash) return { ok: false, error: `Another driver is already called "${clash.name}". Pick a different name.` };

  const priceChanged = parsed.data.pricePerBag !== undefined && parsed.data.pricePerBag !== driver.pricePerBag;
  const feeChanged = parsed.data.loadingFee !== undefined && parsed.data.loadingFee !== driver.loadingFee;
  if ((priceChanged || feeChanged) && user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
    return { ok: false, error: "Only an Admin or the Super Admin can change the price or loading fee." };
  }

  await prisma.driver.update({
    where: { id },
    data: {
      name: parsed.data.name,
      phone: parsed.data.phone || null,
      ...(priceChanged ? { pricePerBag: parsed.data.pricePerBag } : {}),
      ...(feeChanged ? { loadingFee: parsed.data.loadingFee } : {}),
    },
  });
  if (priceChanged || feeChanged) {
    await logActivity(
      `${user.name} set "${parsed.data.name}"'s price to ₦${parsed.data.pricePerBag ?? driver.pricePerBag}/bag and loading fee to ₦${parsed.data.loadingFee ?? driver.loadingFee}/bag.`,
      user.id
    );
  }
  await logActivity(
    parsed.data.name !== driver.name
      ? `${user.name} renamed driver "${driver.name}" to "${parsed.data.name}" and updated their details.`
      : `${user.name} updated "${driver.name}"'s details.`,
    user.id
  );
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface DeleteDriverResult {
  ok: boolean;
  error?: string;
}

export async function deleteDriver(id: string): Promise<DeleteDriverResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const driver = await prisma.driver.findUnique({ where: { id } });
  if (!driver) {
    return { ok: false, error: "Driver not found." };
  }

  const salesCount = await prisma.driverSale.count({ where: { driverId: id } });
  if (salesCount > 0) {
    return {
      ok: false,
      error: `Can't delete "${driver.name}" — has ${salesCount} recorded sale${salesCount === 1 ? "" : "s"}. Remove those daily records first.`,
    };
  }

  const walletDeposits = await prisma.walletDeposit.count({ where: { driverId: id } });
  if (walletDeposits > 0) {
    return {
      ok: false,
      error: `Can't delete "${driver.name}" — they have ${walletDeposits} wallet deposit${walletDeposits === 1 ? "" : "s"}. Remove the deposits first.`,
    };
  }
  await prisma.driver.delete({ where: { id } });
  await logActivity(`${user.name} deleted driver "${driver.name}".`, user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface SendDriverSmsResult {
  ok: boolean;
  error?: string;
}

/** One-off SMS to a single driver's phone (via BulkSMSNigeria) — same pattern as the customer "Send SMS" button. */
export async function sendDriverSms(driverId: string, input: unknown): Promise<SendDriverSmsResult> {
  const guard = await requireRoleSafe(["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;

  if (!isSmsConfigured()) {
    return {
      ok: false,
      error: "SMS isn't configured yet — set BULKSMSNIGERIA_API_TOKEN and BULKSMSNIGERIA_SENDER_ID in .env first.",
    };
  }

  const parsed = driverSmsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const driver = await prisma.driver.findUnique({ where: { id: driverId } });
  if (!driver) {
    return { ok: false, error: "Driver not found." };
  }
  if (!driver.phone) {
    return { ok: false, error: `"${driver.name}" has no phone number on file.` };
  }

  const logBase = {
    channel: "SMS" as const,
    kind: "DIRECT" as const,
    driverId: driver.id,
    recipientName: driver.name,
    to: driver.phone,
    body: parsed.data.message,
    sentById: user.id,
  };
  try {
    await sendSms(driver.phone, parsed.data.message);
  } catch (err) {
    const error = errorText(err, "Could not send SMS");
    await recordMessage({ ...logBase, error });
    revalidatePath("/messages");
    return { ok: false, error };
  }
  await recordMessage({ ...logBase, error: null });
  revalidatePath("/messages");

  await logActivity(`${user.name} sent an SMS to "${driver.name}".`, user.id);
  return { ok: true };
}

export async function approveDriver(id: string) {
  const user = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const driver = await prisma.driver.update({
    where: { id },
    data: { status: "APPROVED", approvedById: user.id },
  });
  await logActivity(`${user.name} approved driver "${driver.name}".`, user.id);
  after(() =>
    sendPushToUsers([driver.createdById], {
      title: "Driver approved",
      body: `${user.name} approved "${driver.name}".`,
      url: "/drivers",
    })
  );
  revalidatePath("/", "layout");
}

export async function rejectDriver(id: string) {
  const user = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const driver = await prisma.driver.update({
    where: { id },
    data: { status: "REJECTED", approvedById: user.id },
  });
  await logActivity(`${user.name} rejected driver "${driver.name}".`, user.id);
  after(() =>
    sendPushToUsers([driver.createdById], {
      title: "Driver rejected",
      body: `${user.name} rejected "${driver.name}".`,
      url: "/drivers",
    })
  );
  revalidatePath("/", "layout");
}
