import type { DailyRecordFull } from "./records";
import { recordTotalCosts } from "./records";
import { prisma } from "./prisma";

/** Expenses added on the Expenses page rather than on a daily record — date and amount. */
export async function getManualExpenses(): Promise<
  { date: string; amount: number; rollsKg: number | null; packingBagsBundles: number | null }[]
> {
  const rows = await prisma.expenseItem.findMany({
    where: { dailyRecordId: null, date: { not: null } },
    select: { date: true, amount: true, rollsKg: true, packingBagsBundles: true },
  });
  return rows.map((e) => ({ date: e.date!, amount: e.amount, rollsKg: e.rollsKg, packingBagsBundles: e.packingBagsBundles }));
}

export interface RevenueSummary {
  gross: number;
  pumpWaterTotal: number;
  sachetTotal: number; // factory + driver + truck deliveries combined
  expenses: number;
  net: number;
}

/**
 * `manualExpenses` = expenses added on the Expenses page (not on a daily
 * record) for the same period — they count in expenses/net like any other.
 */
export function computeRevenue(records: DailyRecordFull[], manualExpenses = 0): RevenueSummary {
  let pumpWaterTotal = 0;
  let sachetTotal = 0;
  let exp = 0;
  for (const r of records) {
    sachetTotal += r.factoryBags * r.factoryPricePerBag;
    pumpWaterTotal += r.pumpWaterAmount;
    for (const d of r.driverSales) {
      sachetTotal += d.bags * d.pricePerBag;
    }
    for (const t of r.truckDeliveries) {
      sachetTotal += t.bags * t.pricePerBag;
    }
    // Truck fuel/hired cost is now its own "Truck fuel — X" / "Hired truck — X"
    // expense line (see buildTruckCostExpenses), so it's already counted via
    // recordTotalCosts below — adding it again here would double-count it.
    exp += recordTotalCosts(r);
  }
  exp += manualExpenses;
  const rev = pumpWaterTotal + sachetTotal;
  return { gross: rev, pumpWaterTotal, sachetTotal, expenses: exp, net: rev - exp };
}
