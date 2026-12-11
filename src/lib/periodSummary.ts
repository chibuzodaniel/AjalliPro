import type { DailyRecordFull } from "./records";
import { recordProdTotal, recordDriverBagsTotal, recordTruckDeliveryBagsTotal, recordPackerPayTotal } from "./records";

/** A manual expense (added on the Expenses page, not on a daily record). */
export interface ManualExpenseRow {
  date: string;
  amount: number;
  rollsKg: number | null;
  packingBagsBundles: number | null;
}

export interface PeriodDayRow {
  date: string;
  produced: number;
  sold: number;
  income: number;
  expenses: number;
  closingStock: number;
}

/** Everything the period summary (and its PDF) shows. */
export interface PeriodSummary {
  days: number;
  firstDate: string | null;
  lastDate: string | null;
  // Production & stock
  produced: number;
  openingStock: number | null;
  closingStock: number | null;
  leakagesNew: number;
  leakageWaste: number;
  bonusBags: number;
  // Sales (bags)
  factoryBags: number;
  driverBags: number;
  truckBags: number;
  bagsSold: number;
  // Income (₦)
  factoryIncome: number;
  driverIncome: number;
  truckIncome: number;
  pumpWater: number;
  totalIncome: number;
  // Costs (₦)
  recordExpenses: number;
  packerPay: number;
  manualExpenses: number;
  totalExpenses: number;
  net: number;
  // Materials bought
  rollsKg: number;
  rollsCost: number;
  packingBagsBundles: number;
  packingBagsCost: number;
  dayRows: PeriodDayRow[];
}

/** `records` sorted oldest first and already limited to the period; same for `manual`. */
export function buildPeriodSummary(records: DailyRecordFull[], manual: ManualExpenseRow[]): PeriodSummary {
  const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date));
  const s: PeriodSummary = {
    days: sorted.length,
    firstDate: sorted[0]?.date ?? null,
    lastDate: sorted[sorted.length - 1]?.date ?? null,
    produced: 0,
    openingStock: sorted[0]?.openingStock ?? null,
    closingStock: sorted[sorted.length - 1]?.closingStock ?? null,
    leakagesNew: 0,
    leakageWaste: 0,
    bonusBags: 0,
    factoryBags: 0,
    driverBags: 0,
    truckBags: 0,
    bagsSold: 0,
    factoryIncome: 0,
    driverIncome: 0,
    truckIncome: 0,
    pumpWater: 0,
    totalIncome: 0,
    recordExpenses: 0,
    packerPay: 0,
    manualExpenses: 0,
    totalExpenses: 0,
    net: 0,
    rollsKg: 0,
    rollsCost: 0,
    packingBagsBundles: 0,
    packingBagsCost: 0,
    dayRows: [],
  };

  for (const r of sorted) {
    const produced = recordProdTotal(r);
    const driverBags = recordDriverBagsTotal(r);
    const truckBags = recordTruckDeliveryBagsTotal(r);
    const factoryIncome = r.factoryBags * r.factoryPricePerBag;
    const driverIncome = r.driverSales.reduce((t, d) => t + d.bags * d.pricePerBag, 0);
    const truckIncome = r.truckDeliveries.reduce((t, d) => t + d.bags * d.pricePerBag, 0);
    const expenseLines = r.expenseItems.reduce((t, e) => t + e.amount, 0);
    const packerPay = recordPackerPayTotal(r);

    s.produced += produced;
    s.leakagesNew += r.leakageBags;
    s.leakageWaste += r.leakageWasteBags;
    s.bonusBags +=
      r.driverSales.reduce((t, d) => t + d.bonusBags, 0) +
      r.truckDeliveries.reduce((t, d) => t + d.bonusBags, 0) +
      r.incentiveBonusBags +
      r.incentiveBonusBagsFromLeakage;
    s.factoryBags += r.factoryBags;
    s.driverBags += driverBags;
    s.truckBags += truckBags;
    s.factoryIncome += factoryIncome;
    s.driverIncome += driverIncome;
    s.truckIncome += truckIncome;
    s.pumpWater += r.pumpWaterAmount;
    s.recordExpenses += expenseLines;
    s.packerPay += packerPay;
    for (const e of r.expenseItems) {
      if (e.rollsKg != null) {
        s.rollsKg += e.rollsKg;
        s.rollsCost += e.amount;
      }
      if (e.packingBagsBundles != null) {
        s.packingBagsBundles += e.packingBagsBundles;
        s.packingBagsCost += e.amount;
      }
    }
    s.dayRows.push({
      date: r.date,
      produced,
      sold: r.factoryBags + driverBags + truckBags,
      income: factoryIncome + driverIncome + truckIncome + r.pumpWaterAmount,
      expenses: expenseLines + packerPay,
      closingStock: r.closingStock,
    });
  }

  for (const e of manual) {
    s.manualExpenses += e.amount;
    if (e.rollsKg != null) {
      s.rollsKg += e.rollsKg;
      s.rollsCost += e.amount;
    }
    if (e.packingBagsBundles != null) {
      s.packingBagsBundles += e.packingBagsBundles;
      s.packingBagsCost += e.amount;
    }
  }

  s.bagsSold = s.factoryBags + s.driverBags + s.truckBags;
  s.totalIncome = s.factoryIncome + s.driverIncome + s.truckIncome + s.pumpWater;
  s.totalExpenses = s.recordExpenses + s.packerPay + s.manualExpenses;
  s.net = s.totalIncome - s.totalExpenses;
  return s;
}
