import { getCurrentUser } from "@/lib/auth-helpers";
import { isApprover, isSuperAdmin } from "@/lib/roles";
import {
  getApprovedRecordsSorted,
  getAllApprovedRecordsEverSorted,
  recordProdTotal,
  recordDriverBagsTotal,
  recordTruckDeliveryBagsTotal,
  recordTotalCosts,
} from "@/lib/records";
import { computeRevenue, getManualExpenses } from "@/lib/revenue";
import { filterRecordsByRange, parseRange, RANGE_OPTIONS, RANGE_LABEL } from "@/lib/ranges";
import { formatMoney } from "@/lib/money";
import { getDailyReportSmsPhones } from "@/lib/settings";
import KpiCard from "@/components/ui/KpiCard";
import RangeTabs from "@/components/ui/RangeTabs";
import ViewAllModal from "@/components/ui/ViewAllModal";
import { LineTrendChart } from "@/components/charts/DynamicTrendChart";
import PrintButton from "@/components/shared/PrintButton";
import DailyReportSmsPhoneEditor from "@/components/reports/DailyReportSmsPhoneEditor";
import SendDailyReportSmsButton from "@/components/reports/SendDailyReportSmsButton";
import ReportPeriodPicker from "@/components/reports/ReportPeriodPicker";
import SummaryPdfButton from "@/components/reports/SummaryPdfButton";
import { buildPeriodSummary } from "@/lib/periodSummary";
import { formatDay, todayISO, MONTH_NAMES } from "@/lib/week";

function parseDate(value: string | undefined): string {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
}

/** "December 2026" for a whole month, "Week of …" for a Sunday–Saturday week, otherwise the dates. */
function periodName(from: string, to: string): string {
  if (from && to) {
    const f = new Date(from + "T00:00:00Z");
    const t = new Date(to + "T00:00:00Z");
    const lastOfMonth = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0));
    if (f.getUTCDate() === 1 && t.getTime() === lastOfMonth.getTime()) {
      return `${MONTH_NAMES[f.getUTCMonth()]} ${f.getUTCFullYear()}`;
    }
    if (f.getUTCDay() === 0 && (t.getTime() - f.getTime()) / 86400000 === 6) {
      return `Week of ${formatDay(from)} to ${formatDay(to)}`;
    }
    return from === to ? formatDay(from) : `${formatDay(from)} to ${formatDay(to)}`;
  }
  return from ? `From ${formatDay(from)}` : `Up to ${formatDay(to)}`;
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string }>;
}) {
  const sp = await searchParams;
  let from = parseDate(sp.from);
  let to = parseDate(sp.to);
  if (from && to && from > to) [from, to] = [to, from];
  // Picked dates (last week, a month, custom) override the tabs.
  const range = from || to ? "custom" : parseRange(sp.range) === "custom" ? "week" : parseRange(sp.range);
  const custom = { from: from || undefined, to: to || undefined };
  const today = todayISO();
  const user = await getCurrentUser();
  const approver = user ? isApprover(user.role) : false;
  const superAdmin = user ? isSuperAdmin(user.role) : false;
  const dailyReportSmsPhones = superAdmin ? await getDailyReportSmsPhones() : [];

  const approvedRecords = await getApprovedRecordsSorted();
  // A picked period can reach back before the last archive, so it looks at every approved record.
  const records =
    range === "custom"
      ? filterRecordsByRange(await getAllApprovedRecordsEverSorted(), range, custom)
      : filterRecordsByRange(approvedRecords, range);
  const mostRecentApproved = approvedRecords[approvedRecords.length - 1];

  const bagsSold = records.reduce(
    (s, r) => s + r.factoryBags + recordDriverBagsTotal(r) + recordTruckDeliveryBagsTotal(r),
    0
  );
  const pumpTotal = records.reduce((s, r) => s + r.pumpWaterAmount, 0);
  const produced = records.reduce((s, r) => s + recordProdTotal(r), 0);
  const manualExpenses = filterRecordsByRange(await getManualExpenses(), range, custom);
  const summary = buildPeriodSummary(records, manualExpenses);
  const periodLabel =
    range === "custom"
      ? periodName(from, to)
      : `${RANGE_LABEL[range].charAt(0).toUpperCase()}${RANGE_LABEL[range].slice(1)}${
          summary.firstDate ? ` (${formatDay(summary.firstDate)} to ${formatDay(summary.lastDate!)})` : ""
        }`;
  const summaryFileName =
    range === "custom" ? `summary_${from || "start"}_to_${to || today}.pdf` : `summary_${range}_${today}.pdf`;
  const money = (n: number) => formatMoney(Math.round(n));
  const summaryItem = (label: string, value: string, sub?: string) => (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>{label}</div>
      <b>{value}</b>
      {sub && <div style={{ fontSize: 11.5, color: "var(--text-dim)" }}>{sub}</div>}
    </div>
  );
  const revenue = computeRevenue(
    records,
    manualExpenses.reduce((s, e) => s + e.amount, 0)
  );

  const labels = records.map((r) => r.date.slice(5));
  const series = records.map((r) => r.factoryBags + recordDriverBagsTotal(r) + recordTruckDeliveryBagsTotal(r));

  const recordDetailTable = (
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Produced</th>
          <th>Factory sales</th>
          <th>Driver sales</th>
          <th>Truck deliveries</th>
          <th>Pump water</th>
          <th>Leakages</th>
          <th>Expenses</th>
          <th>Closing stock</th>
        </tr>
      </thead>
      <tbody>
        {records.length === 0 ? (
          <tr>
            <td colSpan={9} style={{ textAlign: "center", color: "var(--text-faint)" }}>
              No approved records in this range
            </td>
          </tr>
        ) : (
          records.map((r) => (
            <tr key={r.id}>
              <td>{r.date}</td>
              <td>{recordProdTotal(r)}</td>
              <td>
                {r.factoryBags} @ {formatMoney(r.factoryPricePerBag)}
                {r.factoryBagsFromLeakage > 0 ? ` (${r.factoryBagsFromLeakage} rebagged)` : ""}
              </td>
              <td>{recordDriverBagsTotal(r)} bags</td>
              <td>{recordTruckDeliveryBagsTotal(r)} bags</td>
              <td>{formatMoney(r.pumpWaterAmount)}</td>
              <td>{r.leakageBags}</td>
              <td>{formatMoney(recordTotalCosts(r))}</td>
              <td>{r.closingStock}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );

  return (
    <div>
      <div className="topbar">
        <div>
          <h1>Reports</h1>
          <div className="sub">Sales, production &amp; revenue — weekly, monthly, yearly or overall</div>
        </div>
        <PrintButton />
      </div>
      <RangeTabs basePath="/reports" current={range} options={RANGE_OPTIONS} />
      <ReportPeriodPicker key={`${from}|${to}`} today={today} from={from} to={to} />

      <div className="card" style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
          <div>
            <div className="section-title">Summary — {periodLabel}</div>
            <div className="section-sub">
              {summary.days} approved day{summary.days === 1 ? "" : "s"} in this period.
            </div>
          </div>
          <SummaryPdfButton summary={summary} periodLabel={periodLabel} fileName={summaryFileName} showNet={approver} />
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
            gap: 14,
            marginTop: 12,
          }}
        >
          {summaryItem("Bags produced", String(summary.produced))}
          {summaryItem(
            "Bags sold",
            String(summary.bagsSold),
            `Factory ${summary.factoryBags} · Drivers ${summary.driverBags} · Trucks ${summary.truckBags}`
          )}
          {summaryItem("Total income", money(summary.totalIncome), `Pump water ${money(summary.pumpWater)}`)}
          {summaryItem("Packing bags bought", `${summary.packingBagsBundles.toFixed(1)} bundles`, money(summary.packingBagsCost))}
          {summaryItem("Rolls bought", `${summary.rollsKg.toFixed(1)} kg`, money(summary.rollsCost))}
          {summaryItem(
            "Total expenses",
            money(summary.totalExpenses),
            `Incl. packer pay ${money(summary.packerPay)}${summary.manualExpenses ? ` · manual ${money(summary.manualExpenses)}` : ""}`
          )}
          {approver && summaryItem("Net (income − expenses)", money(summary.net))}
          {summaryItem(
            "Stock",
            summary.closingStock == null ? "—" : `${summary.closingStock} bags at the end`,
            summary.openingStock == null ? undefined : `Started at ${summary.openingStock}`
          )}
          {summaryItem("Leakages", `${summary.leakagesNew} new`, `${summary.leakageWaste} wasted · ${summary.bonusBags} bonus bags given`)}
        </div>
      </div>

      {superAdmin && (
        <DailyReportSmsPhoneEditor
          initialPhones={dailyReportSmsPhones}
          latestApprovedRecord={mostRecentApproved ? { id: mostRecentApproved.id, date: mostRecentApproved.date } : null}
        />
      )}

      <div className="grid grid-4" style={{ marginBottom: 18 }}>
        <KpiCard label="Total Bags Sold" value={bagsSold} />
        <KpiCard label="Pump Water Sales" value={formatMoney(pumpTotal)} />
        <KpiCard label="Total Bags Produced" value={produced} />
        <KpiCard label="Total Expenses" value={formatMoney(revenue.expenses)} />
      </div>
      {approver && (
        <div className="grid grid-4" style={{ marginBottom: 18 }}>
          <KpiCard label="Net Revenue" value={formatMoney(revenue.net)} />
        </div>
      )}
      <div className="card">
        <div className="section-title">Sales trend — {range === "custom" ? periodLabel : RANGE_LABEL[range]}</div>
        <LineTrendChart labels={labels} series={[{ label: "Bags sold", data: series, color: "#3FDE9A" }]} />
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div className="section-title">Record detail</div>
          <ViewAllModal title="All Records — Detail">{recordDetailTable}</ViewAllModal>
        </div>
        <div className="table-wrap">{recordDetailTable}</div>
      </div>
    </div>
  );
}
