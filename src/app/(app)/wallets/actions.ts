"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRoleSafe } from "@/lib/auth-helpers";
import { logActivity } from "@/lib/activity";
import { notifyReviewers } from "@/lib/push";
import { formatMoney } from "@/lib/money";
import { getWallet, type WalletOwner, type WalletSummary } from "@/lib/wallets";

const VIEW_ROLES = ["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"] as const;
const REMOVE_ROLES = ["ADMIN", "SUPER_ADMIN"] as const;

function cleanOwner(owner: WalletOwner): WalletOwner | null {
  const o = owner as { customerId?: unknown; driverId?: unknown };
  const c = typeof o.customerId === "string" && o.customerId ? o.customerId : null;
  const d = typeof o.driverId === "string" && o.driverId ? o.driverId : null;
  if ((c && d) || (!c && !d)) return null;
  return c ? { customerId: c } : { driverId: d! };
}

async function ownerInfo(owner: WalletOwner): Promise<{ name: string; label: string; url: string } | null> {
  if ("customerId" in owner) {
    const c = await prisma.customer.findUnique({ where: { id: owner.customerId }, select: { name: true } });
    return c ? { name: c.name, label: "customer", url: "/customers" } : null;
  }
  const d = await prisma.driver.findUnique({ where: { id: owner.driverId }, select: { name: true } });
  return d ? { name: d.name, label: "driver", url: "/drivers" } : null;
}

export interface WalletDetails {
  ok: boolean;
  error?: string;
  wallet?: WalletSummary;
  bankAccounts?: { id: string; label: string }[];
  canRemove?: boolean;
}

/** Balance and full history (deposits and purchases) for one customer or driver. */
export async function getWalletDetails(owner: WalletOwner): Promise<WalletDetails> {
  const guard = await requireRoleSafe([...VIEW_ROLES]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const o = cleanOwner(owner);
  if (!o) return { ok: false, error: "Pick one customer or driver." };
  const [wallet, accounts] = await Promise.all([
    getWallet(o),
    prisma.bankAccount.findMany({ where: { active: true }, orderBy: { createdAt: "asc" } }),
  ]);
  return {
    ok: true,
    wallet,
    bankAccounts: accounts.map((a) => ({ id: a.id, label: `${a.bankName} — ${a.accountName}` })),
    canRemove: (REMOVE_ROLES as readonly string[]).includes(guard.user.role),
  };
}

/** Admin Staff and up add money paid in advance; Admins and Super Admin are alerted. */
export async function addWalletDeposit(
  owner: WalletOwner,
  input: { amount: unknown; bankAccountId: unknown; note: unknown }
): Promise<{ ok: boolean; error?: string }> {
  const guard = await requireRoleSafe([...VIEW_ROLES]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const o = cleanOwner(owner);
  if (!o) return { ok: false, error: "Pick one customer or driver." };

  const amount = Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "Enter an amount above zero." };
  if (amount > 100_000_000) return { ok: false, error: "That amount is too large." };
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 200) || null : null;
  const bankAccountId = typeof input.bankAccountId === "string" && input.bankAccountId ? input.bankAccountId : null;
  if (bankAccountId) {
    const account = await prisma.bankAccount.findUnique({ where: { id: bankAccountId } });
    if (!account || !account.active) return { ok: false, error: "Pick an active bank account (or Cash)." };
  }

  const info = await ownerInfo(o);
  if (!info) return { ok: false, error: "Customer or driver not found." };

  const deposit = await prisma.walletDeposit.create({
    data: {
      ...("customerId" in o ? { customerId: o.customerId } : { driverId: o.driverId }),
      amount,
      note,
      bankAccountId,
      createdById: user.id,
    },
    include: { bankAccount: { select: { bankName: true, accountName: true } } },
  });
  const where = deposit.bankAccount ? `${deposit.bankAccount.bankName} — ${deposit.bankAccount.accountName}` : "cash";
  const text = `${user.name} added a wallet deposit of ${formatMoney(amount)} for ${info.label} "${info.name}" (${where})${note ? ` — ${note}` : ""}.`;
  await logActivity(text, user.id);
  after(() => notifyReviewers({ title: "Wallet deposit added", body: text, url: info.url }, user.id));
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Admin/Super Admin only — removes a deposit added by mistake (the balance is recalculated). */
export async function removeWalletDeposit(id: string): Promise<{ ok: boolean; error?: string }> {
  const guard = await requireRoleSafe([...REMOVE_ROLES]);
  if (!guard.ok) return { ok: false, error: guard.error };
  const user = guard.user;
  const deposit = await prisma.walletDeposit.findUnique({
    where: { id },
    include: { customer: { select: { name: true } }, driver: { select: { name: true } } },
  });
  if (!deposit) return { ok: false, error: "Deposit not found." };
  await prisma.walletDeposit.delete({ where: { id } });
  const who = deposit.customer ? `customer "${deposit.customer.name}"` : `driver "${deposit.driver?.name ?? "—"}"`;
  const text = `${user.name} removed a wallet deposit of ${formatMoney(deposit.amount)} (added ${deposit.createdAt.toLocaleDateString("en-NG", { timeZone: "Africa/Lagos" })}) for ${who}.`;
  await logActivity(text, user.id);
  after(() => notifyReviewers({ title: "Wallet deposit removed", body: text, url: deposit.customerId ? "/customers" : "/drivers" }, user.id));
  revalidatePath("/", "layout");
  return { ok: true };
}
