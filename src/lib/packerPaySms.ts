import { prisma } from "./prisma";
import { isSmsConfigured, sendPackerOwingSms, packerOwingSmsText } from "./sms";
import { recordMessage, errorText } from "./messageLog";
import { getPackerTotalsMap } from "./packerPay";

export interface WeeklyPackerPaySmsResult {
  sent: number;
  failed: number;
  skipped: number;
}

/**
 * Texts every packer with a phone on file and a positive outstanding
 * balance their current amount owing — run both by the Saturday-evening
 * Vercel Cron job and by the manual "Send now" button on the Packers page.
 */
export async function runWeeklyPackerPaySms(sentById?: string): Promise<WeeklyPackerPaySmsResult> {
  if (!isSmsConfigured()) return { sent: 0, failed: 0, skipped: 0 };

  const [packers, totalsMap] = await Promise.all([
    prisma.packer.findMany({ where: { phone: { not: null } } }),
    getPackerTotalsMap(),
  ]);

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const packer of packers) {
    const owing = totalsMap.get(packer.id)?.owing ?? 0;
    if (!packer.phone || owing <= 0) {
      skipped++;
      continue;
    }
    const logBase = {
      channel: "SMS" as const,
      kind: "WEEKLY" as const,
      packerId: packer.id,
      recipientName: packer.name,
      to: packer.phone,
      sentById: sentById ?? null,
    };
    try {
      const body = await sendPackerOwingSms({ to: packer.phone, packerName: packer.name, owing });
      await recordMessage({ ...logBase, body, error: null });
      sent++;
    } catch (err) {
      console.error(`Failed to send weekly pay SMS to packer ${packer.name}:`, err);
      await recordMessage({
        ...logBase,
        body: packerOwingSmsText({ packerName: packer.name, owing }),
        error: errorText(err, "Could not send SMS"),
      });
      failed++;
    }
  }
  return { sent, failed, skipped };
}
