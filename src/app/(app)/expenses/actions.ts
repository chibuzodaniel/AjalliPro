"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRoleSafe } from "@/lib/auth-helpers";
import { logActivity } from "@/lib/activity";
import { getPricingSettings, getPackingBagTypes } from "@/lib/settings";
import { isRollsExpense, matchPackingBagType } from "@/lib/records";

/** The day an expense belongs to — its daily record's date, or a manual expense's own date. */
function expenseDate(e: { date: string | null; dailyRecord: { date: string } | null }): string {
  return e.dailyRecord?.date ?? e.date ?? "—";
}

export interface CreateManualExpenseResult {
  ok: boolean;
  error?: string;
}

/**
 * An expense that didn't come through a daily record (e.g. a repair paid
 * mid-week). It counts everywhere expenses do — the Expenses page, the
 * dashboard and reports totals, and the default bank account once paid.
 */
export async function createManualExpense(input: {
  date: unknown;
  description: unknown;
  amount: unknown;
  paid: unknown;
}): Promise<CreateManualExpenseResult> {
  const guard = await requireRoleSafe(["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;

  const date = typeof input.date === "string" ? input.date : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "Pick a date." };
  const lagosToday = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
  if (date > lagosToday) return { ok: false, error: "The date can't be in the future." };
  const description = typeof input.description === "string" ? input.description.trim().slice(0, 120) : "";
  if (!description) return { ok: false, error: "Enter what the expense was for." };
  const amount = Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "Enter an amount above zero." };
  if (amount > 100_000_000) return { ok: false, error: "That amount is too large." };
  const paid = input.paid === true;

  const [pricing, packingBagTypes] = await Promise.all([getPricingSettings(), getPackingBagTypes()]);
  const matchedType = matchPackingBagType(description, packingBagTypes);

  await prisma.expenseItem.create({
    data: {
      date,
      description,
      amount,
      createdById: user.id,
      amountPaid: paid ? amount : 0,
      paid,
      paidAt: paid ? new Date() : null,
      paidById: paid ? user.id : null,
      rollsKg: isRollsExpense(description) && pricing.rollsPricePerKg > 0 ? amount / pricing.rollsPricePerKg : null,
      packingBagsBundles: matchedType && matchedType.pricePerBundle > 0 ? amount / matchedType.pricePerBundle : null,
      packingBagTypeId: matchedType?.id ?? null,
      ...(paid ? { payments: { create: { amount, paidById: user.id } } } : {}),
    },
  });
  await logActivity(
    `${user.name} added a manual expense "${description}" of ₦${amount} for ${date}${paid ? " (paid)" : " (unpaid)"}.`,
    user.id
  );
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface RecordExpensePaymentResult {
  ok: boolean;
  error?: string;
}

/**
 * Payments are entered manually — an amount, not a checkbox — and can't
 * exceed what's still owing on the expense. Each payment adds to the running
 * amountPaid total and gets its own ExpensePayment row (who, how much,
 * when) so the full history is visible later; the expense is only marked
 * fully paid once amountPaid covers the full amount. A mistaken payment
 * (partial or full) can be undone entirely via revertExpensePayment below.
 */
export async function recordExpensePayment(id: string, paymentAmount: number): Promise<RecordExpensePaymentResult> {
  const guard = await requireRoleSafe(["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  if (!Number.isInteger(paymentAmount) || paymentAmount <= 0) {
    return { ok: false, error: "Enter a payment amount greater than 0." };
  }

  const expense = await prisma.expenseItem.findUnique({ where: { id }, include: { dailyRecord: true } });
  if (!expense) {
    return { ok: false, error: "Expense not found." };
  }
  if (expense.dailyRecord && expense.dailyRecord.status !== "APPROVED") {
    return { ok: false, error: "This expense's daily record hasn't been approved yet." };
  }

  const remaining = expense.amount - expense.amountPaid;
  if (paymentAmount > remaining) {
    return { ok: false, error: `Only ₦${remaining} is still owing on this expense.` };
  }

  const amountPaid = expense.amountPaid + paymentAmount;
  const nowFullyPaid = amountPaid >= expense.amount;

  await prisma.$transaction([
    prisma.expenseItem.update({
      where: { id },
      data: {
        amountPaid,
        paid: nowFullyPaid,
        paidAt: new Date(),
        paidById: user.id,
      },
    }),
    prisma.expensePayment.create({
      data: { expenseItemId: id, amount: paymentAmount, paidById: user.id },
    }),
  ]);
  await logActivity(
    `${user.name} recorded a ₦${paymentAmount} payment on "${expense.description}" (${expenseDate(expense)})` +
      (nowFullyPaid ? " — now fully paid." : ` — ₦${expense.amount - amountPaid} still owing.`),
    user.id
  );
  revalidatePath("/expenses");
  return { ok: true };
}

/**
 * Undoes every payment recorded against an expense, resetting it back to
 * fully unpaid and clearing its payment history — there's no per-payment
 * rollback to a partial amount, this always clears everything, whether the
 * expense was partially or fully paid.
 */
export async function revertExpensePayment(id: string): Promise<RecordExpensePaymentResult> {
  const guard = await requireRoleSafe(["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const expense = await prisma.expenseItem.findUnique({ where: { id }, include: { dailyRecord: true } });
  if (!expense) {
    return { ok: false, error: "Expense not found." };
  }
  if (expense.amountPaid === 0) {
    return { ok: false, error: "This expense has no payment to revert." };
  }

  await prisma.$transaction([
    prisma.expensePayment.deleteMany({ where: { expenseItemId: id } }),
    prisma.expenseItem.update({
      where: { id },
      data: { amountPaid: 0, paid: false, paidAt: null, paidById: null },
    }),
  ]);
  await logActivity(
    `${user.name} reverted the ₦${expense.amountPaid} payment on "${expense.description}" (${expenseDate(expense)}) — back to unpaid.`,
    user.id
  );
  revalidatePath("/expenses");
  return { ok: true };
}

export interface ExpensePaymentHistoryEntry {
  id: string;
  amount: number;
  paidAt: Date;
  paidByName: string;
}

/** Read-only — any signed-in user who can already see the Expenses page can view this. */
export async function getExpensePaymentHistory(expenseItemId: string): Promise<ExpensePaymentHistoryEntry[]> {
  const guard = await requireRoleSafe(["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"]);
  if (!guard.ok) throw new Error(guard.error);
  const payments = await prisma.expensePayment.findMany({
    where: { expenseItemId },
    include: { paidBy: true },
    orderBy: { paidAt: "asc" },
  });
  return payments.map((p) => ({ id: p.id, amount: p.amount, paidAt: p.paidAt, paidByName: p.paidBy.name }));
}

export interface DeleteExpenseItemResult {
  ok: boolean;
  error?: string;
}

export async function deleteExpenseItem(id: string): Promise<DeleteExpenseItemResult> {
  const guard = await requireRoleSafe(["SUPER_ADMIN"]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const expense = await prisma.expenseItem.findUnique({ where: { id }, include: { dailyRecord: true } });
  if (!expense) {
    return { ok: false, error: "Expense not found." };
  }

  await prisma.expenseItem.delete({ where: { id } });
  await logActivity(
    `${user.name} deleted the expense "${expense.description}" (${expenseDate(expense)}).`,
    user.id
  );
  revalidatePath("/", "layout");
  return { ok: true };
}
