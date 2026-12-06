"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Boxes, IndianRupee, Search, Users } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import {
  CatalogItem,
  CustomerLedger,
  fetchCatalog,
  fetchCustomers,
  fetchHealth,
  HealthStatus,
} from "@/lib/api";

export default function LedgerPage() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [customers, setCustomers] = useState<CustomerLedger[]>([]);
  const [query, setQuery] = useState("");

  const loadData = useCallback(async () => {
    try {
      const [h, cat, cust] = await Promise.all([
        fetchHealth(),
        fetchCatalog(),
        fetchCustomers(),
      ]);
      setHealth(h);
      setCatalog(cat);
      setCustomers(cust);
    } catch {
      // ignore if backend offline
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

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
              Updates live whenever orders are approved in Order Desk
            </span>
          </div>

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
                </div>
              );
            })}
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
                  <th className="px-4 py-3">Unit Price</th>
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
                        <span className="inline-flex items-center">
                          <IndianRupee className="h-3 w-3 text-zinc-500" />
                          {sku.unit_price.toLocaleString("en-IN")}
                        </span>{" "}
                        <span className="text-[11px] font-normal text-zinc-500">/ {sku.unit}</span>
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
