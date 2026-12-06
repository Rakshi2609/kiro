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
    <div className="min-h-screen bg-[#060911] text-slate-100">
      <AppHeader health={health} onRefresh={loadData} />

      <div className="mx-auto max-w-7xl space-y-6 p-6">
        {/* Buyer Credit Ledger */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-200">
              <Users className="h-4 w-4 text-emerald-400" /> Buyer Credit Ledger ({customers.length})
            </h2>
            <span className="text-xs text-slate-400">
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
                  className="rounded-xl border border-slate-800 bg-[#0b101d] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-white">{c.business_name}</div>
                      <div className="text-xs text-slate-400">
                        {c.name} · {c.city}
                      </div>
                    </div>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-300">
                      {c.preferred_language}
                    </span>
                  </div>

                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between text-slate-400">
                      <span>Available Credit</span>
                      <span
                        className={`font-bold ${
                          lowCredit ? "text-rose-400" : "text-emerald-400"
                        }`}
                      >
                        ₹{c.available_credit.toLocaleString("en-IN")}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full ${lowCredit ? "bg-rose-500" : "bg-sky-500"}`}
                        style={{ width: `${usedPct}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span>Used: ₹{c.outstanding_balance.toLocaleString("en-IN")}</span>
                      <span>Limit: ₹{c.credit_limit.toLocaleString("en-IN")}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* SKU Catalog & Stock */}
        <section className="rounded-xl border border-slate-800 bg-[#0b101d] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
            <div className="flex items-center gap-2">
              <Boxes className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-bold uppercase tracking-wider text-white">
                SKU Catalog & Hinglish/Marathi Aliases ({filteredCatalog.length})
              </h2>
            </div>

            <div className="relative w-72">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search SKU code, product, or alias..."
                className="w-full rounded-lg border border-slate-800 bg-[#060911] py-2 pl-8 pr-3 text-xs text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#070b13] text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">SKU Code</th>
                  <th className="px-4 py-3">Product & Pack</th>
                  <th className="px-4 py-3">Messy Aliases Indexed by SIE</th>
                  <th className="px-4 py-3">Unit Price</th>
                  <th className="px-4 py-3">Live Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredCatalog.map((sku) => {
                  const lowStock = sku.stock_qty <= 10;
                  return (
                    <tr key={sku.sku_code} className="hover:bg-slate-900/40">
                      <td className="px-4 py-3 font-mono font-semibold text-sky-300">
                        {sku.sku_code}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-white">{sku.name}</div>
                        <div className="text-[11px] text-slate-400">
                          {sku.category} · {sku.pack_size}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {sku.aliases.map((a) => (
                            <span
                              key={a}
                              className="rounded-md border border-slate-800 bg-[#060911] px-2 py-0.5 text-[11px] text-slate-300"
                            >
                              {a}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-100">
                        <span className="inline-flex items-center">
                          <IndianRupee className="h-3 w-3 text-slate-400" />
                          {sku.unit_price.toLocaleString("en-IN")}
                        </span>{" "}
                        <span className="text-[11px] font-normal text-slate-400">/ {sku.unit}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            lowStock
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-emerald-500/15 text-emerald-300"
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
