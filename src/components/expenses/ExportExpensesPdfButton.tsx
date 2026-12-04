"use client";

import { useState } from "react";

export interface ExpenseExportRow {
  date: string;
  description: string;
  qty: string;
  amount: number;
  paid: number;
  remaining: number;
  status: string;
  paidBy: string;
}

function naira(n: number) {
  // jsPDF's built-in fonts have no ₦ glyph, so spell the currency out.
  return `NGN ${Math.round(n).toLocaleString("en-NG")}`;
}

/** Downloads exactly the rows shown on the Expenses page as a PDF. */
export default function ExportExpensesPdfButton({
  rows,
  rangeLabel,
  statusLabel,
  fileName,
}: {
  rows: ExpenseExportRow[];
  rangeLabel: string;
  statusLabel: string;
  fileName: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleExport() {
    setBusy(true);
    setError(null);
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
      const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
      const pageWidth = doc.internal.pageSize.getWidth();

      doc.setFont("helvetica", "bold");
      doc.setFontSize(16);
      doc.text("Ajalli Table Water - Expenses", 40, 44);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10.5);
      doc.text(`${rangeLabel}  |  ${statusLabel}  |  ${rows.length} item${rows.length === 1 ? "" : "s"}`, 40, 62);
      const generated = new Date().toLocaleString("en-NG", { timeZone: "Africa/Lagos" });
      doc.setTextColor(120);
      doc.text(`Generated ${generated}`, pageWidth - 40, 62, { align: "right" });
      doc.setTextColor(0);

      const totalAmount = rows.reduce((s, r) => s + r.amount, 0);
      const totalPaid = rows.reduce((s, r) => s + r.paid, 0);
      const totalRemaining = rows.reduce((s, r) => s + r.remaining, 0);

      autoTable(doc, {
        startY: 76,
        head: [["Date", "Description", "Qty", "Amount", "Paid", "Remaining", "Status", "Last paid by"]],
        body: rows.map((r) => [
          r.date,
          r.description.replace(/[—–]/g, "-"),
          r.qty,
          naira(r.amount),
          naira(r.paid),
          naira(r.remaining),
          r.status,
          r.paidBy,
        ]),
        foot: [["", "Total", "", naira(totalAmount), naira(totalPaid), naira(totalRemaining), "", ""]],
        styles: { fontSize: 9, cellPadding: 4 },
        headStyles: { fillColor: [60, 52, 120] },
        footStyles: { fillColor: [235, 233, 245], textColor: 20, fontStyle: "bold" },
        columnStyles: {
          3: { halign: "right" },
          4: { halign: "right" },
          5: { halign: "right" },
        },
        showFoot: "lastPage",
        didDrawPage: () => {
          const pageCount = doc.getNumberOfPages();
          doc.setFontSize(8.5);
          doc.setTextColor(140);
          doc.text(`Page ${pageCount}`, pageWidth - 40, doc.internal.pageSize.getHeight() - 20, { align: "right" });
          doc.setTextColor(0);
        },
      });

      doc.save(fileName);
    } catch (err) {
      console.error("PDF export failed", err);
      setError("Couldn't create the PDF — try again.");
    }
    setBusy(false);
  }

  return (
    <span className="no-print" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <button type="button" className="btn btn-ghost" onClick={handleExport} disabled={busy || rows.length === 0}>
        {busy ? "Creating PDF…" : "⬇ Export PDF"}
      </button>
      {error && <span className="field-error">{error}</span>}
    </span>
  );
}
