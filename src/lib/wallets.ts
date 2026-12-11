import { prisma } from "./prisma";

/**
 * Customer/driver wallets.
 *
 * Nothing about a purchase's wallet/cash split is stored — it's worked out
 * here from the deposits and the APPROVED daily records, in date order. Each
 * purchase takes what it can from the wallet balance at that point and the
 * rest counts as paid in cash (a zero balance means the whole purchase was
 * cash). Because it's derived, editing, rejecting, trashing or restoring a
 * record puts every balance right on its own.
 *
 * Only sold bags are charged (bags × that sale's price). Bonus bags and
 * weekly incentive bonuses are free, so they never come out of a wallet.
 *
 * Who pays for what: a driver sale comes out of that driver's wallet; a
 * truck delivery and a factory sale tagged with a customer come out of that
 * customer's wallet. Deposits on a day count before that day's purchases.
 */

export type WalletOwner = { customerId: string } | { driverId: string };

export interface WalletLedgerEntry {
  /** 'YYYY-MM-DD' */
  date: string;
  kind: "DEPOSIT" | "PURCHASE";
  description: string;
  amount: number;
  /** Purchases: the part taken from the wallet. Deposits: the full amount. */
  fromWallet: number;
  /** Purchases only: the part paid in cash. */
  cash: number;
  balanceAfter: number;
  depositId?: string;
  createdByName?: string;
  bankAccountName?: string | null;
  note?: string | null;
}

export interface WalletSummary {
  balance: number;
  totalDeposited: number;
  totalUsed: number;
  /** Purchases on records still waiting for approval — not taken yet. */
  pendingPurchases: number;
  /** Newest first. */
  ledger: WalletLedgerEntry[];
}

export function emptyWallet(): WalletSummary {
  return { balance: 0, totalDeposited: 0, totalUsed: 0, pendingPurchases: 0, ledger: [] };
}

function lagosDate(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
}

/** Bonus (incentive) bags are given free — shown in the history, never charged. */
const freeBags = (n: number) => (n > 0 ? ` (+${n} bonus, free)` : "");

const ownerKey = (o: { customerId?: string | null; driverId?: string | null }) =>
  o.driverId ? `d:${o.driverId}` : `c:${o.customerId}`;

type Event = {
  owner: string;
  date: string;
  order: number; // deposits (0) before purchases (1) on the same day
  seq: number;
  kind: "DEPOSIT" | "PURCHASE";
  amount: number;
  description: string;
  recordId?: string;
  deposit?: { id: string; createdByName: string; bankAccountName: string | null; note: string | null };
};

const recordSelect = (filter?: WalletOwner) => ({
  id: true,
  date: true,
  status: true,
  factoryCustomerId: true,
  factoryBags: true,
  factoryPricePerBag: true,
  driverSales: {
    select: { driverId: true, bags: true, bonusBags: true, pricePerBag: true },
    ...(filter ? { where: "driverId" in filter ? { driverId: filter.driverId } : { driverId: "__none__" } } : {}),
  },
  truckDeliveries: {
    select: { customerId: true, bags: true, bonusBags: true, pricePerBag: true },
    ...(filter ? { where: "customerId" in filter ? { customerId: filter.customerId } : { customerId: "__none__" } } : {}),
  },
});

/**
 * Works out wallets — for one customer/driver, or for everyone when no
 * filter is given (needed for the bank figures, which use walletPaidByRecord).
 */
export async function computeWallets(filter?: WalletOwner): Promise<{
  byOwner: Map<string, WalletSummary>;
  walletPaidByRecord: Map<string, number>;
}> {
  const depositWhere = filter
    ? "customerId" in filter
      ? { customerId: filter.customerId }
      : { driverId: filter.driverId }
    : {};
  const recordWhere = filter
    ? "customerId" in filter
      ? {
          OR: [
            { factoryCustomerId: filter.customerId },
            { truckDeliveries: { some: { customerId: filter.customerId } } },
          ],
        }
      : { driverSales: { some: { driverId: filter.driverId } } }
    : {};

  const [deposits, records] = await Promise.all([
    prisma.walletDeposit.findMany({
      where: depositWhere,
      orderBy: { createdAt: "asc" },
      include: {
        createdBy: { select: { name: true } },
        bankAccount: { select: { bankName: true, accountName: true } },
      },
    }),
    // Every approved record counts (archived too — archiving only resets the stock
    // session, not money). Trashed records are gone from this table.
    prisma.dailyRecord.findMany({
      where: { status: { in: ["APPROVED", "PENDING"] }, ...recordWhere },
      select: recordSelect(filter),
      orderBy: { date: "asc" },
    }),
  ]);

  const events: Event[] = [];
  const pendingByOwner = new Map<string, number>();
  let seq = 0;

  for (const d of deposits) {
    events.push({
      owner: ownerKey(d),
      date: lagosDate(d.createdAt),
      order: 0,
      seq: seq++,
      kind: "DEPOSIT",
      amount: d.amount,
      description: "Deposit",
      deposit: {
        id: d.id,
        createdByName: d.createdBy.name,
        bankAccountName: d.bankAccount ? `${d.bankAccount.bankName} — ${d.bankAccount.accountName}` : null,
        note: d.note,
      },
    });
  }

  const matches = (key: string) => !filter || key === ownerKey(filter as { customerId?: string; driverId?: string });

  for (const r of records) {
    const purchases: { owner: string; amount: number; description: string }[] = [];
    if (r.factoryCustomerId && r.factoryBags > 0) {
      purchases.push({
        owner: `c:${r.factoryCustomerId}`,
        amount: r.factoryBags * r.factoryPricePerBag,
        description: `Factory sale — ${r.factoryBags} bags`,
      });
    }
    for (const t of r.truckDeliveries) {
      if (!t.customerId || t.bags <= 0) continue;
      purchases.push({
        owner: `c:${t.customerId}`,
        amount: t.bags * t.pricePerBag,
        description: `Truck delivery — ${t.bags} bags${freeBags(t.bonusBags)}`,
      });
    }
    for (const ds of r.driverSales) {
      if (ds.bags <= 0) continue;
      purchases.push({
        owner: `d:${ds.driverId}`,
        amount: ds.bags * ds.pricePerBag,
        description: `Driver sale — ${ds.bags} bags${freeBags(ds.bonusBags)}`,
      });
    }
    for (const p of purchases) {
      if (p.amount <= 0 || !matches(p.owner)) continue;
      if (r.status === "PENDING") {
        pendingByOwner.set(p.owner, (pendingByOwner.get(p.owner) ?? 0) + p.amount);
        continue;
      }
      events.push({ ...p, date: r.date, order: 1, seq: seq++, kind: "PURCHASE", recordId: r.id });
    }
  }

  events.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.order - b.order || a.seq - b.seq));

  const byOwner = new Map<string, WalletSummary>();
  const walletPaidByRecord = new Map<string, number>();
  for (const e of events) {
    const w = byOwner.get(e.owner) ?? emptyWallet();
    byOwner.set(e.owner, w);
    if (e.kind === "DEPOSIT") {
      w.balance += e.amount;
      w.totalDeposited += e.amount;
      w.ledger.push({
        date: e.date,
        kind: "DEPOSIT",
        description: e.description,
        amount: e.amount,
        fromWallet: e.amount,
        cash: 0,
        balanceAfter: w.balance,
        depositId: e.deposit!.id,
        createdByName: e.deposit!.createdByName,
        bankAccountName: e.deposit!.bankAccountName,
        note: e.deposit!.note,
      });
    } else {
      const fromWallet = Math.min(Math.max(0, w.balance), e.amount);
      w.balance -= fromWallet;
      w.totalUsed += fromWallet;
      if (fromWallet > 0 && e.recordId) {
        walletPaidByRecord.set(e.recordId, (walletPaidByRecord.get(e.recordId) ?? 0) + fromWallet);
      }
      // Every purchase stays in the history — a zero balance just means it was paid in cash.
      w.ledger.push({
        date: e.date,
        kind: "PURCHASE",
        description: e.description,
        amount: e.amount,
        fromWallet,
        cash: e.amount - fromWallet,
        balanceAfter: w.balance,
      });
    }
  }
  for (const [owner, amount] of pendingByOwner) {
    const w = byOwner.get(owner) ?? emptyWallet();
    w.pendingPurchases = amount;
    byOwner.set(owner, w);
  }
  for (const w of byOwner.values()) w.ledger.reverse();
  return { byOwner, walletPaidByRecord };
}

export async function getWallet(owner: WalletOwner): Promise<WalletSummary> {
  const { byOwner } = await computeWallets(owner);
  return byOwner.get(ownerKey(owner as { customerId?: string; driverId?: string })) ?? emptyWallet();
}

/** Balance per customer id and per driver id — for the list pages. */
export async function getAllWalletBalances(): Promise<{ customers: Map<string, number>; drivers: Map<string, number> }> {
  const { byOwner } = await computeWallets();
  const customers = new Map<string, number>();
  const drivers = new Map<string, number>();
  for (const [key, w] of byOwner) {
    if (w.totalDeposited <= 0) continue;
    if (key.startsWith("c:")) customers.set(key.slice(2), w.balance);
    else drivers.set(key.slice(2), w.balance);
  }
  return { customers, drivers };
}
