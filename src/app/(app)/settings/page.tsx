import { getCurrentUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { isApprover } from "@/lib/roles";
import { SUPER_ADMIN_EMAIL } from "@/lib/auth";
import { latestClosingStock } from "@/lib/stock";
import { getWeeklyIncentiveSettings, getEmailTemplateSettings, getPricingSettings } from "@/lib/settings";
import WeeklyIncentiveEditor from "@/components/settings/WeeklyIncentiveEditor";
import EmailTemplateEditor from "@/components/settings/EmailTemplateEditor";
import FactoryPriceEditor from "@/components/settings/FactoryPriceEditor";
import PackerPriceEditor from "@/components/settings/PackerPriceEditor";
import MaterialPriceEditor from "@/components/settings/MaterialPriceEditor";
import TruckFeeEditor from "@/components/settings/TruckFeeEditor";
import ProductionCalculator from "@/components/settings/ProductionCalculator";
import UsersList from "@/components/settings/UsersList";
import ResetSystemButton from "@/components/settings/ResetSystemButton";
import SmsTemplatesManager from "@/components/settings/SmsTemplatesManager";
import BankAccountsManager from "@/components/settings/BankAccountsManager";
import PackingBagTypesManager from "@/components/settings/PackingBagTypesManager";
import WorkFreeCalendar from "@/components/settings/WorkFreeCalendar";
import { todayISO } from "@/lib/week";
import { getBankAccountsWithBalances } from "@/lib/bankAccounts";
import { getPackingBagTypes } from "@/lib/settings";
import { getResetPreviewCounts, updateRollsPriceSetting } from "./actions";

export default async function SettingsPage() {
  const user = await getCurrentUser();
  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const isAdminOrSuperAdmin = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const isSeniorAdmin = (user?.email ?? "").toLowerCase() === SUPER_ADMIN_EMAIL;
  const canSeeUsers = user ? isApprover(user.role) : false;

  const [stock, weeklySettings, emailTemplate, pricing, packingBagTypes, smsTemplates, bankAccounts, usersRaw, resetCounts, workFreeDays, recordDates] = await Promise.all([
    latestClosingStock(),
    getWeeklyIncentiveSettings(),
    getEmailTemplateSettings(),
    getPricingSettings(),
    getPackingBagTypes(),
    prisma.smsTemplate.findMany({ orderBy: { name: "asc" } }),
    isAdminOrSuperAdmin ? getBankAccountsWithBalances() : Promise.resolve([]),
    canSeeUsers
      ? prisma.user.findMany({
          orderBy: [{ role: "asc" }, { name: "asc" }],
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            dailyRecordApprover: true,
            canEdit: true,
            stayLoggedIn: true,
            createdAt: true,
          },
        })
      : Promise.resolve([]),
    isSeniorAdmin ? getResetPreviewCounts() : Promise.resolve(null),
    prisma.workFreeDay.findMany({ include: { createdBy: { select: { name: true } } } }),
    prisma.dailyRecord.findMany({ where: { archivedAt: null }, select: { date: true, status: true } }),
  ]);
  const allUsers = usersRaw.map((u) => ({ ...u, isPrimary: u.email.toLowerCase() === SUPER_ADMIN_EMAIL }));

  return (
    <div>
      <div className="topbar">
        <div>
          <h1>Settings</h1>
          <div className="sub">
            {isSuperAdmin
              ? "Weekly incentives & production requirement — Super Admin only editing"
              : "Factory sale pricing — Admin editing"}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="section-title">Work-free days calendar</div>
        <div className="section-sub">
          Days with no work. Sundays are work-free by default; other days (holidays, shutdowns) are marked here. A new
          daily record can&apos;t skip a day unless it&apos;s work-free. Tap a day to change it
          {isAdminOrSuperAdmin ? "" : " (Admin/Super Admin only)"} — mark a Sunday as a working day if work happened.
        </div>
        <WorkFreeCalendar
          days={workFreeDays.map((d) => ({
            id: d.id,
            date: d.date,
            reason: d.reason,
            working: d.working,
            createdByName: d.createdBy.name,
          }))}
          records={recordDates}
          today={todayISO()}
          canEdit={isAdminOrSuperAdmin}
        />
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="section-title">Factory sale price</div>
        <div className="section-sub">
          The fixed ₦/bag price used for factory (walk-in) sales on the Daily Record form. Regular staff see this
          price read-only when logging a sale; only Admin/Super Admin can change it here.
        </div>
        <FactoryPriceEditor initial={pricing.factoryPricePerBag} />
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="section-title">Packer pay rate</div>
        <div className="section-sub">
          One ₦/bag rate applied to every packer, wherever their name is typed on the Daily Record form. Changing it
          only affects production logged from now on — past entries keep the rate that applied at the time.
        </div>
        <PackerPriceEditor initial={pricing.packerPricePerBag} />
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="section-title">Rolls price</div>
        <div className="section-sub">
          ₦/kg used to work out how many kg of rolls a "Rolls" expense on the Daily Record form bought. Changing it
          only affects rolls entries logged from now on — past entries keep the rate that applied at the time.
        </div>
        <MaterialPriceEditor
          label="Rolls price"
          field="rollsPricePerKg"
          unit="kg"
          initial={pricing.rollsPricePerKg}
          action={updateRollsPriceSetting}
        />
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="section-title">Packing bag types</div>
        <div className="section-sub">
          Define the different kinds of packing bags you buy (e.g. by size or supplier), each with its own ₦/bundle
          price. On the Daily Record form, typing one of these names as an expense description works out how many
          bundles that expense bought. Changing a price only affects entries logged from now on — past entries keep
          the rate that applied at the time.
        </div>
        <PackingBagTypesManager types={packingBagTypes} />
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="section-title">Truck delivery fees</div>
        <div className="section-sub">
          ₦/bag rates for truck deliveries. Loading and offloading apply either way (own truck or hired); hired
          truck cost only applies to hired deliveries, replacing manual entry — it's calculated automatically once
          bags are entered. All three are waivable per delivery on the Daily Record form. Changing a rate only
          affects deliveries logged from now on.
        </div>
        <TruckFeeEditor
          initialLoading={pricing.truckLoadingFeePerBag}
          initialOffloading={pricing.truckOffloadingFeePerBag}
          initialHiredCost={pricing.truckHiredCostPerBag}
        />
      </div>

      {canSeeUsers && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="section-title">Users</div>
          <div className="section-sub">
            Everyone with an account. Super Admin always sees and approves daily records; an Admin only sees and
            approves them once Super Admin assigns them here — unassigned Admins won&apos;t see that section at all
            on the Approvals page.
          </div>
          <UsersList users={allUsers} canAssign={isSuperAdmin} isSeniorAdmin={isSeniorAdmin} currentUserId={user?.id ?? ""} />
        </div>
      )}

      {isAdminOrSuperAdmin && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="section-title">Company bank accounts</div>
          <div className="section-sub">
            Shown on the Daily Record form so whoever logs the day's sales can tick which account the money will be
            sent to and how much; Admin/Super Admin then confirms it actually landed — only confirmed amounts count
            toward the balance below. Admin/Super Admin can also debit an account directly (e.g. a bank charge or a
            withdrawal) or credit it directly (e.g. a cash deposit or capital injection). One account can be set as
            the default: every approved daily record's full sales revenue auto-deposits into it and every expense
            auto-debits from it as it's actually paid, both starting the moment it's set (not retroactively) — the
            Daily Record form's bank-amount-sent has no effect on that one account's balance once it's the default.
            Super Admin manages the accounts themselves (add, edit, starting balance, deactivate) — deactivating
            hides an account from the Daily Record picker without affecting past records.
          </div>
          <BankAccountsManager accounts={bankAccounts} canManage={isSuperAdmin} canAddTransaction={isAdminOrSuperAdmin} />
        </div>
      )}

      {isSuperAdmin && (
        <>
          <div className="card" style={{ marginTop: 16 }}>
            <div className="section-title">Weekly incentive thresholds</div>
            <div className="section-sub">
              Customers reaching the threshold bags in a week qualify for the bonus bags shown on Incentive Tracking;
              same for drivers, with their own threshold/bonus.
            </div>
            <WeeklyIncentiveEditor initial={weeklySettings} />
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <div className="section-title">Weekly mail email template</div>
            <div className="section-sub">
              Customize the subject line, intro, and signature used when the weekly customer mail is sent from the
              Customers page. The bag totals and bonus line stay computed automatically.
            </div>
            <EmailTemplateEditor initial={emailTemplate} />
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <div className="section-title">SMS templates</div>
            <div className="section-sub">
              Reusable message templates (e.g. "Delivery Successful") — sent manually from the SMS button on a
              customer's row, never automatically. Requires BULKSMSNIGERIA_API_TOKEN and
              BULKSMSNIGERIA_SENDER_ID to be set before sending works.
            </div>
            <SmsTemplatesManager templates={smsTemplates} />
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <div className="section-title">Production requirement (today)</div>
            <div className="section-sub">
              Suggested bags to produce today to cover expected demand and keep a safety buffer.
            </div>
            <ProductionCalculator currentStock={stock} />
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <div className="section-title">About this system</div>
            <div className="section-sub" style={{ lineHeight: 1.6 }}>
              Sign-in uses real hashed-password accounts and a database behind this app (via Prisma), replacing the
              original prototype&apos;s browser-only storage. Weekly customer mail sends for real via Brevo from the
              Customers page (once <code>BREVO_API_KEY</code> and <code>BREVO_FROM_EMAIL</code> are set) — it&apos;s
              triggered manually by an Admin/Admin Staff, not on an automatic schedule.
            </div>
          </div>
        </>
      )}

      {isSeniorAdmin && resetCounts && (
        <div className="card" style={{ marginTop: 16, borderColor: "var(--red)" }}>
          <div className="section-title" style={{ color: "var(--red)" }}>
            Danger zone
          </div>
          <div className="section-sub">
            Permanently clears all daily records, drivers, customers, packers, expenses, and settings back to a
            blank slate. Only visible to you, the primary Super Admin — no one else can do this. User accounts are
            never affected.
          </div>
          <ResetSystemButton counts={resetCounts} />
        </div>
      )}
    </div>
  );
}
