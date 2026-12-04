"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole, requireRoleSafe } from "@/lib/auth-helpers";
import { SUPER_ADMIN_EMAIL } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { sendPushToUsers } from "@/lib/push";
import { formatMoney } from "@/lib/money";
import { weeklyIncentiveSettingsSchema } from "@/lib/validation/weekly-incentive";
import { emailTemplateSettingsSchema } from "@/lib/validation/email-template";
import { smsTemplateSchema } from "@/lib/validation/sms-template";
import { bankAccountSchema, bankAccountExpenseSchema } from "@/lib/validation/bank-account";
import {
  pricingSettingsSchema,
  packerPriceSettingSchema,
  truckFeeSettingsSchema,
  rollsPriceSettingSchema,
  packingBagTypeSchema,
} from "@/lib/validation/pricing";
import {
  saveWeeklyIncentiveSettings,
  saveEmailTemplateSettings,
  savePricingSettings,
  savePackerPriceSetting,
  saveTruckFeeSettings,
  saveRollsPriceSetting,
} from "@/lib/settings";

export interface UpdateWeeklyIncentiveResult {
  ok: boolean;
  error?: string;
}

export async function updateWeeklyIncentiveSettings(input: unknown): Promise<UpdateWeeklyIncentiveResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const parsed = weeklyIncentiveSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid values" };
  }

  await saveWeeklyIncentiveSettings(parsed.data);
  await logActivity(
    `${user.name} updated the weekly incentive thresholds (customers: ${parsed.data.customerWeeklyThreshold}+ bags → +${parsed.data.customerWeeklyBonus}, drivers: ${parsed.data.driverWeeklyThreshold}+ bags → +${parsed.data.driverWeeklyBonus}).`,
    user.id
  );
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface UpdateEmailTemplateResult {
  ok: boolean;
  error?: string;
}

export async function updateEmailTemplate(input: unknown): Promise<UpdateEmailTemplateResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const parsed = emailTemplateSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid values" };
  }

  await saveEmailTemplateSettings(parsed.data);
  await logActivity(`${user.name} updated the weekly customer mail template.`, user.id);
  revalidatePath("/settings");
  return { ok: true };
}

export interface SetDailyRecordApproverResult {
  ok: boolean;
  error?: string;
}

export async function setDailyRecordApprover(userId: string, value: boolean): Promise<SetDailyRecordApproverResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const admin = guard.user;
  const target = await prisma.user.update({ where: { id: userId }, data: { dailyRecordApprover: value } });
  await logActivity(
    `${admin.name} ${value ? "assigned" : "unassigned"} "${target.name}" ${value ? "to" : "from"} daily record approval notifications.`,
    admin.id
  );
  after(() =>
    sendPushToUsers([userId], {
      title: value ? "You can now approve daily records" : "Daily record approval access removed",
      body: value
        ? `${admin.name} assigned you to approve and get notified about daily records.`
        : `${admin.name} removed your daily record approval access.`,
      url: "/approvals",
    })
  );
  revalidatePath("/settings");
  return { ok: true };
}

export interface SetUserEditingEnabledResult {
  ok: boolean;
  error?: string;
}

/**
 * Freezes a profile into read-only without touching its role — every
 * mutating server action rejects for that user until this is turned back
 * on. Takes effect immediately (checked fresh from the DB on each action,
 * not from the session token). Can't be used on yourself or on the primary
 * Super Admin, so there's always at least one account that can undo it.
 */
export async function setUserEditingEnabled(userId: string, enabled: boolean): Promise<SetUserEditingEnabledResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const admin = guard.user;
  if (userId === admin.id) {
    return { ok: false, error: "You can't toggle editing for your own account." };
  }
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) return { ok: false, error: "User not found" };
  if (target.email.toLowerCase() === SUPER_ADMIN_EMAIL) {
    return { ok: false, error: "This is the primary Super Admin account and can't be set to read-only." };
  }

  await prisma.user.update({ where: { id: userId }, data: { canEdit: enabled } });
  await logActivity(
    `${admin.name} ${enabled ? "re-enabled" : "disabled"} editing for "${target.name}".`,
    admin.id
  );
  after(() =>
    sendPushToUsers([userId], {
      title: enabled ? "Editing re-enabled" : "Editing disabled",
      body: enabled
        ? `${admin.name} re-enabled your ability to make changes.`
        : `${admin.name} set your account to read-only. You can still view everything, but can't make changes.`,
      url: "/settings",
    })
  );
  revalidatePath("/settings");
  return { ok: true };
}

export interface SetUserStayLoggedInResult {
  ok: boolean;
  error?: string;
}

/**
 * Exempts an account from the 2-minute inactivity auto-logout (see
 * InactivityLogout) — for a shared/kiosk device that should just stay
 * signed in once someone's logged in on it. Doesn't skip the login itself;
 * the account still needs a real password the first time. Unlike
 * setUserEditingEnabled, there's no reason to block this on yourself or the
 * primary account — staying logged in isn't a lockout risk.
 */
export async function setUserStayLoggedIn(userId: string, stayLoggedIn: boolean): Promise<SetUserStayLoggedInResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const admin = guard.user;
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) return { ok: false, error: "User not found" };

  await prisma.user.update({ where: { id: userId }, data: { stayLoggedIn } });
  await logActivity(
    stayLoggedIn
      ? `${admin.name} exempted "${target.name}" from the inactivity auto-logout.`
      : `${admin.name} turned the inactivity auto-logout back on for "${target.name}".`,
    admin.id
  );
  if (userId !== admin.id) {
    after(() =>
      sendPushToUsers([userId], {
        title: stayLoggedIn ? "Auto sign-out turned off" : "Auto sign-out turned back on",
        body: stayLoggedIn
          ? `${admin.name} set your account to stay signed in — you won't be logged out after inactivity.`
          : `${admin.name} turned your inactivity auto-logout back on.`,
        url: "/settings",
      })
    );
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface PromoteSuperAdminResult {
  ok: boolean;
  error?: string;
}

/** Any current Super Admin can promote another user to Super Admin. */
export async function promoteSuperAdmin(userId: string): Promise<PromoteSuperAdminResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const admin = guard.user;
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) return { ok: false, error: "User not found" };
  if (target.role === "SUPER_ADMIN") return { ok: false, error: "Already a Super Admin" };

  await prisma.user.update({ where: { id: userId }, data: { role: "SUPER_ADMIN" } });
  await logActivity(`${admin.name} promoted "${target.name}" to Super Admin.`, admin.id);
  after(() =>
    sendPushToUsers([userId], {
      title: "You're now a Super Admin",
      body: `${admin.name} gave you full Super Admin access.`,
      url: "/settings",
    })
  );
  revalidatePath("/settings");
  return { ok: true };
}

/**
 * Revoking Super Admin is restricted to the primary Super Admin account
 * (SUPER_ADMIN_EMAIL) — any other Super Admin, including ones promoted via
 * promoteSuperAdmin above, cannot strip another Super Admin's rights.
 */
export async function revokeSuperAdmin(userId: string): Promise<PromoteSuperAdminResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const admin = guard.user;
  if ((admin.email ?? "").toLowerCase() !== SUPER_ADMIN_EMAIL) {
    return { ok: false, error: "Only the primary Super Admin can revoke Super Admin rights." };
  }
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) return { ok: false, error: "User not found" };
  if (target.email.toLowerCase() === SUPER_ADMIN_EMAIL) {
    return { ok: false, error: "This is the primary Super Admin account and can't be revoked." };
  }
  if (target.role !== "SUPER_ADMIN") return { ok: false, error: "This user isn't a Super Admin" };

  await prisma.user.update({ where: { id: userId }, data: { role: "ADMIN" } });
  await logActivity(`${admin.name} revoked Super Admin rights from "${target.name}" (now Admin).`, admin.id);
  after(() =>
    sendPushToUsers([userId], {
      title: "Super Admin rights revoked",
      body: `${admin.name} revoked your Super Admin rights. You're now an Admin.`,
      url: "/settings",
    })
  );
  revalidatePath("/settings");
  return { ok: true };
}

export interface DeleteUserResult {
  ok: boolean;
  error?: string;
}

/**
 * Only removes accounts with no recorded activity — anyone who has ever
 * created/approved a daily record or driver, added a customer, or marked an
 * expense paid can't be deleted, since their id is referenced all over the
 * data those actions produced. Mirrors the same "can't delete, has X" guard
 * used for drivers/customers.
 */
export async function deleteUser(userId: string): Promise<DeleteUserResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const admin = guard.user;
  if (userId === admin.id) {
    return { ok: false, error: "You can't delete your own account." };
  }

  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) return { ok: false, error: "User not found" };
  if (target.email.toLowerCase() === SUPER_ADMIN_EMAIL) {
    return { ok: false, error: "This is the primary Super Admin account and can't be deleted." };
  }

  const [recordsCreated, recordsApproved, driversCreated, driversApproved, customersCreated, expensesMarkedPaid, workFreeMarked, recordsTrashed, walletDepositsAdded] =
    await Promise.all([
      prisma.dailyRecord.count({ where: { createdById: userId } }),
      prisma.dailyRecord.count({ where: { approvedById: userId } }),
      prisma.driver.count({ where: { createdById: userId } }),
      prisma.driver.count({ where: { approvedById: userId } }),
      prisma.customer.count({ where: { createdById: userId } }),
      prisma.expenseItem.count({ where: { paidById: userId } }),
      prisma.workFreeDay.count({ where: { createdById: userId } }),
      prisma.trashedDailyRecord.count({ where: { deletedById: userId } }),
      prisma.walletDeposit.count({ where: { createdById: userId } }),
    ]);
  const activityCount =
    recordsCreated + recordsApproved + driversCreated + driversApproved + customersCreated + expensesMarkedPaid + workFreeMarked + recordsTrashed + walletDepositsAdded;
  if (activityCount > 0) {
    return {
      ok: false,
      error: `Can't delete "${target.name}" — this account has ${activityCount} recorded action${
        activityCount === 1 ? "" : "s"
      } (records, drivers, customers, or expenses) tied to it.`,
    };
  }

  await prisma.activityLog.deleteMany({ where: { userId } });
  await prisma.user.delete({ where: { id: userId } });
  await logActivity(`${admin.name} deleted the unused account "${target.name}" (${target.email}).`, admin.id);
  revalidatePath("/settings");
  return { ok: true };
}

export interface UpdatePricingResult {
  ok: boolean;
  error?: string;
}

export async function updatePricingSettings(input: unknown): Promise<UpdatePricingResult> {
  const guard = await requireRoleSafe(["ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const parsed = pricingSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid value" };
  }

  await savePricingSettings(parsed.data);
  await logActivity(`${user.name} set the factory sale price to ₦${parsed.data.factoryPricePerBag}/bag.`, user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updatePackerPriceSetting(input: unknown): Promise<UpdatePricingResult> {
  const guard = await requireRoleSafe(["ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const parsed = packerPriceSettingSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid value" };
  }

  await savePackerPriceSetting(parsed.data.packerPricePerBag);
  await logActivity(`${user.name} set the packer pay rate to ₦${parsed.data.packerPricePerBag}/bag.`, user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateRollsPriceSetting(input: unknown): Promise<UpdatePricingResult> {
  const guard = await requireRoleSafe(["ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const parsed = rollsPriceSettingSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid value" };
  }

  await saveRollsPriceSetting(parsed.data.rollsPricePerKg);
  await logActivity(`${user.name} set the rolls price to ₦${parsed.data.rollsPricePerKg}/kg.`, user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface PackingBagTypeResult {
  ok: boolean;
  error?: string;
}

export async function createPackingBagType(input: unknown): Promise<PackingBagTypeResult> {
  const guard = await requireRoleSafe(["ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const parsed = packingBagTypeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const existing = await prisma.packingBagType.findFirst({
    where: { name: { equals: parsed.data.name, mode: "insensitive" } },
  });
  if (existing) {
    return { ok: false, error: `A packing bag type named "${parsed.data.name}" already exists.` };
  }

  await prisma.packingBagType.create({
    data: { name: parsed.data.name, pricePerBundle: parsed.data.pricePerBundle, createdById: user.id },
  });
  await logActivity(
    `${user.name} added packing bag type "${parsed.data.name}" at ₦${parsed.data.pricePerBundle}/bundle.`,
    user.id
  );
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updatePackingBagType(id: string, input: unknown): Promise<PackingBagTypeResult> {
  const guard = await requireRoleSafe(["ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const parsed = packingBagTypeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const existing = await prisma.packingBagType.findUnique({ where: { id } });
  if (!existing) {
    return { ok: false, error: "Packing bag type not found." };
  }
  const nameConflict = await prisma.packingBagType.findFirst({
    where: { name: { equals: parsed.data.name, mode: "insensitive" } },
  });
  if (nameConflict && nameConflict.id !== id) {
    return { ok: false, error: `A packing bag type named "${parsed.data.name}" already exists.` };
  }

  await prisma.packingBagType.update({
    where: { id },
    data: { name: parsed.data.name, pricePerBundle: parsed.data.pricePerBundle },
  });
  await logActivity(
    `${user.name} updated packing bag type "${parsed.data.name}" to ₦${parsed.data.pricePerBundle}/bundle.`,
    user.id
  );
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deletePackingBagType(id: string): Promise<PackingBagTypeResult> {
  const guard = await requireRoleSafe(["ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;

  const existing = await prisma.packingBagType.findUnique({ where: { id } });
  if (!existing) {
    return { ok: false, error: "Packing bag type not found." };
  }
  await prisma.packingBagType.delete({ where: { id } });
  await logActivity(`${user.name} deleted packing bag type "${existing.name}".`, user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateTruckFeeSettings(input: unknown): Promise<UpdatePricingResult> {
  const guard = await requireRoleSafe(["ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const parsed = truckFeeSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid value" };
  }

  await saveTruckFeeSettings(parsed.data);
  await logActivity(
    `${user.name} set truck loading fee to ₦${parsed.data.truckLoadingFeePerBag}/bag, offloading fee to ₦${parsed.data.truckOffloadingFeePerBag}/bag, and hired-truck cost to ₦${parsed.data.truckHiredCostPerBag}/bag.`,
    user.id
  );
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface ResetPreviewCounts {
  dailyRecords: number;
  drivers: number;
  customers: number;
  packers: number;
  expenses: number;
  activityLogs: number;
}

/** Only the primary Super Admin sees this — used to show what a reset would delete before they confirm. */
export async function getResetPreviewCounts(): Promise<ResetPreviewCounts> {
  const user = await requireRole(["SUPER_ADMIN"]);
  if ((user.email ?? "").toLowerCase() !== SUPER_ADMIN_EMAIL) {
    return { dailyRecords: 0, drivers: 0, customers: 0, packers: 0, expenses: 0, activityLogs: 0 };
  }
  const [dailyRecords, drivers, customers, packers, expenses, activityLogs] = await Promise.all([
    prisma.dailyRecord.count(),
    prisma.driver.count(),
    prisma.customer.count(),
    prisma.packer.count(),
    prisma.expenseItem.count(),
    prisma.activityLog.count(),
  ]);
  return { dailyRecords, drivers, customers, packers, expenses, activityLogs };
}

export interface ResetSelection {
  dailyRecords: boolean;
  expenses: boolean;
  drivers: boolean;
  customers: boolean;
  packers: boolean;
  settings: boolean;
  activityLog: boolean;
}

export interface ResetAllDataResult {
  ok: boolean;
  error?: string;
}

const RESET_CONFIRM_PHRASE = "RESET ALL DATA";

const RESET_LABELS: Record<keyof ResetSelection, string> = {
  dailyRecords: "daily records (production, sales, deliveries, expenses, leakages)",
  expenses: "expense line items",
  drivers: "drivers",
  customers: "customers",
  packers: "packers",
  settings: "settings (pricing, incentive thresholds, email template)",
  activityLog: "the activity log",
};

/**
 * Selective (or full) factory reset. The caller picks exactly which
 * categories to clear; "reset everything" is just every category selected
 * at once. User accounts are never touched, including the caller's own.
 * Restricted to the primary Super Admin (SUPER_ADMIN_EMAIL) specifically —
 * the same bar as revoking another Super Admin — since this is far more
 * destructive and there's no undo. The caller must also send the exact
 * confirmation phrase shown in the UI, checked again here so this can't be
 * triggered by a stray request.
 *
 * Daily records are the root of most foreign keys here (driver sales,
 * production lines, truck deliveries, expenses all cascade from them), so
 * clearing daily records first unblocks clearing drivers/customers/packers
 * in the same request. If daily records are NOT included, those categories
 * are only safe to clear once nothing still references them — checked below
 * with the same guards used by their individual delete buttons.
 */
export async function resetSelectedData(selection: ResetSelection, confirmPhrase: string): Promise<ResetAllDataResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  if ((user.email ?? "").toLowerCase() !== SUPER_ADMIN_EMAIL) {
    return { ok: false, error: "Only the primary Super Admin can reset the system." };
  }
  if (confirmPhrase !== RESET_CONFIRM_PHRASE) {
    return { ok: false, error: `Type "${RESET_CONFIRM_PHRASE}" exactly to confirm.` };
  }
  const chosen = (Object.keys(selection) as (keyof ResetSelection)[]).filter((k) => selection[k]);
  if (chosen.length === 0) {
    return { ok: false, error: "Select at least one thing to reset." };
  }

  if (selection.drivers && !selection.dailyRecords) {
    const salesCount = await prisma.driverSale.count();
    if (salesCount > 0) {
      return {
        ok: false,
        error: `Can't reset drivers — ${salesCount} recorded sale${salesCount === 1 ? "" : "s"} still reference them. Also reset daily records, or clear those first.`,
      };
    }
  }
  if (selection.customers && !selection.dailyRecords) {
    const [factorySales, driverSales, truckDeliveries] = await Promise.all([
      prisma.dailyRecord.count({ where: { factoryCustomerId: { not: null } } }),
      prisma.driverSale.count({ where: { customerId: { not: null } } }),
      prisma.truckDelivery.count({ where: { customerId: { not: null } } }),
    ]);
    const linked = factorySales + driverSales + truckDeliveries;
    if (linked > 0) {
      return {
        ok: false,
        error: `Can't reset customers — linked to ${linked} sale${linked === 1 ? "" : "s"}. Also reset daily records, or clear those first.`,
      };
    }
  }
  if (selection.packers && !selection.dailyRecords) {
    const linesCount = await prisma.productionLine.count();
    if (linesCount > 0) {
      return {
        ok: false,
        error: `Can't reset packers — ${linesCount} recorded production line${linesCount === 1 ? "" : "s"} still reference them. Also reset daily records, or clear those first.`,
      };
    }
  }

  await prisma.$transaction(
    async (tx) => {
      if (selection.customers) await tx.mailLog.deleteMany({});
      if (selection.expenses) await tx.expenseItem.deleteMany({});
      if (selection.dailyRecords) await tx.dailyRecord.deleteMany({}); // cascades production lines, driver sales, truck deliveries, expenses
      if (selection.dailyRecords) await tx.trashedDailyRecord.deleteMany({});
      if (selection.drivers) await tx.driver.deleteMany({});
      if (selection.customers) await tx.customer.deleteMany({});
      if (selection.packers) await tx.packer.deleteMany({});
      if (selection.settings) {
        await tx.incentiveTier.deleteMany({});
        await tx.pricingSetting.deleteMany({});
        await tx.weeklyIncentiveSetting.deleteMany({});
        await tx.emailTemplateSetting.deleteMany({});
      }
      if (selection.activityLog) await tx.activityLog.deleteMany({});
    },
    { timeout: 30000 }
  );

  const summary = chosen.map((k) => RESET_LABELS[k]).join(", ");
  await logActivity(`${user.name} reset: ${summary}.`, user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface SmsTemplateResult {
  ok: boolean;
  error?: string;
}

export async function createSmsTemplate(input: unknown): Promise<SmsTemplateResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const parsed = smsTemplateSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const existing = await prisma.smsTemplate.findUnique({ where: { name: parsed.data.name } });
  if (existing) {
    return { ok: false, error: `A template named "${parsed.data.name}" already exists.` };
  }

  await prisma.smsTemplate.create({
    data: { name: parsed.data.name, body: parsed.data.body, createdById: user.id },
  });
  await logActivity(`${user.name} created the SMS template "${parsed.data.name}".`, user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateSmsTemplate(id: string, input: unknown): Promise<SmsTemplateResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const parsed = smsTemplateSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const existing = await prisma.smsTemplate.findUnique({ where: { id } });
  if (!existing) {
    return { ok: false, error: "Template not found." };
  }
  const nameConflict = await prisma.smsTemplate.findUnique({ where: { name: parsed.data.name } });
  if (nameConflict && nameConflict.id !== id) {
    return { ok: false, error: `A template named "${parsed.data.name}" already exists.` };
  }

  await prisma.smsTemplate.update({ where: { id }, data: { name: parsed.data.name, body: parsed.data.body } });
  await logActivity(`${user.name} updated the SMS template "${parsed.data.name}".`, user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteSmsTemplate(id: string): Promise<SmsTemplateResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;

  const existing = await prisma.smsTemplate.findUnique({ where: { id } });
  if (!existing) {
    return { ok: false, error: "Template not found." };
  }
  await prisma.smsTemplate.delete({ where: { id } });
  await logActivity(`${user.name} deleted the SMS template "${existing.name}".`, user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface BankAccountResult {
  ok: boolean;
  error?: string;
}

export async function createBankAccount(input: unknown): Promise<BankAccountResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const parsed = bankAccountSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const account = await prisma.bankAccount.create({
    data: { ...parsed.data, createdById: user.id },
  });
  await logActivity(`${user.name} added company bank account "${account.bankName} — ${account.accountName}".`, user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateBankAccount(id: string, input: unknown): Promise<BankAccountResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const parsed = bankAccountSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const existing = await prisma.bankAccount.findUnique({ where: { id } });
  if (!existing) return { ok: false, error: "Bank account not found." };

  await prisma.bankAccount.update({ where: { id }, data: parsed.data });
  await logActivity(`${user.name} updated company bank account "${parsed.data.bankName} — ${parsed.data.accountName}".`, user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Retires an account from the Daily Record picker without breaking past records that reference it. */
export async function setBankAccountActive(id: string, active: boolean): Promise<BankAccountResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;

  const existing = await prisma.bankAccount.findUnique({ where: { id } });
  if (!existing) return { ok: false, error: "Bank account not found." };

  await prisma.bankAccount.update({ where: { id }, data: { active } });
  await logActivity(
    `${user.name} ${active ? "reactivated" : "deactivated"} company bank account "${existing.bankName} — ${existing.accountName}".`,
    user.id
  );
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteBankAccount(id: string): Promise<BankAccountResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;

  const existing = await prisma.bankAccount.findUnique({ where: { id } });
  if (!existing) return { ok: false, error: "Bank account not found." };

  const usedCount = await prisma.dailyRecord.count({ where: { bankAccountId: id } });
  if (usedCount > 0) {
    return {
      ok: false,
      error: `Can't delete — ${usedCount} daily record${usedCount === 1 ? "" : "s"} already reference this account. Deactivate it instead.`,
    };
  }

  const walletDepositCount = await prisma.walletDeposit.count({ where: { bankAccountId: id } });
  if (walletDepositCount > 0) {
    return {
      ok: false,
      error: `Can't delete — ${walletDepositCount} wallet deposit${walletDepositCount === 1 ? "" : "s"} went into this account. Deactivate it instead.`,
    };
  }

  await prisma.bankAccount.delete({ where: { id } });
  await logActivity(`${user.name} deleted company bank account "${existing.bankName} — ${existing.accountName}".`, user.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface BankAccountExpenseResult {
  ok: boolean;
  error?: string;
}

/** A direct debit against a bank account — e.g. a bank charge or a withdrawal — not tied to a daily record. */
export async function addBankAccountExpense(bankAccountId: string, input: unknown): Promise<BankAccountExpenseResult> {
  const guard = await requireRoleSafe(["ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;

  const parsed = bankAccountExpenseSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const account = await prisma.bankAccount.findUnique({ where: { id: bankAccountId } });
  if (!account) return { ok: false, error: "Bank account not found." };

  await prisma.bankAccountExpense.create({
    data: { bankAccountId, description: parsed.data.description, amount: parsed.data.amount, createdById: user.id },
  });
  await logActivity(
    `${user.name} debited ${formatMoney(parsed.data.amount)} from "${account.bankName}" for "${parsed.data.description}".`,
    user.id
  );
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteBankAccountExpense(id: string): Promise<BankAccountExpenseResult> {
  const guard = await requireRoleSafe(["ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;

  const existing = await prisma.bankAccountExpense.findUnique({ where: { id }, include: { bankAccount: true } });
  if (!existing) return { ok: false, error: "Expense not found." };

  await prisma.bankAccountExpense.delete({ where: { id } });
  await logActivity(
    `${user.name} removed the ${formatMoney(existing.amount)} debit "${existing.description}" from "${existing.bankAccount.bankName}".`,
    user.id
  );
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface BankAccountCreditResult {
  ok: boolean;
  error?: string;
}

/** A direct credit (top-up) to a bank account — e.g. a capital injection or a cash deposit — not tied to a daily record. */
export async function addBankAccountCredit(bankAccountId: string, input: unknown): Promise<BankAccountCreditResult> {
  const guard = await requireRoleSafe(["ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;

  const parsed = bankAccountExpenseSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const account = await prisma.bankAccount.findUnique({ where: { id: bankAccountId } });
  if (!account) return { ok: false, error: "Bank account not found." };

  await prisma.bankAccountCredit.create({
    data: { bankAccountId, description: parsed.data.description, amount: parsed.data.amount, createdById: user.id },
  });
  await logActivity(
    `${user.name} credited ${formatMoney(parsed.data.amount)} to "${account.bankName}" for "${parsed.data.description}".`,
    user.id
  );
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteBankAccountCredit(id: string): Promise<BankAccountCreditResult> {
  const guard = await requireRoleSafe(["ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;

  const existing = await prisma.bankAccountCredit.findUnique({ where: { id }, include: { bankAccount: true } });
  if (!existing) return { ok: false, error: "Credit not found." };

  await prisma.bankAccountCredit.delete({ where: { id } });
  await logActivity(
    `${user.name} removed the ${formatMoney(existing.amount)} credit "${existing.description}" from "${existing.bankAccount.bankName}".`,
    user.id
  );
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Designates which single bank account every approved daily record's gross
 * sales revenue auto-deposits into, and every expense auto-debits from as
 * it's actually paid (never while still owing) — the Daily Record form's
 * bank-amount-sent has no effect on this account's balance once it holds
 * this role. Only one account can hold it at a time — setting it on one
 * clears it from whichever account had it before. Pass null to turn off
 * both automatic behaviors entirely.
 */
export async function setDefaultExpenseAccount(bankAccountId: string | null): Promise<BankAccountResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;

  if (bankAccountId) {
    const account = await prisma.bankAccount.findUnique({ where: { id: bankAccountId } });
    if (!account) return { ok: false, error: "Bank account not found." };
  }

  await prisma.$transaction([
    prisma.bankAccount.updateMany({
      where: { isDefaultExpenseAccount: true },
      data: { isDefaultExpenseAccount: false, defaultExpenseAccountSetAt: null },
    }),
    ...(bankAccountId
      ? [
          prisma.bankAccount.update({
            where: { id: bankAccountId },
            // Starts counting from right now — doesn't pull in the backlog of sales/expenses from before this.
            data: { isDefaultExpenseAccount: true, defaultExpenseAccountSetAt: new Date() },
          }),
        ]
      : []),
  ]);

  const account = bankAccountId ? await prisma.bankAccount.findUnique({ where: { id: bankAccountId } }) : null;
  await logActivity(
    account
      ? `${user.name} set "${account.bankName}" as the account sales auto-deposit into and daily expenses auto-debit from.`
      : `${user.name} turned off automatic sales deposits and expense debiting.`,
    user.id
  );
  revalidatePath("/", "layout");
  return { ok: true };
}
