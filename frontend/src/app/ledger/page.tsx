"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Download,
  FileUp,
  IndianRupee,
  Check,
  Pencil,
  Plus,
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
import { PaginationBar } from "@/components/PaginationBar";
import {
  analyzePurchaseBill,
  CatalogItem,
  confirmPurchaseBill,
  createCatalogItem,
  CustomerLedger,
  deleteCatalogItem,
  deleteDraftPurchaseBill,
  DemandStockAlert,
  fetchCatalog,
  fetchCustomers,
  fetchHealth,
  fetchInventoryAlerts,
  fetchPurchaseBills,
  getPurchaseBillsCsvUrl,
  getStoredUser,
  HealthStatus,
  PurchaseBill,
  PurchaseBillItem,
  recordCustomerPayment,
  seedStarterCatalog,
  sendInventoryAlertsWhatsApp,
  updateCatalogSellPrice,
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
  const [catalogPage, setCatalogPage] = useState(1);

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

  // Catalog sell-price edit state
  const [editingSkuCode, setEditingSkuCode] = useState<string | null>(null);
  const [editSellPrice, setEditSellPrice] = useState("");
  const [savingSkuPrice, setSavingSkuPrice] = useState(false);
  const [catalogBanner, setCatalogBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Add Product / Starter Catalog state
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("General");
  const [newPackSize, setNewPackSize] = useState("1 pack");
  const [newUnit, setNewUnit] = useState("pack");
  const [newSellPrice, setNewSellPrice] = useState("");
  const [newCostPrice, setNewCostPrice] = useState("");
  const [newStockQty, setNewStockQty] = useState("50");
  const [newAliases, setNewAliases] = useState("");
  const [addingProduct, setAddingProduct] = useState(false);
  const [seedingStarter, setSeedingStarter] = useState(false);
  const isLoggedInUser = typeof window !== "undefined" && Boolean(getStoredUser());

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const sellP = Number(newSellPrice);
    if (!newName.trim() || !Number.isFinite(sellP) || sellP <= 0) {
      setCatalogBanner({ type: "err", text: "Enter a product name and sell price > 0." });
      return;
    }
    setAddingProduct(true);
    setCatalogBanner(null);
    try {
      const created = await createCatalogItem({
        name: newName.trim(),
        category: newCategory.trim() || "General",
        pack_size: newPackSize.trim() || "1 unit",
        unit: newUnit.trim() || "unit",
        unit_price: sellP,
        cost_price: newCostPrice.trim() ? Number(newCostPrice) : undefined,
        stock_qty: Math.max(0, Number(newStockQty) || 0),
        aliases: newAliases
          .split(",")
          .map((a) => a.trim())
          .filter(Boolean),
      });
      setCatalog((prev) => [created, ...prev]);
      setNewName("");
      setNewSellPrice("");
      setNewCostPrice("");
      setNewAliases("");
      setShowAddProduct(false);
      setCatalogBanner({ type: "ok", text: `Added ${created.name} (${created.sku_code}) to your catalog.` });
    } catch (err) {
      setCatalogBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to add product",
      });
    } finally {
      setAddingProduct(false);
    }
  };

  const handleLoadStarterCatalog = async () => {
    setSeedingStarter(true);
    setCatalogBanner(null);
    try {
      const res = await seedStarterCatalog();
      const refreshed = await fetchCatalog();
      setCatalog(refreshed);
      setCatalogBanner({
        type: "ok",
        text: `Loaded ${res.added} starter products into your catalog!`,
      });
    } catch (err) {
      setCatalogBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to load starter catalog",
      });
    } finally {
      setSeedingStarter(false);
    }
  };

  const handleDeleteSku = async (skuCode: string) => {
    setCatalogBanner(null);
    try {
      await deleteCatalogItem(skuCode);
      setCatalog((prev) => prev.filter((c) => c.sku_code !== skuCode));
      setCatalogBanner({ type: "ok", text: `Removed ${skuCode} from catalog.` });
    } catch (err) {
      setCatalogBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to delete product",
      });
    }
  };

  const handleStartEditPrice = (sku: CatalogItem) => {
    setEditingSkuCode(sku.sku_code);
    setEditSellPrice(String(sku.unit_price));
    setCatalogBanner(null);
  };

  const handleSaveSellPrice = async (skuCode: string) => {
    const parsed = Number(editSellPrice);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setCatalogBanner({ type: "err", text: "Please enter a valid sell price greater than 0." });
      return;
    }
    setSavingSkuPrice(true);
    setCatalogBanner(null);
    try {
      const updated = await updateCatalogSellPrice(skuCode, parsed);
      setCatalog((prev) => prev.map((c) => (c.sku_code === skuCode ? updated : c)));
      setEditingSkuCode(null);
      setCatalogBanner({
        type: "ok",
        text: `Updated sell price for ${updated.sku_code} to ₹${updated.unit_price.toLocaleString("en-IN")}/${updated.unit}.`,
      });
    } catch (err) {
      setCatalogBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to update sell price",
      });
    } finally {
      setSavingSkuPrice(false);
    }
  };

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
        text: `Updated catalog & restocked from ${committed.bill_number} (+${committed.items.reduce((acc, it) => acc + it.qty, 0)} units; prices & new products synced to SKU catalog).`,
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

  useEffect(() => {
    setCatalogPage(1);
  }, [query]);

  const pagedCatalog = useMemo(() => {
    const start = (catalogPage - 1) * 7;
    return filteredCatalog.slice(start, start + 7);
  }, [filteredCatalog, catalogPage]);

  const totalAvailCredit = customers.reduce((s, c) => s + (c.available_credit || 0), 0);

  return (
    <div className="min-h-dvh bg-[#F7F6F2] pb-24 text-[#161816] md:pb-10">
      <AppHeader health={health} onRefresh={loadData} />

      <div className="mx-auto w-full max-w-[1440px] space-y-6 px-5 py-7 sm:px-8 lg:px-10">
        {/* Page Header + Compact Summary Numbers */}
        <div className="flex flex-col justify-between gap-4 border-b border-[#E2DFD7] pb-5 lg:flex-row lg:items-end">
          <div className="text-left">
            <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-[#005588]">
              <Users className="h-4 w-4" /> Credit, Restock &amp; Catalog
            </div>
            <h1 className="mt-1 font-display text-2xl font-semibold text-[#161816] sm:text-3xl">
              Buyer Ledger &amp; Inventory Control
            </h1>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 sm:gap-6">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#525651]">
                Buyers
              </div>
              <div className="font-display text-xl font-semibold tabular-nums text-[#161816]">
                {customers.length}
              </div>
            </div>
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#525651]">
                Avail. Credit
              </div>
              <div className="font-display text-xl font-semibold tabular-nums text-[#1B4D3E]">
                ₹{totalAvailCredit.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </div>
            </div>
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#525651]">
                Stock Alerts
              </div>
              <div className="font-display text-xl font-semibold tabular-nums text-[#9A5B13]">
                {alerts.length}
              </div>
            </div>
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#525651]">
                Catalog SKUs
              </div>
              <div className="font-display text-xl font-semibold tabular-nums text-[#005588]">
                {catalog.length}
              </div>
            </div>
          </div>
        </div>

        {ledgerBanner && (
          <div
            className={`rounded-lg border px-4 py-3 text-left text-xs font-medium ${
              ledgerBanner.type === "ok"
                ? "border-[#B9D6C9] bg-[#ECF5F0] text-[#1B4D3E]"
                : "border-red-300 bg-[#FEF2F2] text-[#991B1B]"
            }`}
          >
            {ledgerBanner.text}
          </div>
        )}

        {/* Asymmetric 12-Col Workspace: Left 7 Cols (Bill Restock + SKU Catalog) | Right 5 Cols (Buyer Credit + Stock Alerts) */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* LEFT 7 COLS: Purchase Bill Upload + SKU Catalog */}
          <div className="min-w-0 space-y-6 lg:col-span-7">
            {/* Purchase Bill Upload & Cost Estimator */}
            <section className="space-y-4 rounded-xl border border-[#E2DFD7] bg-white p-5 text-left">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DFD7] pb-3.5">
                <div>
                  <h2 className="inline-flex items-center gap-2 font-display text-base font-semibold text-[#161816]">
                    <Receipt className="h-4 w-4 text-[#005588]" /> Upload Purchase Bill &amp; Estimate Cost
                  </h2>
                  <p className="mt-0.5 text-xs text-[#525651]">
                    Auto-match SKUs, estimate procurement margin, and restock inventory in one click.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={getPurchaseBillsCsvUrl()}
                    download
                    className="tap-target inline-flex items-center gap-1.5 rounded-md border border-[#D4CFC4] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#161816] transition hover:border-[#005588] hover:bg-[#F7F6F2]"
                  >
                    <Download className="h-3.5 w-3.5" /> CSV
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setSupplierName("Metro Wholesale Distributors");
                      setBillText(SAMPLE_BILL_TEXT);
                      setBillFormat("text");
                    }}
                    className="tap-target inline-flex items-center gap-1.5 rounded-md border border-[#D4CFC4] bg-[#F7F6F2] px-2.5 py-1.5 text-xs font-semibold text-[#161816] transition hover:border-[#005588] hover:bg-[#EDF5FA]"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#005588]" /> Sample Bill
                  </button>
                </div>
              </div>

              {billBanner && (
                <div
                  className={`rounded-md border px-3.5 py-2.5 text-xs font-medium ${
                    billBanner.type === "ok"
                      ? "border-[#B9D6C9] bg-[#ECF5F0] text-[#1B4D3E]"
                      : "border-red-300 bg-[#FEF2F2] text-[#991B1B]"
                  }`}
                >
                  {billBanner.text}
                </div>
              )}

              <form onSubmit={handleAnalyzeBill} className="space-y-3">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="Supplier name (optional)"
                    className="touch-target rounded-md border border-[#D4CFC4] bg-white px-3 py-2 text-xs text-[#161816] placeholder-[#8E928E] focus:border-[#005588] focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <label className="touch-target flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[#D4CFC4] bg-[#F7F6F2] px-3 py-2 text-xs font-medium text-[#525651] transition hover:border-[#005588] hover:text-[#161816]">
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
                        className="touch-target rounded-md border border-[#D4CFC4] bg-white p-2 text-[#525651] hover:bg-[#F7F6F2]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <textarea
                  rows={3}
                  value={billText}
                  onChange={(e) => setBillText(e.target.value)}
                  placeholder="Or paste purchased items, e.g.:&#10;10 packets Maggi 12 wala box&#10;10 packets Britannia Good Day @ 385"
                  className="w-full rounded-md border border-[#D4CFC4] bg-[#F7F6F2] p-3 font-mono text-xs text-[#161816] placeholder-[#8E928E] focus:border-[#005588] focus:bg-white focus:outline-none"
                />

                <button
                  type="submit"
                  disabled={busyBill || (!billText.trim() && !billFile)}
                  className="touch-target inline-flex items-center gap-1.5 rounded-md bg-[#005588] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#00446E] disabled:opacity-40"
                >
                  <Receipt className="h-3.5 w-3.5" />
                  {busyBill ? "Analyzing Bill..." : "Analyze Bill & Estimate Cost"}
                </button>
              </form>

              {/* Draft Analysis or Recent Bills */}
              {draftBill ? (
                <div className="space-y-3 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-display text-sm font-semibold text-[#161816]">
                        {draftBill.supplier_name} · {draftBill.bill_number}
                      </div>
                      <div className="font-mono text-[11px] text-[#525651]">
                        Parser: {draftBill.provider} · Status: {draftBill.status.toUpperCase()}
                      </div>
                    </div>
                    <div className="flex items-center gap-4 font-mono text-xs tabular-nums">
                      <span>
                        Est. Cost:{" "}
                        <strong className="text-[#161816]">
                          ₹{draftBill.estimated_cost.toLocaleString("en-IN")}
                        </strong>
                      </span>
                      <span className="text-[#1B4D3E]">
                        Margin:{" "}
                        <strong>
                          ₹{draftBill.estimated_margin.toLocaleString("en-IN")} ({draftBill.margin_pct}%)
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-md border border-[#E2DFD7] bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E2DFD7] bg-[#F7F6F2] font-mono text-[10px] uppercase text-[#525651]">
                        <tr>
                          <th className="px-3 py-2">SKU Matched / New</th>
                          <th className="px-3 py-2 text-right">Qty</th>
                          <th className="px-3 py-2 text-right">Stock After</th>
                          <th className="px-3 py-2 text-right">Unit Cost</th>
                          <th className="px-3 py-2 text-right">Sell Price</th>
                          <th className="px-3 py-2 text-right">Line Cost</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2DFD7]">
                        {draftBill.items.map((it, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-2">
                              {draftBill.status === "committed" ? (
                                <>
                                  <div className="font-mono font-bold text-[#005588]">
                                    {it.sku_code || "NEW"}
                                  </div>
                                  <div className="text-[11px] text-[#525651]">{it.name}</div>
                                </>
                              ) : (
                                <div className="space-y-1">
                                  <select
                                    value={catalog.some((c) => c.sku_code === it.sku_code) ? it.sku_code || "" : ""}
                                    onChange={(e) => updateDraftItem(idx, { sku_code: e.target.value })}
                                    className="w-full max-w-[230px] rounded border border-[#D4CFC4] bg-white px-2 py-1 text-[11px] font-semibold text-[#161816]"
                                  >
                                    <option value="">+ Add New SKU ({it.raw_name})</option>
                                    {catalog.map((c) => (
                                      <option key={c.sku_code} value={c.sku_code}>
                                        {c.sku_code} · {c.name}
                                      </option>
                                    ))}
                                  </select>
                                  {!catalog.some((c) => c.sku_code === it.sku_code) && (
                                    <div className="font-mono text-[10px] text-[#1B4D3E]">
                                      NEW SKU: {it.sku_code} (will be created &amp; indexed)
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold">
                              {draftBill.status === "committed" ? (
                                `+${it.qty} ${it.unit}`
                              ) : (
                                <input
                                  type="number"
                                  min="0"
                                  value={it.qty}
                                  onChange={(e) => updateDraftItem(idx, { qty: Number(e.target.value) })}
                                  className="w-16 rounded border border-[#D4CFC4] px-1.5 py-1 text-right font-mono text-xs"
                                />
                              )}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-[#525651]">
                              {it.current_stock} → <strong className="text-[#1B4D3E]">{it.projected_stock}</strong>
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {draftBill.status === "committed" ? (
                                `₹${it.unit_cost.toLocaleString("en-IN")}`
                              ) : (
                                <input
                                  type="number"
                                  min="0"
                                  step="0.5"
                                  value={it.unit_cost}
                                  onChange={(e) => updateDraftItem(idx, { unit_cost: Number(e.target.value) })}
                                  className="w-20 rounded border border-[#D4CFC4] px-1.5 py-1 text-right font-mono text-xs"
                                />
                              )}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {draftBill.status === "committed" ? (
                                `₹${it.sell_price.toLocaleString("en-IN")}`
                              ) : (
                                <input
                                  type="number"
                                  min="0"
                                  step="0.5"
                                  value={it.sell_price}
                                  onChange={(e) => updateDraftItem(idx, { sell_price: Number(e.target.value) })}
                                  className="w-20 rounded border border-[#D4CFC4] px-1.5 py-1 text-right font-mono text-xs"
                                />
                              )}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-[#161816]">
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
                        className="touch-target inline-flex items-center gap-1 rounded-md border border-red-300 bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B] transition hover:bg-red-100 disabled:opacity-40"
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
                      className="touch-target inline-flex items-center gap-1.5 rounded-md bg-[#1B4D3E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#143B2F] disabled:opacity-40"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {draftBill.status === "committed"
                        ? "Stock Committed to Catalog"
                        : "Confirm & Add to Stock"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 rounded-lg border border-dashed border-[#C8C3B8] bg-[#F7F6F2] p-4">
                  <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#525651]">
                    Recent Purchase Bills ({bills.length})
                  </div>
                  {bills.length === 0 ? (
                    <p className="text-xs text-[#525651]">
                      Analyze a bill above (or click &ldquo;Sample Bill&rdquo;) to preview matched
                      SKUs, estimated cost, and profit margin before committing stock.
                    </p>
                  ) : (
                    <div className="space-y-1.5 text-xs">
                      {bills.slice(0, 4).map((b) => (
                        <div
                          key={b.id}
                          className="flex items-center justify-between rounded-md border border-[#E2DFD7] bg-white px-3 py-2"
                        >
                          <div>
                            <span className="font-semibold text-[#161816]">{b.supplier_name}</span>{" "}
                            <span className="font-mono text-[11px] text-[#525651]">({b.bill_number})</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold tabular-nums text-[#161816]">
                              ₹{b.estimated_cost.toLocaleString("en-IN")}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                                b.status === "committed"
                                  ? "border-[#B9D6C9] bg-[#ECF5F0] text-[#1B4D3E]"
                                  : "border-[#E6C999] bg-[#FAF3E6] text-[#9A5B13]"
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
            </section>

            {/* SKU Catalog & Aliases */}
            <section className="overflow-hidden rounded-xl border border-[#E2DFD7] bg-white text-left">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DFD7] px-5 py-4">
                <div className="flex items-center gap-2">
                  <Boxes className="h-4 w-4 text-[#005588]" />
                  <h2 className="font-display text-base font-semibold text-[#161816]">
                    SKU Catalog &amp; Aliases ({filteredCatalog.length})
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddProduct((v) => !v)}
                    className="tap-target inline-flex items-center gap-1 rounded-md bg-[#1B4D3E] px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#153E32]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Product
                  </button>
                  {isLoggedInUser && catalog.length === 0 && (
                    <button
                      type="button"
                      disabled={seedingStarter}
                      onClick={() => void handleLoadStarterCatalog()}
                      className="tap-target inline-flex items-center gap-1 rounded-md border border-[#005588]/30 bg-[#EDF4F8] px-2.5 py-1.5 text-xs font-semibold text-[#005588] transition hover:bg-[#005588] hover:text-white disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {seedingStarter ? "Loading..." : "Load Starter Catalog"}
                    </button>
                  )}
                  <div className="relative w-full sm:w-56">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#525651]" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search SKU, product, or alias..."
                      className="touch-target w-full rounded-md border border-[#D4CFC4] bg-[#F7F6F2] py-2 pl-8 pr-3 text-xs text-[#161816] placeholder-[#8E928E] focus:border-[#005588] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {showAddProduct && (
                <form
                  onSubmit={handleAddProduct}
                  className="grid grid-cols-1 gap-2.5 border-b border-[#E2DFD7] bg-[#F7F6F2] p-4 text-xs sm:grid-cols-4"
                >
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Product Name (e.g. Parle-G 800g)"
                    className="rounded border border-[#D4CFC4] bg-white px-2.5 py-1.5 sm:col-span-2"
                  />
                  <input
                    type="text"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    placeholder="Category (e.g. Biscuits)"
                    className="rounded border border-[#D4CFC4] bg-white px-2.5 py-1.5"
                  />
                  <input
                    type="text"
                    value={newPackSize}
                    onChange={(e) => setNewPackSize(e.target.value)}
                    placeholder="Pack Size (e.g. 800g)"
                    className="rounded border border-[#D4CFC4] bg-white px-2.5 py-1.5"
                  />
                  <input
                    type="text"
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    placeholder="Unit (pack / box / bag)"
                    className="rounded border border-[#D4CFC4] bg-white px-2.5 py-1.5"
                  />
                  <input
                    type="number"
                    required
                    min="1"
                    step="0.01"
                    value={newSellPrice}
                    onChange={(e) => setNewSellPrice(e.target.value)}
                    placeholder="Sell Price (₹)"
                    className="rounded border border-[#D4CFC4] bg-white px-2.5 py-1.5"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={newCostPrice}
                    onChange={(e) => setNewCostPrice(e.target.value)}
                    placeholder="Cost Price (₹, optional)"
                    className="rounded border border-[#D4CFC4] bg-white px-2.5 py-1.5"
                  />
                  <input
                    type="number"
                    min="0"
                    value={newStockQty}
                    onChange={(e) => setNewStockQty(e.target.value)}
                    placeholder="Stock Qty"
                    className="rounded border border-[#D4CFC4] bg-white px-2.5 py-1.5"
                  />
                  <input
                    type="text"
                    value={newAliases}
                    onChange={(e) => setNewAliases(e.target.value)}
                    placeholder="Aliases / Hindi names (comma-separated)"
                    className="rounded border border-[#D4CFC4] bg-white px-2.5 py-1.5 sm:col-span-3"
                  />
                  <button
                    type="submit"
                    disabled={addingProduct}
                    className="rounded bg-[#1B4D3E] px-3 py-1.5 font-semibold text-white hover:bg-[#153E32] disabled:opacity-50"
                  >
                    {addingProduct ? "Saving..." : "Save Product"}
                  </button>
                </form>
              )}

              {/* Mobile Card List (< sm) */}
              {catalogBanner && (
                <div
                  className={`mx-4 mt-3 rounded-lg border px-3 py-2 text-xs ${
                    catalogBanner.type === "ok"
                      ? "border-[#B9D6C9] bg-[#ECF5F0] text-[#1B4D3E]"
                      : "border-[#E6C999] bg-[#FAF3E6] text-[#9A5B13]"
                  }`}
                >
                  {catalogBanner.text}
                </div>
              )}
              <div className="divide-y divide-[#E2DFD7] sm:hidden">
                {pagedCatalog.map((sku) => {
                  const lowStock = sku.stock_qty <= 10;
                  const isEditing = editingSkuCode === sku.sku_code;
                  return (
                    <div key={sku.sku_code} className="space-y-2 p-4 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-mono font-bold text-[#005588]">{sku.sku_code}</div>
                          <div className="font-semibold text-[#161816]">{sku.name}</div>
                          <div className="text-[11px] text-[#525651]">
                            {sku.category} · {sku.pack_size}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                            lowStock
                              ? "border-[#E6C999] bg-[#FAF3E6] text-[#9A5B13]"
                              : "border-[#B9D6C9] bg-[#ECF5F0] text-[#1B4D3E]"
                          }`}
                        >
                          {sku.stock_qty} {sku.unit}s
                        </span>
                      </div>
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs text-[#525651]">₹</span>
                          <input
                            type="number"
                            min="1"
                            step="0.01"
                            value={editSellPrice}
                            onChange={(e) => setEditSellPrice(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void handleSaveSellPrice(sku.sku_code);
                              if (e.key === "Escape") setEditingSkuCode(null);
                            }}
                            className="w-24 rounded border border-[#005588] bg-white px-2 py-1 font-mono text-xs text-[#161816] focus:outline-none"
                            autoFocus
                          />
                          <button
                            type="button"
                            disabled={savingSkuPrice}
                            onClick={() => void handleSaveSellPrice(sku.sku_code)}
                            className="inline-flex items-center gap-1 rounded bg-[#1B4D3E] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#153E32] disabled:opacity-50"
                          >
                            <Check className="h-3 w-3" /> Save
                          </button>
                          <button
                            type="button"
                            disabled={savingSkuPrice}
                            onClick={() => setEditingSkuCode(null)}
                            className="inline-flex items-center rounded border border-[#D4CFC4] px-2 py-1 text-[11px] text-[#525651] hover:bg-[#F7F6F2]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 font-mono font-semibold text-[#161816]">
                          <span>
                            ₹{sku.unit_price.toLocaleString("en-IN")} / {sku.unit}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleStartEditPrice(sku)}
                            className="inline-flex items-center gap-1 rounded border border-[#D4CFC4] bg-[#F7F6F2] px-2 py-0.5 font-sans text-[11px] font-medium text-[#005588] hover:border-[#005588]"
                          >
                            <Pencil className="h-2.5 w-2.5" /> Edit
                          </button>
                        </div>
                      )}
                      <div className="flex flex-wrap gap-1">
                        {sku.aliases.map((a) => (
                          <span
                            key={a}
                            className="rounded border border-[#E2DFD7] bg-[#F7F6F2] px-2 py-0.5 text-[11px] text-[#525651]"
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
                  <thead className="border-b border-[#E2DFD7] bg-[#F7F6F2] font-mono text-[11px] uppercase tracking-wider text-[#525651]">
                    <tr>
                      <th className="px-4 py-3">SKU &amp; Product</th>
                      <th className="px-4 py-3">SIE Aliases</th>
                      <th className="px-4 py-3">Sell / Cost</th>
                      <th className="px-4 py-3 text-right">Stock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2DFD7]">
                    {pagedCatalog.map((sku) => {
                      const lowStock = sku.stock_qty <= 10;
                      return (
                        <tr key={sku.sku_code} className="hover-surface">
                          <td className="px-4 py-3">
                            <div className="font-mono font-semibold text-[#005588]">
                              {sku.sku_code}
                            </div>
                            <div className="font-semibold text-[#161816]">{sku.name}</div>
                            <div className="text-[11px] text-[#525651]">
                              {sku.category} · {sku.pack_size}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap gap-1">
                              {sku.aliases.map((a) => (
                                <span
                                  key={a}
                                  className="rounded border border-[#E2DFD7] bg-[#F7F6F2] px-2 py-0.5 text-[11px] text-[#525651]"
                                >
                                  {a}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold tabular-nums text-[#161816]">
                            {editingSkuCode === sku.sku_code ? (
                              <div className="flex items-center gap-1">
                                <span className="text-xs text-[#525651]">₹</span>
                                <input
                                  type="number"
                                  min="1"
                                  step="0.01"
                                  value={editSellPrice}
                                  onChange={(e) => setEditSellPrice(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") void handleSaveSellPrice(sku.sku_code);
                                    if (e.key === "Escape") setEditingSkuCode(null);
                                  }}
                                  className="w-20 rounded border border-[#005588] bg-white px-1.5 py-0.5 font-mono text-xs text-[#161816] focus:outline-none"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  disabled={savingSkuPrice}
                                  onClick={() => void handleSaveSellPrice(sku.sku_code)}
                                  title="Save sell price"
                                  className="inline-flex items-center rounded bg-[#1B4D3E] p-1 text-white hover:bg-[#153E32] disabled:opacity-50"
                                >
                                  <Check className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={savingSkuPrice}
                                  onClick={() => setEditingSkuCode(null)}
                                  title="Cancel"
                                  className="inline-flex items-center rounded border border-[#D4CFC4] p-1 text-[#525651] hover:bg-[#F7F6F2]"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2">
                                <span>
                                  <span className="inline-flex items-center">
                                    <IndianRupee className="h-3 w-3 text-[#525651]" />
                                    {sku.unit_price.toLocaleString("en-IN")}
                                  </span>{" "}
                                  <span className="font-sans text-[11px] font-normal text-[#525651]">
                                    / {sku.unit}
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleStartEditPrice(sku)}
                                  title="Edit sell price"
                                  className="inline-flex items-center gap-0.5 rounded border border-[#E2DFD7] bg-[#F7F6F2] px-1.5 py-0.5 font-sans text-[10px] font-medium text-[#005588] hover:border-[#005588]"
                                >
                                  <Pencil className="h-2.5 w-2.5" /> Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteSku(sku.sku_code)}
                                  title="Delete product"
                                  className="inline-flex items-center rounded border border-[#E2DFD7] bg-[#F7F6F2] p-1 text-[#9A5B13] hover:border-[#9A5B13]"
                                >
                                  <Trash2 className="h-2.5 w-2.5" />
                                </button>
                              </div>
                            )}
                            {sku.cost_price !== undefined && (
                              <div className="text-[11px] font-normal text-[#525651]">
                                Cost ₹{sku.cost_price.toLocaleString("en-IN")} · {sku.margin_pct ?? 16}%
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <span
                              className={`inline-flex rounded border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                                lowStock
                                  ? "border-[#E6C999] bg-[#FAF3E6] text-[#9A5B13]"
                                  : "border-[#B9D6C9] bg-[#ECF5F0] text-[#1B4D3E]"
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
              <PaginationBar
                page={catalogPage}
                totalItems={filteredCatalog.length}
                pageSize={7}
                onPageChange={setCatalogPage}
              />
            </section>
          </div>

          {/* RIGHT 5 COLS: Buyer Credit Ledger + Owner Stock & Demand Alerts */}
          <aside className="min-w-0 space-y-6 lg:col-span-5">
            {/* Buyer Credit Ledger */}
            <section className="space-y-3 rounded-xl border border-[#E2DFD7] bg-white p-5 text-left">
              <div className="flex items-center justify-between border-b border-[#E2DFD7] pb-3">
                <h2 className="font-display text-base font-semibold text-[#161816]">
                  Buyer Credit Ledger ({customers.length})
                </h2>
                <span className="text-[11px] text-[#525651]">
                  Payments unlock held orders
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                {customers.map((c) => {
                  const usedPct = Math.min(
                    100,
                    Math.round((c.outstanding_balance / (c.credit_limit || 1)) * 100)
                  );
                  const lowCredit = c.available_credit < 30000;
                  return (
                    <div
                      key={c.id}
                      className="flex flex-col justify-between space-y-3 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-display text-sm font-semibold text-[#161816]">
                            {c.business_name}
                          </div>
                          <div className="text-[11px] text-[#525651]">
                            {c.name} · {c.city}
                          </div>
                        </div>
                        <span className="rounded border border-[#E2DFD7] bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#525651]">
                          {c.preferred_language}
                        </span>
                      </div>

                      <div className="space-y-1 text-xs">
                        <div className="flex justify-between text-[#525651]">
                          <span>Avail. Credit</span>
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              lowCredit ? "text-[#991B1B]" : "text-[#1B4D3E]"
                            }`}
                          >
                            ₹{c.available_credit.toLocaleString("en-IN")}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2DFD7]">
                          <div
                            className={`h-full transition-all duration-500 ${
                              lowCredit ? "bg-[#991B1B]" : "bg-[#005588]"
                            }`}
                            style={{ width: `${usedPct}%` }}
                          />
                        </div>
                        <div className="flex justify-between font-mono text-[10px] tabular-nums text-[#525651]">
                          <span>Used ₹{c.outstanding_balance.toLocaleString("en-IN")}</span>
                          <span>Lim ₹{c.credit_limit.toLocaleString("en-IN")}</span>
                        </div>
                      </div>

                      {payingCustomerId === c.id ? (
                        <form
                          onSubmit={(e) => handleRecordPayment(e, c.id)}
                          className="space-y-2 border-t border-[#E2DFD7] pt-2.5 text-xs"
                        >
                          <div className="grid grid-cols-2 gap-1.5">
                            <input
                              type="number"
                              min="1"
                              step="1"
                              required
                              value={payAmount}
                              onChange={(e) => setPayAmount(e.target.value)}
                              placeholder="Amount ₹"
                              className="rounded border border-[#D4CFC4] bg-white px-2 py-1 font-mono text-xs text-[#161816] focus:border-[#005588] focus:outline-none"
                            />
                            <select
                              value={payMethod}
                              onChange={(e) => setPayMethod(e.target.value)}
                              className="rounded border border-[#D4CFC4] bg-white px-2 py-1 text-xs text-[#161816] focus:border-[#005588] focus:outline-none"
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
                            className="w-full rounded border border-[#D4CFC4] bg-white px-2 py-1 text-xs text-[#161816] focus:border-[#005588] focus:outline-none"
                          />
                          <div className="flex gap-1.5">
                            <button
                              type="submit"
                              disabled={busyPay}
                              className="flex-1 rounded bg-[#1B4D3E] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#143B2F] disabled:opacity-40"
                            >
                              {busyPay ? "Saving..." : "Save"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPayingCustomerId(null)}
                              className="rounded border border-[#D4CFC4] bg-white px-2.5 py-1.5 text-[11px] text-[#525651] hover:text-[#161816]"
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
                            setPayAmount(
                              c.outstanding_balance > 0
                                ? String(Math.min(c.outstanding_balance, 30000))
                                : "5000"
                            );
                          }}
                          className="touch-target inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[#D4CFC4] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#161816] transition hover:border-[#005588] hover:bg-[#EDF5FA] hover:text-[#005588]"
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
              <section className="space-y-3 rounded-xl border border-[#E6C999] bg-[#FAF3E6] p-5 text-left">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-[#9A5B13]">
                    <AlertTriangle className="h-4 w-4" /> Stock &amp; Demand Alerts (Internal)
                  </div>
                  <button
                    type="button"
                    disabled={sendingWaAlerts}
                    onClick={handleSendAlertsWhatsApp}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#E6C999] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#9A5B13] transition hover:bg-[#F7F6F2] disabled:opacity-40"
                  >
                    <Send className="h-3 w-3" />
                    {sendingWaAlerts ? "Sending..." : "WhatsApp Owner"}
                  </button>
                </div>

                <div className="font-mono text-[11px] font-semibold text-[#9A5B13]">
                  Est. Reorder Budget: ₹
                  {alerts
                    .reduce((sum, a) => sum + a.estimated_reorder_cost, 0)
                    .toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                </div>

                <div className="space-y-2">
                  {alerts.slice(0, 6).map((al) => (
                    <div
                      key={al.sku_code}
                      className="space-y-1 rounded-lg border border-[#E6C999] bg-white p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#005588]">{al.sku_code}</span>
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                            al.severity === "critical"
                              ? "border-red-300 bg-[#FEF2F2] text-[#991B1B]"
                              : "border-[#E6C999] bg-[#FAF3E6] text-[#9A5B13]"
                          }`}
                        >
                          {al.stock_qty} {al.unit} left
                        </span>
                      </div>
                      <div className="font-medium text-[#161816]">{al.name}</div>
                      <div className="text-[11px] text-[#525651]">
                        {al.recent_buyers_count > 0
                          ? `${al.recent_buyers_count} buyer(s) requested ${al.recent_units_requested} ${al.unit} in last ${al.lookback_days}d`
                          : "Below safety threshold (15 units)"}
                      </div>
                      <div className="flex items-center justify-between pt-0.5 font-mono text-[11px] font-semibold text-[#1B4D3E]">
                        <span>Suggest +{al.suggested_reorder_qty} {al.unit}</span>
                        <span>Est. ₹{al.estimated_reorder_cost.toLocaleString("en-IN")}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
