import { getCurrentUser } from "@/lib/auth-helpers";
import { canManageDrivers, isApprover } from "@/lib/roles";
import { prisma } from "@/lib/prisma";
import { getApprovedRecordsSorted } from "@/lib/records";
import { computeIncentiveData, weeklyThresholdBonus } from "@/lib/incentives";
import { currentWeekKey } from "@/lib/week";
import { getWeeklyIncentiveSettings } from "@/lib/settings";
import { formatMoney } from "@/lib/money";
import Pill from "@/components/ui/Pill";
import AddDriverButton from "@/components/drivers/AddDriverButton";
import DriverPricingEditor from "@/components/drivers/DriverPricingEditor";
import DriverNameDetail from "@/components/drivers/DriverNameDetail";
import DeleteDriverButton from "@/components/drivers/DeleteDriverButton";
import ApproveRejectButtons from "@/components/shared/ApproveRejectButtons";
import SendEntitySmsButton from "@/components/shared/SendEntitySmsButton";
import ViewAllModal from "@/components/ui/ViewAllModal";
import { approveDriver, rejectDriver, sendDriverSms } from "./actions";
import { getAllWalletBalances } from "@/lib/wallets";

export default async function DriversPage() {
  const user = await getCurrentUser();
  const [drivers, approvedRecords, weeklySettings, smsTemplates, wallets] = await Promise.all([
    prisma.driver.findMany({ include: { createdBy: true }, orderBy: { createdAt: "desc" } }),
    getApprovedRecordsSorted(),
    getWeeklyIncentiveSettings(),
    prisma.smsTemplate.findMany({ orderBy: { name: "asc" } }),
    getAllWalletBalances(),
  ]);
  const walletBalances = wallets.drivers;
  const { driverWeekly } = computeIncentiveData(approvedRecords);
  const wk = currentWeekKey();
  const approver = user ? isApprover(user.role) : false;
  const canSetPricing = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const canDelete = user?.role === "SUPER_ADMIN";

  const driversTable = (
    <table>
      <thead>
        <tr>
          <th>Name</th>
          <th>Phone</th>
          <th>Price/bag &amp; loading fee/bag</th>
          <th>Wallet</th>
          <th>Weekly bags</th>
          <th>Status</th>
          <th>Added by</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {drivers.map((d) => {
          const wkBags = driverWeekly.get(d.id)?.[wk] ?? 0;
          return (
            <tr key={d.id}>
              <td>
                <DriverNameDetail
                  driverId={d.id}
                  name={d.name}
                  phone={d.phone}
                  pricePerBag={d.pricePerBag}
                  loadingFee={d.loadingFee}
                  status={d.status}
                  weeklyBags={wkBags}
                  canEdit={user ? canManageDrivers(user.role) : false}
                />
              </td>
              <td>{d.phone || "—"}</td>
              <td>
                {canSetPricing ? (
                  <DriverPricingEditor driverId={d.id} pricePerBag={d.pricePerBag} loadingFee={d.loadingFee} />
                ) : (
                  <span>
                    {formatMoney(d.pricePerBag)}/bag + {formatMoney(d.loadingFee)}/bag loading
                  </span>
                )}
              </td>
              <td>
                {walletBalances.has(d.id) ? (
                  <b style={{ color: (walletBalances.get(d.id) ?? 0) > 0 ? "var(--green)" : "var(--text-faint)" }}>
                    {formatMoney(walletBalances.get(d.id) ?? 0)}
                  </b>
                ) : (
                  <span style={{ color: "var(--text-faint)" }}>—</span>
                )}
              </td>
              <td>
                {wkBags}
                {wkBags >= weeklySettings.driverWeeklyThreshold ? ` 🎉 +${weeklyThresholdBonus(wkBags, weeklySettings.driverWeeklyThreshold, weeklySettings.driverWeeklyBonus)} bonus` : ""}
              </td>
              <td>
                <Pill status={d.status}>{d.status.toLowerCase()}</Pill>
              </td>
              <td>{d.createdBy.name}</td>
              <td style={{ display: "flex", gap: 6, alignItems: "center" }}>
                {approver && d.status === "PENDING" && (
                  <ApproveRejectButtons id={d.id} onApprove={approveDriver} onReject={rejectDriver} />
                )}
                {user && canManageDrivers(user.role) && d.phone && (
                  <SendEntitySmsButton entityId={d.id} entityName={d.name} templates={smsTemplates} sendAction={sendDriverSms} />
                )}
                {canDelete && <DeleteDriverButton id={d.id} name={d.name} />}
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
          <h1>Drivers</h1>
          <div className="sub">Added by Admin Staff, approved by Admin/Super Admin</div>
        </div>
        {user && canManageDrivers(user.role) && <AddDriverButton />}
      </div>
      <div className="card">
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}>
          <ViewAllModal title="All Drivers">{driversTable}</ViewAllModal>
        </div>
        <div className="table-wrap">{driversTable}</div>
        {drivers.length === 0 && <div className="empty">No drivers added yet.</div>}
      </div>
    </div>
  );
}
