"use client";

import { useState } from "react";
import type { PeriodSummary } from "@/lib/periodSummary";

function naira(n: number) {
  // jsPDF's built-in fonts have no ₦ glyph, so spell the currency out.
  return `NGN ${Math.round(n).toLocaleString("en-NG")}`;
}
function num(n: number, digits = 0) {
  return n.toLocaleString("en-NG", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

/** Downloads the period summary (production, sales, income, expenses, materials, day by day) as a PDF. */
export default function SummaryPdfButton({
  summary,
  periodLabel,
  fileName,
  showNet,
}: {
  summary: PeriodSummary;
  periodLabel: string;
  fileName: string;
  /** Net revenue is Admin/Super Admin only, same as on the page. */
  showNet: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleExport() {
    setBusy(true);
    setError(null);
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
      const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
      const pageWidth = doc.internal.pageSize.getWidth();
      const s = summary;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(16);
      doc.text("Ajalli Table Water - Summary", 40, 44);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10.5);
      doc.text(`${periodLabel}  |  ${s.days} day${s.days === 1 ? "" : "s"} recorded`, 40, 62);
      doc.setTextColor(120);
      doc.text(`Generated ${new Date().toLocaleString("en-NG", { timeZone: "Africa/Lagos" })}`, pageWidth - 40, 62, {
        align: "right",
      });
      doc.setTextColor(0);

      const sections: { title: string; rows: [string, string][] }[] = [
        {
          title: "Production & stock",
          rows: [
            ["Bags produced", num(s.produced)],
            ["Opening stock (first day)", s.openingStock == null ? "-" : num(s.openingStock)],
            ["Closing stock (last day)", s.closingStock == null ? "-" : num(s.closingStock)],
            ["New leakages", num(s.leakagesNew)],
            ["Leakage wasted", num(s.leakageWaste)],
            ["Bonus bags given", num(s.bonusBags)],
          ],
        },
        {
          title: "Sales",
          rows: [
            ["Factory sales", `${num(s.factoryBags)} bags  |  ${naira(s.factoryIncome)}`],
            ["Driver sales", `${num(s.driverBags)} bags  |  ${naira(s.driverIncome)}`],
            ["Truck deliveries", `${num(s.truckBags)} bags  |  ${naira(s.truckIncome)}`],
            ["Pump water", naira(s.pumpWater)],
            ["Total bags sold", num(s.bagsSold)],
            ["Total income", naira(s.totalIncome)],
          ],
        },
        {
          title: "Materials bought",
          rows: [
            ["Packing bags", `${num(s.packingBagsBundles, 1)} bundles  |  ${naira(s.packingBagsCost)}`],
            ["Rolls", `${num(s.rollsKg, 1)} kg  |  ${naira(s.rollsCost)}`],
          ],
        },
        {
          title: "Expenses",
          rows: [
            ["Daily record expenses", naira(s.recordExpenses)],
            ["Packer pay", naira(s.packerPay)],
            ["Manual expenses", naira(s.manualExpenses)],
            ["Total expenses", naira(s.totalExpenses)],
            ...(showNet ? ([["Net (income - expenses)", naira(s.net)]] as [string, string][]) : []),
          ],
        },
      ];

      let y = 80;
      for (const section of sections) {
        autoTable(doc, {
          startY: y,
          head: [[section.title, ""]],
          body: section.rows,
          theme: "grid",
          styles: { fontSize: 10, cellPadding: 5 },
          headStyles: { fillColor: [60, 52, 120] },
          columnStyles: { 0: { cellWidth: 220, fontStyle: "bold" }, 1: { halign: "right" } },
        });
        y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
      }

      if (s.dayRows.length > 0) {
        autoTable(doc, {
          startY: y,
          head: [["Date", "Produced", "Sold", "Income", "Expenses", "Closing stock"]],
          body: s.dayRows.map((d) => [d.date, num(d.produced), num(d.sold), naira(d.income), naira(d.expenses), num(d.closingStock)]),
          foot: [["Total", num(s.produced), num(s.bagsSold), naira(s.totalIncome), naira(s.recordExpenses + s.packerPay), ""]],
          styles: { fontSize: 9, cellPadding: 4 },
          headStyles: { fillColor: [60, 52, 120] },
          footStyles: { fillColor: [235, 233, 245], textColor: 20, fontStyle: "bold" },
          columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" } },
          showFoot: "lastPage",
        });
      }

      const pages = doc.getNumberOfPages();
      for (let i = 1; i <= pages; i++) {
        doc.setPage(i);
        doc.setFontSize(8.5);
        doc.setTextColor(140);
        doc.text(`Page ${i} of ${pages}`, pageWidth - 40, doc.internal.pageSize.getHeight() - 20, { align: "right" });
      }
      doc.save(fileName);
    } catch (err) {
      console.error("Summary PDF failed", err);
      setError("Couldn't create the PDF — try again.");
    }
    setBusy(false);
  }

  return (
    <span className="no-print" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <button type="button" className="btn btn-primary" onClick={handleExport} disabled={busy}>
        {busy ? "Creating PDF…" : "⬇ Export summary PDF"}
      </button>
      {error && <span className="field-error">{error}</span>}
    </span>
  );
}
