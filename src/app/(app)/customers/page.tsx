import { getCurrentUser } from "@/lib/auth-helpers";
import { canManageCustomers } from "@/lib/roles";
import { prisma } from "@/lib/prisma";
import { getApprovedRecordsSorted, getAllApprovedRecordsEverSorted } from "@/lib/records";
import { computeIncentiveData, weeklyThresholdBonus } from "@/lib/incentives";
import { currentWeekKey } from "@/lib/week";
import { getWeeklyIncentiveSettings } from "@/lib/settings";
import AddCustomerButton from "@/components/customers/AddCustomerButton";
import CustomerNameDetail from "@/components/customers/CustomerNameDetail";
import CustomerPricingEditor from "@/components/customers/CustomerPricingEditor";
import DeleteCustomerButton from "@/components/customers/DeleteCustomerButton";
import SendEntitySmsButton from "@/components/shared/SendEntitySmsButton";
import WeeklyMailGenerator from "@/components/customers/WeeklyMailGenerator";
import ViewAllModal from "@/components/ui/ViewAllModal";
import { formatMoney } from "@/lib/money";
import { sendCustomerSms } from "./actions";
import { getAllWalletBalances } from "@/lib/wallets";

export default async function CustomersPage() {
  const user = await getCurrentUser();
  const [customers, approvedRecords, allApprovedRecordsEver, weeklySettings, smsTemplates, wallets] = await Promise.all([
    prisma.customer.findMany({ orderBy: { createdAt: "desc" } }),
    getApprovedRecordsSorted(),
    getAllApprovedRecordsEverSorted(),
    getWeeklyIncentiveSettings(),
    prisma.smsTemplate.findMany({ orderBy: { name: "asc" } }),
    getAllWalletBalances(),
  ]);
  const walletBalances = wallets.customers;
  // Weekly progress only reflects the current session (since the last archive);
  // yearly loyalty totals keep counting straight through an archive.
  const { customerWeekly } = computeIncentiveData(approvedRecords);
  const { customerYearly } = computeIncentiveData(allApprovedRecordsEver);
  const wk = currentWeekKey();
  const year = new Date().getFullYear();
  const canSetPricing = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const canDelete = user?.role === "SUPER_ADMIN";

  const customersTable = (
    <table>
      <thead>
        <tr>
          <th>Name</th>
          <th>Phone</th>
          <th>Price/bag (truck deliveries)</th>
          <th>Wallet</th>
          <th>Weekly bags</th>
          <th>Yearly bags</th>
          <th>Bonus status</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {customers.map((c) => {
          const wkBags = customerWeekly.get(c.id)?.[wk] ?? 0;
          const yrBags = customerYearly.get(c.id)?.[year] ?? 0;
          return (
            <tr key={c.id}>
              <td>
                <CustomerNameDetail
                  customerId={c.id}
                  name={c.name}
                  email={c.email}
                  phone={c.phone}
                  address={c.address}
                  pricePerBag={c.pricePerBag}
                  weeklyBags={wkBags}
                  yearlyBags={yrBags}
                  canEdit={user ? canManageCustomers(user.role) : false}
                />
              </td>
              <td>{c.phone || "—"}</td>
              <td>
                {canSetPricing ? (
                  <CustomerPricingEditor customerId={c.id} pricePerBag={c.pricePerBag} />
                ) : (
                  <span>{c.pricePerBag > 0 ? `${formatMoney(c.pricePerBag)}/bag` : "—"}</span>
                )}
              </td>
              <td>
                {walletBalances.has(c.id) ? (
                  <b style={{ color: (walletBalances.get(c.id) ?? 0) > 0 ? "var(--green)" : "var(--text-faint)" }}>
                    {formatMoney(walletBalances.get(c.id) ?? 0)}
                  </b>
                ) : (
                  <span style={{ color: "var(--text-faint)" }}>—</span>
                )}
              </td>
              <td>{wkBags}</td>
              <td>{yrBags}</td>
              <td>
                {wkBags >= weeklySettings.customerWeeklyThreshold ? (
                  <span className="pill approved">
                    +{weeklyThresholdBonus(wkBags, weeklySettings.customerWeeklyThreshold, weeklySettings.customerWeeklyBonus)}{" "}
                    bonus qualified
                  </span>
                ) : (
                  <span className="pill pending">below threshold</span>
                )}
              </td>
              <td style={{ display: "flex", gap: 6, alignItems: "center" }}>
                {user && canManageCustomers(user.role) && c.phone && (
                  <SendEntitySmsButton
                    entityId={c.id}
                    entityName={c.name}
                    templates={smsTemplates}
                    sendAction={sendCustomerSms}
                    pricePerBag={c.pricePerBag}
                  />
                )}
                {canDelete && <DeleteCustomerButton id={c.id} name={c.name} />}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  return (
    <div>
      <div className="topbar">
        <div>
          <h1>Customers</h1>
          <div className="sub">Added by Admin Staff or Admin. Click a name for phone/address/email. Incentives &amp; weekly mail tracked here.</div>
        </div>
        {user && canManageCustomers(user.role) && <AddCustomerButton />}
      </div>
      <div className="card">
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}>
          <ViewAllModal title="All Customers">{customersTable}</ViewAllModal>
        </div>
        <div className="table-wrap">{customersTable}</div>
        {customers.length === 0 && <div className="empty">No customers added yet.</div>}
      </div>
      <WeeklyMailGenerator threshold={weeklySettings.customerWeeklyThreshold} bonus={weeklySettings.customerWeeklyBonus} />
    </div>
  );
}
