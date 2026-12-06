"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Download,
  FileUp,
  IndianRupee,
  Receipt,
  Search,
  Send,
  Sparkles,
  Trash2,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import {
  analyzePurchaseBill,
  CatalogItem,
  confirmPurchaseBill,
  CustomerLedger,
  deleteDraftPurchaseBill,
  DemandStockAlert,
  fetchCatalog,
  fetchCustomers,
  fetchHealth,
  fetchInventoryAlerts,
  fetchPurchaseBills,
  getPurchaseBillsCsvUrl,
  HealthStatus,
  PurchaseBill,
  PurchaseBillItem,
  recordCustomerPayment,
  sendInventoryAlertsWhatsApp,
} from "@/lib/api";

const SAMPLE_BILL_TEXT = `Supplier: Metro Wholesale Distributors
Bill No: INV-2026-4412
10 boxes Maggi 12 wala box @ 140
10 boxes Britannia Good Day @ 385
25 bags Daawat Basmati 5kg`;

export default function LedgerPage() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [customers, setCustomers] = useState<CustomerLedger[]>([]);
  const [alerts, setAlerts] = useState<DemandStockAlert[]>([]);
  const [bills, setBills] = useState<PurchaseBill[]>([]);
  const [query, setQuery] = useState("");

  // Purchase Bill Upload & Cost Estimator state
  const [supplierName, setSupplierName] = useState("");
  const [billText, setBillText] = useState("");
  const [billFormat, setBillFormat] = useState<"text" | "pdf" | "image">("text");
  const [billFile, setBillFile] = useState<File | null>(null);
  const [draftBill, setDraftBill] = useState<PurchaseBill | null>(null);
  const [busyBill, setBusyBill] = useState(false);
  const [billBanner, setBillBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Payment settlement state
  const [payingCustomerId, setPayingCustomerId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("upi");
  const [payRef, setPayRef] = useState("");
  const [busyPay, setBusyPay] = useState(false);
  const [ledgerBanner, setLedgerBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [sendingWaAlerts, setSendingWaAlerts] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [h, cat, cust, invAlerts, billList] = await Promise.all([
        fetchHealth(),
        fetchCatalog(),
        fetchCustomers(),
        fetchInventoryAlerts(7).catch(() => ({ alerts: [] as DemandStockAlert[] })),
        fetchPurchaseBills().catch(() => [] as PurchaseBill[]),
      ]);
      setHealth(h);
      setCatalog(cat);
      setCustomers(cust);
      setAlerts(invAlerts.alerts || []);
      setBills(billList);
    } catch {
      // ignore if backend offline
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAnalyzeBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!billText.trim() && !billFile) return;
    setBusyBill(true);
    setBillBanner(null);
    try {
      const fd = new FormData();
      fd.append("input_format", billFile ? (billFile.name.toLowerCase().endsWith(".pdf") ? "pdf" : "image") : billFormat);
      fd.append("text", billText);
      fd.append("supplier_name", supplierName);
      if (billFile) fd.append("file", billFile);
      const analyzed = await analyzePurchaseBill(fd);
      setDraftBill(analyzed);
      setBillBanner({
        type: "ok",
        text: `Analyzed ${analyzed.items.length} line item(s) · Estimated Bill Cost ₹${analyzed.estimated_cost.toLocaleString("en-IN")} · Projected Margin ₹${analyzed.estimated_margin.toLocaleString("en-IN")} (${analyzed.margin_pct}%). Review and confirm to restock.`,
      });
    } catch (err: unknown) {
      setBillBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to analyze bill",
      });
    } finally {
      setBusyBill(false);
    }
  };

  const handleConfirmBill = async () => {
    if (!draftBill) return;
    setBusyBill(true);
    setBillBanner(null);
    try {
      const committed = await confirmPurchaseBill(draftBill.id, draftBill.items);
      setDraftBill(committed);
      setBillText("");
      setSupplierName("");
      setBillFile(null);
      if (fileRef.current) fileRef.current.value = "";
      await loadData();
      setBillBanner({
        type: "ok",
        text: `Restocked inventory from ${committed.bill_number} (+${committed.items.reduce((acc, it) => acc + it.qty, 0)} units added).`,
      });
    } catch (err: unknown) {
      setBillBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to commit bill restock",
      });
    } finally {
      setBusyBill(false);
    }
  };

  const updateDraftItem = (idx: number, patch: Partial<PurchaseBillItem>) => {
    setDraftBill((prev) => {
      if (!prev || prev.status === "committed") return prev;
      const items = prev.items.map((it, i) => {
        if (i !== idx) return it;
        const merged = { ...it, ...patch };
        if (patch.sku_code) {
          const sku = catalog.find((c) => c.sku_code === patch.sku_code);
          if (sku) {
            merged.name = sku.name;
            merged.unit = sku.unit;
            merged.current_stock = sku.stock_qty;
            merged.sell_price = sku.unit_price;
            if (patch.unit_cost === undefined) {
              merged.unit_cost = sku.cost_price ?? Math.round(sku.unit_price * 0.84 * 100) / 100;
            }
          }
        }
        const qty = Math.max(0, Number(merged.qty) || 0);
        const unitCost = Math.max(0, Number(merged.unit_cost) || 0);
        const sellPrice = Math.max(0, Number(merged.sell_price) || 0);
        merged.qty = qty;
        merged.unit_cost = unitCost;
        merged.projected_stock = (merged.current_stock || 0) + qty;
        merged.line_cost = Math.round(qty * unitCost * 100) / 100;
        merged.line_retail_value = Math.round(qty * sellPrice * 100) / 100;
        merged.line_margin = Math.round((merged.line_retail_value - merged.line_cost) * 100) / 100;
        return merged;
      });
      const estCost = Math.round(items.reduce((s, x) => s + x.line_cost, 0) * 100) / 100;
      const estRetail = Math.round(items.reduce((s, x) => s + x.line_retail_value, 0) * 100) / 100;
      const estMargin = Math.round((estRetail - estCost) * 100) / 100;
      return {
        ...prev,
        items,
        estimated_cost: estCost,
        estimated_retail_value: estRetail,
        estimated_margin: estMargin,
        margin_pct: estRetail > 0 ? Math.round((estMargin / estRetail) * 1000) / 10 : 0,
      };
    });
  };

  const handleDiscardDraft = async () => {
    if (!draftBill || draftBill.status === "committed") return;
    setBusyBill(true);
    try {
      await deleteDraftPurchaseBill(draftBill.id);
      setDraftBill(null);
      await loadData();
      setBillBanner({ type: "ok", text: "Discarded draft purchase bill." });
    } catch (err: unknown) {
      setBillBanner({ type: "err", text: err instanceof Error ? err.message : "Failed to discard" });
    } finally {
      setBusyBill(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent, customerId: string) => {
    e.preventDefault();
    const amt = Number(payAmount);
    if (!amt || amt <= 0) return;
    setBusyPay(true);
    setLedgerBanner(null);
    try {
      const res = await recordCustomerPayment(customerId, {
        amount: amt,
        method: payMethod,
        reference: payRef,
      });
      setPayingCustomerId(null);
      setPayAmount("");
      setPayRef("");
      await loadData();
      const releasedCount = res.released_orders?.length || 0;
      setLedgerBanner({
        type: "ok",
        text: `Recorded ₹${amt.toLocaleString("en-IN")} payment from ${res.business_name}. Available credit is now ₹${res.available_credit.toLocaleString("en-IN")}${
          releasedCount > 0 ? ` — ${releasedCount} held order(s) unlocked for approval in Order Desk!` : "."
        }`,
      });
    } catch (err: unknown) {
      setLedgerBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to record payment",
      });
    } finally {
      setBusyPay(false);
    }
  };

  const handleSendAlertsWhatsApp = async () => {
    setSendingWaAlerts(true);
    setLedgerBanner(null);
    try {
      const res = await sendInventoryAlertsWhatsApp(7);
      setLedgerBanner({
        type: res.whatsapp_delivery?.sent ? "ok" : "err",
        text: res.whatsapp_delivery?.sent
          ? `Sent ${res.alert_count} owner stock alert(s) to ${res.owner_whatsapp_jid}.`
          : `Alert generated (${res.whatsapp_delivery?.reason || "WhatsApp offline"}).`,
      });
    } catch (err: unknown) {
      setLedgerBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to send owner alerts",
      });
    } finally {
      setSendingWaAlerts(false);
    }
  };

  const filteredCatalog = useMemo(() => {
    if (!query.trim()) return catalog;
    const q = query.toLowerCase();
    return catalog.filter(
      (s) =>
        s.sku_code.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.aliases.some((a) => a.toLowerCase().includes(q))
    );
  }, [catalog, query]);

  return (
    <div className="min-h-dvh bg-[#f6f6f4] pb-24 text-zinc-900 md:pb-8">
      <AppHeader health={health} onRefresh={loadData} />

      <div className="mx-auto w-full max-w-[1680px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <section className="space-y-3 text-left">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-zinc-800">
              <Users className="h-4 w-4 text-zinc-700" /> Buyer Credit Ledger ({customers.length})
            </h1>
            <span className="text-xs text-zinc-500">
              Record buyer payments to unlock credit-held orders live
            </span>
          </div>

          {ledgerBanner && (
            <div
              className={`rounded-md border px-3.5 py-2.5 text-xs font-medium ${
                ledgerBanner.type === "ok"
                  ? "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]"
                  : "border-red-300 bg-[#fef2f2] text-[#991b1b]"
              }`}
            >
              {ledgerBanner.text}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {customers.map((c) => {
              const usedPct = Math.min(
                100,
                Math.round((c.outstanding_balance / (c.credit_limit || 1)) * 100)
              );
              const lowCredit = c.available_credit < 30000;
              return (
                <div
                  key={c.id}
                  className="rounded-lg border border-zinc-200 bg-white p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-zinc-900">{c.business_name}</div>
                      <div className="text-xs text-zinc-500">
                        {c.name} · {c.city}
                      </div>
                    </div>
                    <span className="rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-zinc-700">
                      {c.preferred_language}
                    </span>
                  </div>

                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between text-zinc-600">
                      <span>Available Credit</span>
                      <span
                        className={`font-bold ${
                          lowCredit ? "text-[#991b1b]" : "text-[#1f6f4a]"
                        }`}
                      >
                        ₹{c.available_credit.toLocaleString("en-IN")}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200">
                      <div
                        className={`h-full ${lowCredit ? "bg-[#991b1b]" : "bg-zinc-800"}`}
                        style={{ width: `${usedPct}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-zinc-500">
                      <span>Used: ₹{c.outstanding_balance.toLocaleString("en-IN")}</span>
                      <span>Limit: ₹{c.credit_limit.toLocaleString("en-IN")}</span>
                    </div>
                  </div>

                  {payingCustomerId === c.id ? (
                    <form onSubmit={(e) => handleRecordPayment(e, c.id)} className="space-y-2 border-t border-zinc-200 pt-2.5 text-xs">
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="number"
                          min="1"
                          step="1"
                          required
                          value={payAmount}
                          onChange={(e) => setPayAmount(e.target.value)}
                          placeholder="Amount ₹"
                          className="rounded border border-zinc-300 px-2 py-1 text-xs"
                        />
                        <select
                          value={payMethod}
                          onChange={(e) => setPayMethod(e.target.value)}
                          className="rounded border border-zinc-300 bg-white px-2 py-1 text-xs"
                        >
                          <option value="upi">UPI</option>
                          <option value="neft">NEFT/RTGS</option>
                          <option value="cash">Cash</option>
                          <option value="cheque">Cheque</option>
                        </select>
                      </div>
                      <input
                        type="text"
                        value={payRef}
                        onChange={(e) => setPayRef(e.target.value)}
                        placeholder="UTR / Ref (optional)"
                        className="w-full rounded border border-zinc-300 px-2 py-1 text-xs"
                      />
                      <div className="flex gap-1.5">
                        <button
                          type="submit"
                          disabled={busyPay}
                          className="flex-1 rounded bg-[#1f6f4a] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#195a3c] disabled:opacity-40"
                        >
                          {busyPay ? "Saving..." : "Save Payment"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPayingCustomerId(null)}
                          className="rounded border border-zinc-300 px-2.5 py-1.5 text-[11px] text-zinc-700"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setPayingCustomerId(c.id);
                        setPayAmount(c.outstanding_balance > 0 ? String(Math.min(c.outstanding_balance, 30000)) : "5000");
                      }}
                      className="touch-target inline-flex w-full items-center justify-center gap-1.5 rounded border border-zinc-300 bg-zinc-50 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-800 hover:bg-zinc-100"
                    >
                      <Wallet className="h-3.5 w-3.5" /> Record Payment
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Owner Demand & Low-Stock Alerts (never shown to buyers) */}
        {alerts.length > 0 && (
          <section className="rounded-lg border border-amber-300 bg-[#fef9ee] p-4 space-y-3 text-left">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#92400e]">
                <AlertTriangle className="h-4 w-4" /> Owner Stock & Demand Alerts (Internal Only — Hidden From Buyers)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold text-[#92400e]">
                  Est. Total Reorder Budget: ₹
                  {alerts
                    .reduce((sum, a) => sum + a.estimated_reorder_cost, 0)
                    .toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                </span>
                <button
                  type="button"
                  disabled={sendingWaAlerts}
                  onClick={handleSendAlertsWhatsApp}
                  className="inline-flex items-center gap-1 rounded border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#92400e] hover:bg-amber-50 disabled:opacity-40"
                >
                  <Send className="h-3 w-3" />
                  {sendingWaAlerts ? "Sending..." : "WhatsApp Owner"}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
              {alerts.slice(0, 6).map((al) => (
                <div
                  key={al.sku_code}
                  className="rounded border border-amber-200 bg-white p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-zinc-900">{al.sku_code}</span>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        al.severity === "critical"
                          ? "border-red-300 bg-[#fef2f2] text-[#991b1b]"
                          : "border-amber-300 bg-[#fef9ee] text-[#92400e]"
                      }`}
                    >
                      {al.stock_qty} {al.unit} left
                    </span>
                  </div>
                  <div className="text-zinc-700">{al.name}</div>
                  <div className="text-[11px] font-medium text-zinc-600">
                    {al.recent_buyers_count > 0
                      ? `${al.recent_buyers_count} buyer(s) requested ${al.recent_units_requested} ${al.unit} in last ${al.lookback_days}d`
                      : "Below safety threshold (15 units)"}
                  </div>
                  <div className="flex items-center justify-between pt-1 text-[11px] font-semibold text-[#1f6f4a]">
                    <span>Suggest +{al.suggested_reorder_qty} {al.unit}</span>
                    <span>Est. Cost ₹{al.estimated_reorder_cost.toLocaleString("en-IN")}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Purchase Bill Upload & Cost Estimator */}
        <section className="rounded-lg border border-zinc-200 bg-white p-5 space-y-4 text-left">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3">
            <div>
              <h2 className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-zinc-900">
                <Receipt className="h-4 w-4 text-[#1f6f4a]" /> Upload Purchase Bill & Estimate Cost
              </h2>
              <p className="mt-0.5 text-xs text-zinc-600">
                Upload a supplier invoice (PDF, chit/bill photo, or paste items) to auto-match SKUs,
                estimate procurement cost & profit margin, and restock inventory in one click.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={getPurchaseBillsCsvUrl()}
                download
                className="tap-target inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-100"
              >
                <Download className="h-3.5 w-3.5" /> Export Bills CSV
              </a>
              <button
                type="button"
                onClick={() => {
                  setSupplierName("Metro Wholesale Distributors");
                  setBillText(SAMPLE_BILL_TEXT);
                  setBillFormat("text");
                }}
                className="tap-target inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-zinc-50 px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-100"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#1f6f4a]" /> Load Sample Bill
              </button>
            </div>
          </div>

          {billBanner && (
            <div
              className={`rounded-md border px-3.5 py-2.5 text-xs font-medium ${
                billBanner.type === "ok"
                  ? "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]"
                  : "border-red-300 bg-[#fef2f2] text-[#991b1b]"
              }`}
            >
              {billBanner.text}
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <form onSubmit={handleAnalyzeBill} className="space-y-3 lg:col-span-5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="Supplier name (optional)"
                  className="touch-target rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder-zinc-400 focus:border-zinc-600 focus:outline-none"
                />
                <div className="flex items-center gap-2">
                  <label className="touch-target flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-zinc-300 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100">
                    <FileUp className="h-3.5 w-3.5" />
                    <span className="truncate">
                      {billFile ? billFile.name : "Upload Bill PDF/Photo"}
                    </span>
                    <input
                      ref={fileRef}
                      type="file"
                      accept=".pdf,image/*"
                      className="hidden"
                      onChange={(e) => setBillFile(e.target.files?.[0] || null)}
                    />
                  </label>
                  {billFile && (
                    <button
                      type="button"
                      onClick={() => {
                        setBillFile(null);
                        if (fileRef.current) fileRef.current.value = "";
                      }}
                      className="touch-target rounded-md border border-zinc-300 bg-white p-2 text-zinc-600 hover:bg-zinc-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <textarea
                rows={4}
                value={billText}
                onChange={(e) => setBillText(e.target.value)}
                placeholder="Or paste purchased items, e.g.:&#10;10 packets Maggi 12 wala box&#10;10 packets Britannia Good Day @ 385"
                className="w-full rounded-md border border-zinc-300 bg-zinc-50 p-3 font-mono text-xs text-zinc-900 placeholder-zinc-400 focus:border-zinc-600 focus:outline-none"
              />

              <button
                type="submit"
                disabled={busyBill || (!billText.trim() && !billFile)}
                className="touch-target inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-40"
              >
                <Receipt className="h-3.5 w-3.5" />
                {busyBill ? "Analyzing Bill..." : "Analyze Bill & Estimate Cost"}
              </button>
            </form>

            {/* Draft Analysis & Cost Preview */}
            <div className="space-y-3 lg:col-span-7">
              {draftBill ? (
                <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-zinc-900">
                        {draftBill.supplier_name} · {draftBill.bill_number}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        Parser: {draftBill.provider} · Status: {draftBill.status.toUpperCase()}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      <span>
                        Est. Cost:{" "}
                        <strong className="text-zinc-900">
                          ₹{draftBill.estimated_cost.toLocaleString("en-IN")}
                        </strong>
                      </span>
                      <span className="text-[#1f6f4a]">
                        Margin:{" "}
                        <strong>
                          ₹{draftBill.estimated_margin.toLocaleString("en-IN")} ({draftBill.margin_pct}%)
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded border border-zinc-200 bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-200 bg-zinc-50 text-[10px] uppercase text-zinc-500">
                        <tr>
                          <th className="px-3 py-2">SKU Matched</th>
                          <th className="px-3 py-2 text-right">Qty</th>
                          <th className="px-3 py-2 text-right">Stock After</th>
                          <th className="px-3 py-2 text-right">Unit Cost</th>
                          <th className="px-3 py-2 text-right">Line Cost</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200">
                        {draftBill.items.map((it, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-2">
                              {draftBill.status === "committed" ? (
                                <>
                                  <div className="font-mono font-bold text-zinc-900">
                                    {it.sku_code || "UNMATCHED"}
                                  </div>
                                  <div className="text-[11px] text-zinc-500">{it.name}</div>
                                </>
                              ) : (
                                <select
                                  value={it.sku_code || ""}
                                  onChange={(e) => updateDraftItem(idx, { sku_code: e.target.value })}
                                  className="w-full max-w-[230px] rounded border border-zinc-300 bg-white px-2 py-1 text-[11px] font-semibold text-zinc-900"
                                >
                                  <option value="">-- Unmatched ({it.raw_name}) --</option>
                                  {catalog.map((c) => (
                                    <option key={c.sku_code} value={c.sku_code}>
                                      {c.sku_code} · {c.name}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold">
                              {draftBill.status === "committed" ? (
                                `+${it.qty} ${it.unit}`
                              ) : (
                                <input
                                  type="number"
                                  min="0"
                                  value={it.qty}
                                  onChange={(e) => updateDraftItem(idx, { qty: Number(e.target.value) })}
                                  className="w-16 rounded border border-zinc-300 px-1.5 py-1 text-right text-xs"
                                />
                              )}
                            </td>
                            <td className="px-3 py-2 text-right text-zinc-600">
                              {it.current_stock} → <strong className="text-[#1f6f4a]">{it.projected_stock}</strong>
                            </td>
                            <td className="px-3 py-2 text-right">
                              {draftBill.status === "committed" ? (
                                `₹${it.unit_cost.toLocaleString("en-IN")}`
                              ) : (
                                <input
                                  type="number"
                                  min="0"
                                  step="0.5"
                                  value={it.unit_cost}
                                  onChange={(e) => updateDraftItem(idx, { unit_cost: Number(e.target.value) })}
                                  className="w-20 rounded border border-zinc-300 px-1.5 py-1 text-right text-xs"
                                />
                              )}
                            </td>
                            <td className="px-3 py-2 text-right font-bold text-zinc-900">
                              ₹{it.line_cost.toLocaleString("en-IN")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-wrap justify-between gap-2">
                    {draftBill.status !== "committed" ? (
                      <button
                        type="button"
                        disabled={busyBill}
                        onClick={handleDiscardDraft}
                        className="touch-target inline-flex items-center gap-1 rounded-md border border-red-300 bg-[#fef2f2] px-3 py-2 text-xs font-semibold text-[#991b1b] hover:bg-red-100 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Discard Draft
                      </button>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      disabled={busyBill || draftBill.status === "committed" || draftBill.items.length === 0}
                      onClick={handleConfirmBill}
                      className="touch-target inline-flex items-center gap-1.5 rounded-md bg-[#1f6f4a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#195a3c] disabled:opacity-40"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {draftBill.status === "committed"
                        ? "Stock Committed to Catalog"
                        : "Confirm & Add to Stock"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-4 space-y-2">
                  <div className="text-xs font-semibold text-zinc-700">
                    Recent Purchase Bills ({bills.length})
                  </div>
                  {bills.length === 0 ? (
                    <p className="text-xs text-zinc-500">
                      Analyze a bill on the left (or click &ldquo;Load Sample Bill&rdquo;) to preview
                      matched SKUs, estimated cost, and profit margin before committing stock.
                    </p>
                  ) : (
                    <div className="space-y-1.5 text-xs">
                      {bills.slice(0, 4).map((b) => (
                        <div
                          key={b.id}
                          className="flex items-center justify-between rounded border border-zinc-200 bg-white px-3 py-2"
                        >
                          <div>
                            <span className="font-semibold text-zinc-900">{b.supplier_name}</span>{" "}
                            <span className="font-mono text-[11px] text-zinc-500">({b.bill_number})</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-zinc-900">
                              ₹{b.estimated_cost.toLocaleString("en-IN")}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                b.status === "committed"
                                  ? "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]"
                                  : "border-amber-300 bg-[#fef9ee] text-[#92400e]"
                              }`}
                            >
                              {b.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-zinc-200 bg-white overflow-hidden text-left">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-4 py-4 sm:px-5">
            <div className="flex items-center gap-2">
              <Boxes className="h-4 w-4 text-zinc-700" />
              <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-900">
                SKU Catalog & Hinglish/Marathi Aliases ({filteredCatalog.length})
              </h2>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search SKU code, product, or alias..."
                className="touch-target w-full rounded-md border border-zinc-300 bg-zinc-50 py-2 pl-8 pr-3 text-xs text-zinc-900 placeholder-zinc-400 focus:border-zinc-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Mobile Card List (< sm) */}
          <div className="divide-y divide-zinc-200 sm:hidden">
            {filteredCatalog.map((sku) => {
              const lowStock = sku.stock_qty <= 10;
              return (
                <div key={sku.sku_code} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono font-bold text-zinc-900">{sku.sku_code}</div>
                      <div className="font-semibold text-zinc-900">{sku.name}</div>
                      <div className="text-[11px] text-zinc-500">
                        {sku.category} · {sku.pack_size}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded border px-2 py-0.5 text-[11px] font-semibold ${
                        lowStock
                          ? "border-amber-300 bg-[#fef9ee] text-[#92400e]"
                          : "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]"
                      }`}
                    >
                      {sku.stock_qty} {sku.unit}s
                    </span>
                  </div>
                  <div className="font-semibold text-zinc-900">
                    ₹{sku.unit_price.toLocaleString("en-IN")} / {sku.unit}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {sku.aliases.map((a) => (
                      <span
                        key={a}
                        className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] text-zinc-700"
                      >
                        {a}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Tablet/Desktop Table (>= sm) */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-3">SKU Code</th>
                  <th className="px-4 py-3">Product & Pack</th>
                  <th className="px-4 py-3">Messy Aliases Indexed by SIE</th>
                  <th className="px-4 py-3">Sell / Cost Price</th>
                  <th className="px-4 py-3">Live Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {filteredCatalog.map((sku) => {
                  const lowStock = sku.stock_qty <= 10;
                  return (
                    <tr key={sku.sku_code} className="hover-surface">
                      <td className="px-4 py-3 font-mono font-semibold text-zinc-900">
                        {sku.sku_code}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-zinc-900">{sku.name}</div>
                        <div className="text-[11px] text-zinc-500">
                          {sku.category} · {sku.pack_size}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {sku.aliases.map((a) => (
                            <span
                              key={a}
                              className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] text-zinc-700"
                            >
                              {a}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-semibold text-zinc-900">
                        <div>
                          <span className="inline-flex items-center">
                            <IndianRupee className="h-3 w-3 text-zinc-500" />
                            {sku.unit_price.toLocaleString("en-IN")}
                          </span>{" "}
                          <span className="text-[11px] font-normal text-zinc-500">/ {sku.unit}</span>
                        </div>
                        {sku.cost_price !== undefined && (
                          <div className="text-[11px] font-normal text-zinc-500">
                            Est. Cost ₹{sku.cost_price.toLocaleString("en-IN")} · {sku.margin_pct ?? 16}% margin
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded border px-2.5 py-0.5 text-[11px] font-semibold ${
                            lowStock
                              ? "border-amber-300 bg-[#fef9ee] text-[#92400e]"
                              : "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]"
                          }`}
                        >
                          {sku.stock_qty} {sku.unit}s
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
