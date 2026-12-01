import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { loadMessages, MESSAGE_VIEW_ROLES } from "@/lib/messageLog";
import RangeTabs from "@/components/ui/RangeTabs";
import MessageList from "@/components/messages/MessageList";

const VIEWS = ["all", "customers", "drivers", "packers", "staff", "failed"] as const;
type View = (typeof VIEWS)[number];

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const user = await getCurrentUser();
  if (!user || !(MESSAGE_VIEW_ROLES as readonly string[]).includes(user.role)) redirect("/dashboard");

  const sp = await searchParams;
  const view: View = (VIEWS as readonly string[]).includes(sp.view ?? "") ? (sp.view as View) : "all";

  const [messages, failedCount] = await Promise.all([
    loadMessages(
      view === "failed" ? { failedOnly: true } : view === "all" ? {} : { recipients: view },
      300
    ),
    prisma.messageLog.count({ where: { status: "FAILED", retriedAt: null } }),
  ]);

  return (
    <div>
      <div className="topbar">
        <div>
          <h1>Messages</h1>
          <div className="sub">
            Every SMS and email sent to customers, drivers, packers and staff, newest first.
            {failedCount > 0 ? ` ${failedCount} failed and not yet retried.` : ""}
          </div>
        </div>
      </div>
      <div className="card">
        <RangeTabs
          basePath="/messages"
          paramName="view"
          current={view}
          options={[
            { value: "all", label: "All" },
            { value: "customers", label: "Customers" },
            { value: "drivers", label: "Drivers" },
            { value: "packers", label: "Packers" },
            { value: "staff", label: "Staff" },
            { value: "failed", label: `Failed${failedCount ? ` (${failedCount})` : ""}` },
          ]}
        />
        <div className="hint" style={{ margin: "10px 0" }}>
          &quot;Sent&quot; means the SMS/email provider accepted the message. Failed messages show the reason and can be
          retried — the retry is added to the history as a new entry. Showing the latest 300.
        </div>
        <MessageList messages={messages} showRecipient />
      </div>
    </div>
  );
}
