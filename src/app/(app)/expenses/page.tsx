import { getCurrentUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { canViewExpenses } from "@/lib/roles";
import { formatMoney } from "@/lib/money";
import { currentWeekKey, weekKeyOf, MONTH_NAMES, todayISO, isLastDayOfMonth } from "@/lib/week";
import { getPackerTotalsMap } from "@/lib/packerPay";
import KpiCard from "@/components/ui/KpiCard";
import RangeTabs from "@/components/ui/RangeTabs";
import Pill from "@/components/ui/Pill";
import ViewAllModal from "@/components/ui/ViewAllModal";
import ExpensePaymentControl from "@/components/expenses/ExpensePaymentControl";
import ExpensePaymentHistory from "@/components/expenses/ExpensePaymentHistory";
import DeleteExpenseButton from "@/components/expenses/DeleteExpenseButton";
import MaterialUsageCard, { type MaterialQtyRow } from "@/components/expenses/MaterialUsageCard";
import PackerPaymentControl from "@/components/packers/PackerPaymentControl";
import PackerPaymentHistory from "@/components/packers/PackerPaymentHistory";
import SalaryPaymentControl from "@/components/salary/SalaryPaymentControl";
import SalaryPaymentHistory from "@/components/salary/SalaryPaymentHistory";
import ExpenseDateFilter from "@/components/expenses/ExpenseDateFilter";
import AddExpenseButton from "@/components/expenses/AddExpenseButton";
import ExportExpensesPdfButton, { type ExpenseExportRow } from "@/components/expenses/ExportExpensesPdfButton";
import { formatDay } from "@/lib/week";
import ClampText from "@/components/ui/ClampText";

function groupQtyByPeriod(
  entries: { date: string; qty: number }[],
  keyFn: (date: string) => string,
  labelFn: (key: string) => string,
  limit: number
): MaterialQtyRow[] {
  const totals = new Map<string, number>();
  for (const e of entries) {
    const key = keyFn(e.date);
    totals.set(key, (totals.get(key) ?? 0) + e.qty);
  }
  // localeCompare with numeric:true so "...-W9" sorts before "...-W10" —
  // plain string sort would put W10 before W9 lexicographically.
  const keys = [...totals.keys()].sort((a, b) => b.localeCompare(a, undefined, { numeric: true })).slice(0, limit);
  return keys.map((key) => ({ label: labelFn(key), qty: totals.get(key)! }));
}

function materialHistory(entries: { date: string; qty: number }[]) {
  const wk = currentWeekKey();
  return {
    weekQty: entries.filter((e) => weekKeyOf(e.date) === wk).reduce((s, e) => s + e.qty, 0),
    // Only the current (still-ongoing) week is shown at week granularity —
    // once a week is over, its totals live on in "By month" instead of also
    // lingering here as a separate historical row.
    weeklyHistory: groupQtyByPeriod(entries, (d) => weekKeyOf(d), (k) => k, 1),
    monthlyHistory: groupQtyByPeriod(
      entries,
      (d) => d.slice(0, 7),
      (k) => `${MONTH_NAMES[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`,
      12
    ),
    yearlyHistory: groupQtyByPeriod(entries, (d) => d.slice(0, 4), (k) => k, 10),
  };
}

type StatusFilter = "unpaid" | "paid" | "all";

function parseStatus(value: string | undefined): StatusFilter {
  return value === "paid" || value === "all" ? value : "unpaid";
}

function parseDate(value: string | undefined): string {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
}

/** 'YYYY-MM-DD' of a timestamp in Lagos time. */
function lagosDate(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
}

/** "December 2026" for a whole month, "Week of …" for a Sunday–Saturday week, otherwise null. */
function periodName(from: string, to: string): string | null {
  const f = new Date(from + "T00:00:00Z");
  const t = new Date(to + "T00:00:00Z");
  const lastOfMonth = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0));
  if (f.getUTCDate() === 1 && t.getTime() === lastOfMonth.getTime()) {
    return `${MONTH_NAMES[f.getUTCMonth()]} ${f.getUTCFullYear()}`;
  }
  if (f.getUTCDay() === 0 && (t.getTime() - f.getTime()) / 86400000 === 6) {
    return `Week of ${formatDay(from)} to ${formatDay(to)}`;
  }
  return null;
}

function qtyText(rollsKg: number | null, bundles: number | null): string {
  if (rollsKg != null) return `${rollsKg.toFixed(1)} kg`;
  if (bundles != null) return `${bundles.toFixed(1)} bundle${bundles === 1 ? "" : "s"}`;
  return "—";
}

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; from?: string; to?: string; q?: string }>;
}) {
  const sp = await searchParams;
  const status = parseStatus(sp.status);
  // Optional date range — searches expense lines by their daily record's date.
  let from = parseDate(sp.from);
  let to = parseDate(sp.to);
  if (from && to && from > to) [from, to] = [to, from];
  const ranged = !!(from || to);
  const dateFilter = ranged ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {};
  // Text search — matches the expense description, or the packer/staff member's name.
  const q = (sp.q ?? "").trim().slice(0, 80);
  const qLower = q.toLowerCase();
  const nameMatches = (name: string) => !q || name.toLowerCase().includes(qLower);
  // Counted expenses: lines on approved daily records, plus manual ones (no daily record).
  const countedExpense = { OR: [{ dailyRecord: { status: "APPROVED" as const } }, { dailyRecordId: null }] };
  const searched = ranged || !!q;
  // Payments are timestamps — the range covers whole days in Lagos time (UTC+1).
  const paidAtFilter = ranged
    ? {
        paidAt: {
          ...(from ? { gte: new Date(`${from}T00:00:00+01:00`) } : {}),
          ...(to ? { lte: new Date(`${to}T23:59:59.999+01:00`) } : {}),
        },
      }
    : {};
  const user = await getCurrentUser();
  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const canRecordPayment = user ? canViewExpenses(user.role) : false;
  const canRevertPackerPayment = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const canRecordPackerPayment = user?.role === "ADMIN_STAFF" || canRevertPackerPayment;
  // Salary is more sensitive than routine expenses — Admin Staff can see
  // everything else on this page, but salary stays Admin/Super Admin only.
  const canSeeSalary = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const today = todayISO();
  const period = today.slice(0, 7);
  const payrollDue = isLastDayOfMonth(today);

  const [items, allTotals, unpaidCount, rollsEntriesRaw, packingBagsEntriesRaw, packers, packerTotalsMap, staff, paymentsThisPeriod, packerPaymentsInRange, salaryPaymentsInRange] =
    await Promise.all([
      prisma.expenseItem
        .findMany({
          where: {
            OR: [
              { dailyRecord: { status: "APPROVED", ...dateFilter } },
              { dailyRecordId: null, ...dateFilter },
            ],
            ...(q ? { description: { contains: q, mode: "insensitive" as const } } : {}),
            ...(status === "all" ? {} : { paid: status === "paid" }),
          },
          include: {
            dailyRecord: true,
            paidBy: true,
            createdBy: { select: { name: true } },
            _count: { select: { payments: true } },
          },
        })
        // Newest day first — a manual expense's own date sorts alongside daily record dates.
        .then((rows) =>
          rows.sort((a, b) => (b.dailyRecord?.date ?? b.date ?? "").localeCompare(a.dailyRecord?.date ?? a.date ?? ""))
        ),
      prisma.expenseItem.findMany({
        where: countedExpense,
        select: { amount: true, amountPaid: true },
      }),
      prisma.expenseItem.count({ where: { paid: false, ...countedExpense } }),
      prisma.expenseItem.findMany({
        where: { rollsKg: { not: null }, ...countedExpense },
        select: { rollsKg: true, date: true, dailyRecord: { select: { date: true } } },
      }),
      prisma.expenseItem.findMany({
        where: { packingBagsBundles: { not: null }, ...countedExpense },
        select: { packingBagsBundles: true, date: true, dailyRecord: { select: { date: true } } },
      }),
      prisma.packer.findMany(),
      getPackerTotalsMap(),
      canSeeSalary ? prisma.user.findMany({ where: { payrollEnabled: true, salaryAmount: { gt: 0 } } }) : Promise.resolve([]),
      canSeeSalary ? prisma.salaryPayment.findMany({ where: { period } }) : Promise.resolve([]),
      // In a date search, packer pay and salaries show as the payments made in that range
      // (what they're owed overall isn't tied to a day).
      ranged && status !== "unpaid"
        ? prisma.packerPayment.findMany({
            where: paidAtFilter,
            include: { packer: { select: { name: true } }, paidBy: { select: { name: true } } },
            orderBy: { paidAt: "desc" },
          })
        : Promise.resolve([]),
      ranged && status !== "unpaid" && canSeeSalary
        ? prisma.salaryPayment.findMany({
            where: paidAtFilter,
            include: { user: { select: { name: true, role: true } }, paidBy: { select: { name: true } } },
            orderBy: { paidAt: "desc" },
          })
        : Promise.resolve([]),
    ]);

  // Packer pay isn't per-day expense lines any more (see PackerPayment) — it's
  // folded into this page as one consolidated row per packer, filtered by the
  // same paid/unpaid/all tabs as everything else, so it shows up here without
  // being counted twice against any real ExpenseItem.
  const packerRows = (ranged ? [] : packers.filter((p) => nameMatches(p.name)))
    .map((p) => ({ packer: p, totals: packerTotalsMap.get(p.id) ?? { bags: 0, earned: 0, paid: 0, balanceAdjustment: 0, owing: 0 } }))
    .filter(({ totals }) => totals.earned > 0)
    .filter(({ totals }) => (status === "all" ? true : status === "paid" ? totals.owing <= 0 : totals.owing > 0));

  // Same idea for this month's salary — Super Admin is a hidden role, so
  // their own salary line only shows to another Super Admin viewing this.
  // An unpaid month only counts as a recognized expense once it's actually
  // due (the last day of the month) — before that it's still accruing, not
  // yet owed. Already-paid staff show immediately regardless of the date,
  // since that's a real transaction that already happened (e.g. paid early).
  const paymentByUserId = new Map(paymentsThisPeriod.map((p) => [p.userId, p]));
  const recognizedSalaryStaff = staff.filter(
    (s) => (s.role !== "SUPER_ADMIN" || isSuperAdmin) && (paymentByUserId.has(s.id) || payrollDue)
  );
  const salaryRows = (ranged ? [] : recognizedSalaryStaff.filter((s) => nameMatches(s.name)))
    .map((s) => ({ staffUser: s, payment: paymentByUserId.get(s.id) ?? null }))
    .filter(({ payment }) => (status === "all" ? true : status === "paid" ? payment !== null : payment === null));

  const visibleSalaryPayments = salaryPaymentsInRange.filter(
    (p) => (p.user.role !== "SUPER_ADMIN" || isSuperAdmin) && nameMatches(p.user.name)
  );
  const visiblePackerPayments = packerPaymentsInRange.filter((p) => nameMatches(p.packer.name));

  const packerAmount = [...packerTotalsMap.values()].reduce((s, t) => s + t.earned, 0);
  const packerPaid = [...packerTotalsMap.values()].reduce((s, t) => s + t.paid, 0);
  const salaryAmountTotal = recognizedSalaryStaff.reduce((s, u) => s + u.salaryAmount, 0);
  const salaryPaidTotal = recognizedSalaryStaff.reduce((s, u) => s + (paymentByUserId.get(u.id)?.amount ?? 0), 0);

  const totalAmount = allTotals.reduce((s, e) => s + e.amount, 0) + packerAmount + salaryAmountTotal;
  const totalPaid = allTotals.reduce((s, e) => s + e.amountPaid, 0) + packerPaid + salaryPaidTotal;
  const totalOutstanding = totalAmount - totalPaid;
  const unpaidTotalCount =
    unpaidCount +
    [...packerTotalsMap.values()].filter((t) => t.owing > 0).length +
    recognizedSalaryStaff.filter((s) => !paymentByUserId.has(s.id)).length;

  const rolls = materialHistory(
    rollsEntriesRaw.map((e) => ({ date: e.dailyRecord?.date ?? e.date ?? "", qty: e.rollsKg ?? 0 }))
  );
  const packingBags = materialHistory(
    packingBagsEntriesRaw.map((e) => ({ date: e.dailyRecord?.date ?? e.date ?? "", qty: e.packingBagsBundles ?? 0 }))
  );

  const expensesTable = (
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Description</th>
          <th>Amount</th>
          <th>Qty</th>
          <th>Paid</th>
          <th>Remaining</th>
          <th>Status</th>
          <th>Last paid by</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {packerRows.map(({ packer, totals }) => {
          const pillStatus = totals.owing <= 0 ? "APPROVED" : totals.paid > 0 ? "PENDING" : "REJECTED";
          const label = totals.owing <= 0 ? "paid" : totals.paid > 0 ? "partial" : "unpaid";
          return (
            <tr key={`packer-${packer.id}`}>
              <td>Ongoing</td>
              <td>Packer pay — {packer.name}</td>
              <td>{formatMoney(totals.earned)}</td>
              <td>{totals.bags} bags</td>
              <td>{formatMoney(totals.paid)}</td>
              <td>{formatMoney(Math.max(0, totals.owing))}</td>
              <td>
                <Pill status={pillStatus}>{label}</Pill>
              </td>
              <td>—</td>
              <td style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                {canRecordPackerPayment ? (
                  <PackerPaymentControl
                    packerId={packer.id}
                    owing={totals.owing}
                    paid={totals.paid}
                    canRevert={canRevertPackerPayment}
                  />
                ) : totals.owing <= 0 ? (
                  <span style={{ fontSize: 12.5, color: "var(--green)" }}>Paid in full</span>
                ) : (
                  <span style={{ fontSize: 12.5, color: "var(--text-faint)" }}>{formatMoney(totals.owing)} owing</span>
                )}
                <PackerPaymentHistory packerId={packer.id} name={packer.name} />
              </td>
            </tr>
          );
        })}
        {salaryRows.map(({ staffUser, payment }) => {
          const paid = payment !== null;
          const amountPaid = payment?.amount ?? 0;
          const remaining = staffUser.salaryAmount - amountPaid;
          const pillStatus = paid ? "APPROVED" : "REJECTED";
          return (
            <tr key={`salary-${staffUser.id}`}>
              <td>{period}</td>
              <td>Salary — {staffUser.name}</td>
              <td>{formatMoney(staffUser.salaryAmount)}</td>
              <td>—</td>
              <td>{formatMoney(amountPaid)}</td>
              <td>{formatMoney(Math.max(0, remaining))}</td>
              <td>
                <Pill status={pillStatus}>{paid ? "paid" : "unpaid"}</Pill>
              </td>
              <td>—</td>
              <td style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                {canSeeSalary ? (
                  <SalaryPaymentControl
                    userId={staffUser.id}
                    period={period}
                    initialPaid={paid}
                    salaryAmount={staffUser.salaryAmount}
                  />
                ) : paid ? (
                  <span style={{ fontSize: 12.5, color: "var(--green)" }}>Paid in full</span>
                ) : (
                  <span style={{ fontSize: 12.5, color: "var(--text-faint)" }}>{formatMoney(staffUser.salaryAmount)} owing</span>
                )}
                <SalaryPaymentHistory userId={staffUser.id} name={staffUser.name} />
              </td>
            </tr>
          );
        })}
        {visiblePackerPayments.map((p) => (
          <tr key={`packer-payment-${p.id}`}>
            <td>{lagosDate(p.paidAt)}</td>
            <td>Packer payment — {p.packer.name}</td>
            <td>{formatMoney(p.amount)}</td>
            <td>—</td>
            <td>{formatMoney(p.amount)}</td>
            <td>{formatMoney(0)}</td>
            <td>
              <Pill status="APPROVED">paid</Pill>
            </td>
            <td>{p.paidBy.name}</td>
            <td></td>
          </tr>
        ))}
        {visibleSalaryPayments.map((p) => (
          <tr key={`salary-payment-${p.id}`}>
            <td>{lagosDate(p.paidAt)}</td>
            <td>
              Salary ({p.period}) — {p.user.name}
            </td>
            <td>{formatMoney(p.amount)}</td>
            <td>—</td>
            <td>{formatMoney(p.amount)}</td>
            <td>{formatMoney(0)}</td>
            <td>
              <Pill status="APPROVED">paid</Pill>
            </td>
            <td>{p.paidBy.name}</td>
            <td></td>
          </tr>
        ))}
        {items.map((item) => {
          const remaining = item.amount - item.amountPaid;
          const pillStatus = item.paid ? "APPROVED" : item.amountPaid > 0 ? "PENDING" : "REJECTED";
          const label = item.paid ? "paid" : item.amountPaid > 0 ? "partial" : "unpaid";
          return (
            <tr key={item.id}>
              <td>{item.dailyRecord?.date ?? item.date}</td>
              <td>
                <ClampText text={item.description} maxWidth={280} />
                {!item.dailyRecordId && (
                  <div style={{ fontSize: 11, color: "var(--text-faint)" }}>
                    Added manually{item.createdBy ? ` by ${item.createdBy.name}` : ""}
                  </div>
                )}
              </td>
              <td>{formatMoney(item.amount)}</td>
              <td>
                {item.rollsKg != null
                  ? `${item.rollsKg.toFixed(1)} kg`
                  : item.packingBagsBundles != null
                    ? `${item.packingBagsBundles.toFixed(1)} bundle${item.packingBagsBundles === 1 ? "" : "s"}`
                    : "—"}
              </td>
              <td>{formatMoney(item.amountPaid)}</td>
              <td>{formatMoney(remaining)}</td>
              <td>
                <Pill status={pillStatus}>{label}</Pill>
              </td>
              <td>{item.paidBy ? item.paidBy.name : "—"}</td>
              <td style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                {canRecordPayment ? (
                  <ExpensePaymentControl id={item.id} amount={item.amount} amountPaid={item.amountPaid} />
                ) : remaining <= 0 ? (
                  <span style={{ fontSize: 12.5, color: "var(--green)" }}>Paid in full</span>
                ) : (
                  <span style={{ fontSize: 12.5, color: "var(--text-faint)" }}>{formatMoney(remaining)} owing</span>
                )}
                <ExpensePaymentHistory expenseItemId={item.id} count={item._count.payments} />
                {isSuperAdmin && <DeleteExpenseButton id={item.id} description={item.description} />}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const totalRowCount =
    packerRows.length + salaryRows.length + visiblePackerPayments.length + visibleSalaryPayments.length + items.length;

  // Exactly what the table shows, for the PDF export.
  const exportRows: ExpenseExportRow[] = [
    ...packerRows.map(({ packer, totals }) => ({
      date: "Ongoing",
      description: `Packer pay — ${packer.name}`,
      qty: `${totals.bags} bags`,
      amount: totals.earned,
      paid: totals.paid,
      remaining: Math.max(0, totals.owing),
      status: totals.owing <= 0 ? "paid" : totals.paid > 0 ? "partial" : "unpaid",
      paidBy: "—",
    })),
    ...salaryRows.map(({ staffUser, payment }) => ({
      date: period,
      description: `Salary — ${staffUser.name}`,
      qty: "—",
      amount: staffUser.salaryAmount,
      paid: payment?.amount ?? 0,
      remaining: Math.max(0, staffUser.salaryAmount - (payment?.amount ?? 0)),
      status: payment ? "paid" : "unpaid",
      paidBy: "—",
    })),
    ...visiblePackerPayments.map((p) => ({
      date: lagosDate(p.paidAt),
      description: `Packer payment — ${p.packer.name}`,
      qty: "—",
      amount: p.amount,
      paid: p.amount,
      remaining: 0,
      status: "paid",
      paidBy: p.paidBy.name,
    })),
    ...visibleSalaryPayments.map((p) => ({
      date: lagosDate(p.paidAt),
      description: `Salary (${p.period}) — ${p.user.name}`,
      qty: "—",
      amount: p.amount,
      paid: p.amount,
      remaining: 0,
      status: "paid",
      paidBy: p.paidBy.name,
    })),
    ...items.map((item) => ({
      date: item.dailyRecord?.date ?? item.date ?? "",
      description: item.dailyRecordId ? item.description : `${item.description} (manual)`,
      qty: qtyText(item.rollsKg, item.packingBagsBundles),
      amount: item.amount,
      paid: item.amountPaid,
      remaining: item.amount - item.amountPaid,
      status: item.paid ? "paid" : item.amountPaid > 0 ? "partial" : "unpaid",
      paidBy: item.paidBy ? item.paidBy.name : "—",
    })),
  ];
  const rangeTotal = exportRows.reduce((s, r) => s + r.amount, 0);
  const rangePaid = exportRows.reduce((s, r) => s + r.paid, 0);
  const rangeRemaining = exportRows.reduce((s, r) => s + r.remaining, 0);
  const rangeLabel = ranged
    ? from && to
      ? periodName(from, to) ?? (from === to
        ? formatDay(from)
        : `${formatDay(from)} to ${formatDay(to)}`)
      : from
        ? `From ${formatDay(from)}`
        : `Up to ${formatDay(to)}`
    : "All dates";
  const statusLabel =
    (status === "all" ? "Paid and unpaid" : status === "paid" ? "Paid only" : "Unpaid only") + (q ? ` | Search: "${q}"` : "");
  const fileName = `expenses_${from || "start"}_to_${to || todayISO()}_${status}.pdf`;
  const dateQuery = [from ? `from=${from}` : "", to ? `to=${to}` : "", q ? `q=${encodeURIComponent(q)}` : ""]
    .filter(Boolean)
    .join("&");

  return (
    <div>
      <div className="topbar">
        <div>
          <h1>Expenses</h1>
          <div className="sub">
            Every expense line logged on a daily record, across all days — plus packer pay (running total per
            packer){canSeeSalary ? " and staff salaries (added once due, at month-end, or once paid)" : ""}. Add
            one-off expenses with &quot;Add expense&quot;.
          </div>
        </div>
        {canRecordPayment && <AddExpenseButton today={today} />}
      </div>
      <div className="grid grid-5" style={{ marginBottom: 18 }}>
        <KpiCard
          label="Outstanding"
          value={formatMoney(totalOutstanding)}
          delta={`${unpaidTotalCount} item${unpaidTotalCount === 1 ? "" : "s"}`}
          deltaTone="neg"
        />
        <KpiCard label="Paid" value={formatMoney(totalPaid)} />
        <KpiCard label="Total" value={formatMoney(totalAmount)} />
        <MaterialUsageCard
          materialName="Rolls"
          unit="kg"
          icon="🧻"
          iconBg="rgba(47,215,196,.15)"
          iconColor="var(--teal)"
          {...rolls}
        />
        <MaterialUsageCard
          materialName="Packing Bags"
          unit="bundle"
          icon="📦"
          iconBg="rgba(124,110,245,.15)"
          iconColor="var(--accent)"
          {...packingBags}
        />
      </div>
      <ExpenseDateFilter key={`${from}|${to}|${q}`} status={status} from={from} to={to} q={q} today={today} />
      {searched && (
        <div className="card" style={{ marginBottom: 12, display: "flex", flexWrap: "wrap", gap: 18, alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>Showing</div>
            <b>
              {rangeLabel}
              {q ? ` · "${q}"` : ""}
            </b>
          </div>
          <div>
            <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>Total</div>
            <b>{formatMoney(rangeTotal)}</b>
          </div>
          <div>
            <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>Paid</div>
            <b>{formatMoney(rangePaid)}</b>
          </div>
          <div>
            <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>Outstanding</div>
            <b>{formatMoney(rangeRemaining)}</b>
          </div>
          <div className="hint" style={{ flexBasis: "100%", margin: 0 }}>
            {q ? "Matching the expense description, or the packer/staff name. " : ""}
            Expense lines are matched by their daily record&apos;s date (a manual expense by its own date). Packer pay and salaries show as the payments
            made in this range{status === "unpaid" ? " (switch to Paid or All to see them)" : ""}. The cards above
            stay all-time.
          </div>
        </div>
      )}
      <RangeTabs
        basePath="/expenses"
        current={status}
        paramName="status"
        extraQuery={dateQuery}
        options={[
          { value: "unpaid", label: "Unpaid" },
          { value: "paid", label: "Paid" },
          { value: "all", label: "All" },
        ]}
      />
      <div className="card">
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          <ExportExpensesPdfButton rows={exportRows} rangeLabel={rangeLabel} statusLabel={statusLabel} fileName={fileName} />
          <ViewAllModal title="All Expenses">{expensesTable}</ViewAllModal>
        </div>
        <div className="table-wrap">{expensesTable}</div>
        {totalRowCount === 0 && (
          <div className="empty">
            No {status === "all" ? "" : status} expenses{ranged ? ` for ${rangeLabel}` : ""}
            {q ? ` matching "${q}"` : ""}.
          </div>
        )}
      </div>
    </div>
  );
}
