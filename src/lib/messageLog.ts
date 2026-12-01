import { prisma } from "./prisma";

export type MessageChannel = "SMS" | "EMAIL";
export type MessageKind = "DIRECT" | "ANNOUNCEMENT" | "WEEKLY" | "PAYMENT";
export type RecipientFilter = "customers" | "drivers" | "packers" | "staff";

export interface MessageLogEntry {
  channel: MessageChannel;
  kind: MessageKind;
  customerId?: string | null;
  driverId?: string | null;
  packerId?: string | null;
  /** A staff member (User) the message went to. */
  staffId?: string | null;
  /** Normally worked out from the id above; a retry passes the original (the person may have been deleted since). */
  recipientType?: string;
  recipientName: string;
  to: string;
  subject?: string | null;
  body: string;
  /** null = sent; otherwise why it failed. */
  error: string | null;
  sentById?: string | null;
}

/**
 * Saves one message to the customer/driver message history. Never throws —
 * a logging hiccup must not turn a message that was actually sent into an error.
 */
export async function recordMessage(entry: MessageLogEntry): Promise<void> {
  try {
    await prisma.messageLog.create({
      data: {
        channel: entry.channel,
        kind: entry.kind,
        recipientType: entry.recipientType ?? (entry.driverId ? "DRIVER" : entry.packerId ? "PACKER" : entry.staffId ? "STAFF" : "CUSTOMER"),
        customerId: entry.customerId ?? null,
        driverId: entry.driverId ?? null,
        packerId: entry.packerId ?? null,
        staffId: entry.staffId ?? null,
        recipientName: entry.recipientName,
        to: entry.to,
        subject: entry.subject ?? null,
        body: entry.body,
        status: entry.error ? "FAILED" : "SENT",
        error: entry.error ? entry.error.slice(0, 500) : null,
        sentById: entry.sentById ?? null,
      },
    });
  } catch (err) {
    console.error("recordMessage failed", err);
  }
}

export function errorText(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

/** Roles that send messages — and so can see the history and retry. */
export const MESSAGE_VIEW_ROLES = ["ADMIN_STAFF", "ADMIN", "SUPER_ADMIN"] as const;

export interface MessageRow {
  id: string;
  channel: string;
  kind: string;
  recipientType: string;
  /** False once the customer/driver/packer/staff member has been deleted. */
  recipientExists: boolean;
  recipientName: string;
  to: string;
  subject: string | null;
  body: string;
  status: string;
  error: string | null;
  retriedAt: string | null;
  sentByName: string | null;
  createdAt: string;
}

const RECIPIENT_TYPE: Record<RecipientFilter, string> = {
  customers: "CUSTOMER",
  drivers: "DRIVER",
  packers: "PACKER",
  staff: "STAFF",
};

/** Server-only: callers check the role first. */
export async function loadMessages(
  filter: {
    customerId?: string;
    driverId?: string;
    packerId?: string;
    staffId?: string;
    recipients?: RecipientFilter;
    failedOnly?: boolean;
  },
  take = 100
): Promise<MessageRow[]> {
  const rows = await prisma.messageLog.findMany({
    where: {
      ...(filter.customerId ? { customerId: filter.customerId } : {}),
      ...(filter.driverId ? { driverId: filter.driverId } : {}),
      ...(filter.packerId ? { packerId: filter.packerId } : {}),
      ...(filter.staffId ? { staffId: filter.staffId } : {}),
      ...(filter.recipients ? { recipientType: RECIPIENT_TYPE[filter.recipients] } : {}),
      ...(filter.failedOnly ? { status: "FAILED", retriedAt: null } : {}),
    },
    orderBy: { createdAt: "desc" },
    take,
    include: { sentBy: { select: { name: true } } },
  });
  return rows.map((m) => ({
    id: m.id,
    channel: m.channel,
    kind: m.kind,
    recipientType: m.recipientType,
    recipientExists: !!(m.customerId || m.driverId || m.packerId || m.staffId),
    recipientName: m.recipientName,
    to: m.to,
    subject: m.subject,
    body: m.body,
    status: m.status,
    error: m.error,
    retriedAt: m.retriedAt?.toISOString() ?? null,
    sentByName: m.sentBy?.name ?? null,
    createdAt: m.createdAt.toISOString(),
  }));
}
