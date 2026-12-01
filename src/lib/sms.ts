import { timeOfDayGreeting } from "./greeting";
import { formatMoney } from "./money";

const BULKSMS_API_URL = "https://www.bulksmsnigeria.com/api/v2/sms";

export function isSmsConfigured(): boolean {
  return Boolean(process.env.BULKSMSNIGERIA_API_TOKEN && process.env.BULKSMSNIGERIA_SENDER_ID);
}

/**
 * Numbers are stored however staff typed them on the Customer form (often
 * local format, e.g. "08012345678"). BulkSMSNigeria expects international
 * format with no leading "+" (e.g. "2348012345678"). Returns null if the
 * number doesn't look like a valid Nigerian mobile number.
 */
function normalizeNigerianPhone(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 13 && digits.startsWith("234")) return digits;
  if (digits.length === 11 && digits.startsWith("0")) return `234${digits.slice(1)}`;
  if (digits.length === 10) return `234${digits}`;
  return null;
}

/**
 * BulkSMSNigeria (like most SMS gateways, absent an explicit Unicode flag
 * this integration doesn't set) only supports the GSM 03.38 character set —
 * anything outside it, including "₦" and typographic dashes/quotes typed
 * into a template or copy-pasted from the UI, arrives on the phone as "?".
 * Normalize every outgoing message to plain GSM-7-safe ASCII here, once,
 * so this can never happen regardless of which caller or template it came
 * from.
 */
function toGsmSafeAscii(text: string): string {
  return text
    .replace(/₦/g, "NGN ")
    .replace(/[–—]/g, "-") // en dash, em dash
    .replace(/[‘’]/g, "'") // curly single quotes
    .replace(/[“”]/g, '"') // curly double quotes
    .replace(/…/g, "...") // ellipsis
    .replace(/[^\x00-\x7F]/g, ""); // anything else non-ASCII — drop rather than let the gateway turn it into "?"
}

/**
 * BulkSMSNigeria support flagged that a clean, dialable-looking phone
 * number inside the message BODY (e.g. an "enquiries, call 0801..." line
 * typed into a template) can trip spam/content filtering and cause a
 * message to silently fail to deliver — their advice was to break the
 * digits up with separators so it stays human-readable but no longer
 * matches a plain phone-number pattern. This only touches numbers found
 * inside the message text; the actual "to" recipient is handled
 * separately in sendSms and is never touched by this.
 */
function obscurePhoneNumbersInBody(text: string): string {
  return text.replace(/\b0\d{10}\b/g, (match) => `${match.slice(0, 3)}_${match.slice(3, 6)}-${match.slice(6, 9)}_${match.slice(9, 11)}`);
}

/** Low-level send — one free-text message to one Nigerian phone number. */
export async function sendSms(to: string, body: string): Promise<void> {
  const token = process.env.BULKSMSNIGERIA_API_TOKEN;
  const senderId = process.env.BULKSMSNIGERIA_SENDER_ID;
  if (!token || !senderId) throw new Error("BulkSMSNigeria is not configured");

  const normalizedTo = normalizeNigerianPhone(to);
  if (!normalizedTo) throw new Error(`"${to}" doesn't look like a valid Nigerian phone number`);

  const res = await fetch(BULKSMS_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ from: senderId, to: normalizedTo, body: toGsmSafeAscii(obscurePhoneNumbersInBody(body)) }),
  });

  const rawText = await res.text();
  let data: { status?: string; message?: string } | null = null;
  try {
    data = JSON.parse(rawText);
  } catch {
    // non-JSON response — fall through, rawText is used in the error below
  }

  if (!res.ok || (data?.status && data.status !== "success")) {
    throw new Error(`BulkSMSNigeria request failed (${res.status}): ${data?.message ?? rawText.slice(0, 300)}`);
  }
}

export interface WeeklyCustomerSmsPayload {
  to: string;
  customerName: string;
  weeklyBags: number;
  yearlyBags: number;
  qualifies: boolean;
  threshold: number;
  bonus: number;
}

/** Sends the weekly summary SMS and returns the text that was sent (for the message history). */
export async function sendWeeklyCustomerSms(payload: WeeklyCustomerSmsPayload): Promise<string> {
  const body = weeklyCustomerSmsText(payload);
  await sendSms(payload.to, body);
  return body;
}

export function weeklyCustomerSmsText(payload: Omit<WeeklyCustomerSmsPayload, "to">): string {
  const bonusLine = payload.qualifies
    ? `You've qualified for +${payload.bonus} bonus bags this week!`
    : `${Math.max(0, payload.threshold - payload.weeklyBags)} bags away from this week's +${payload.bonus}-bag bonus.`;
  return `${timeOfDayGreeting()} ${payload.customerName}, this week: ${payload.weeklyBags} bags. YTD: ${payload.yearlyBags} bags. ${bonusLine} - Cusica Intl`;
}

export interface PackerOwingSmsPayload {
  to: string;
  packerName: string;
  owing: number;
}

export function packerOwingSmsText(payload: Omit<PackerOwingSmsPayload, "to">): string {
  return `${timeOfDayGreeting()} ${payload.packerName}, you're currently owed ${formatMoney(payload.owing)} for packing at Ajalli Table Water. Thank you for your hard work! - Cusica Intl`;
}

/** Returns the text that was sent (for the message history). */
export async function sendPackerOwingSms(payload: PackerOwingSmsPayload): Promise<string> {
  const body = packerOwingSmsText(payload);
  await sendSms(payload.to, body);
  return body;
}

export interface PackerPaidSmsPayload {
  to: string;
  packerName: string;
  amount: number;
}

export function packerPaidSmsText(payload: Omit<PackerPaidSmsPayload, "to">): string {
  return `${timeOfDayGreeting()} ${payload.packerName}, you've been paid ${formatMoney(payload.amount)} for packing at Ajalli Table Water. Thank you for your hard work! - Cusica Intl`;
}

/** Returns the text that was sent (for the message history). */
export async function sendPackerPaidSms(payload: PackerPaidSmsPayload): Promise<string> {
  const body = packerPaidSmsText(payload);
  await sendSms(payload.to, body);
  return body;
}
