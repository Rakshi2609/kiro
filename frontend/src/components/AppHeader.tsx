"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bot,
  Cpu,
  LayoutGrid,
  PackageSearch,
  RefreshCw,
  Settings,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { HealthStatus } from "@/lib/api";

interface AppHeaderProps {
  health: HealthStatus | null;
  onRefresh?: () => void;
}

export function AppHeader({ health, onRefresh }: AppHeaderProps) {
  const pathname = usePathname();
  const waConnected = health?.whatsapp_gateway?.status === "connected";

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-[#0b101d]/95 px-5 py-3 backdrop-blur">
      <div className="flex items-center gap-6">
        <Link href="/" className="flex items-center gap-3 group">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500/25 to-cyan-500/20 ring-1 ring-emerald-500/40 text-emerald-300 shadow-lg shadow-emerald-950/50">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight text-white">
                Kiro OrderDesk
              </span>
              <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300 ring-1 ring-emerald-500/30">
                Track 1
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              WhatsApp B2B Copilot · SIE + Gemini Decision 1
            </p>
          </div>
        </Link>

        {/* Primary Navigation Tabs */}
        <nav className="flex items-center gap-1 rounded-xl border border-slate-800 bg-[#070b13] p-1 text-xs">
          <Link
            href="/"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
              pathname === "/"
                ? "bg-slate-800 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" /> Order Desk
          </Link>
          <Link
            href="/ledger"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
              pathname === "/ledger"
                ? "bg-slate-800 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <PackageSearch className="h-3.5 w-3.5" /> Catalog & Credit
          </Link>
          <Link
            href="/settings"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
              pathname === "/settings"
                ? "bg-slate-800 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Settings className="h-3.5 w-3.5" /> WhatsApp Connect
          </Link>
        </nav>
      </div>

      {/* Live System Status Pills */}
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-[#070b13] px-2.5 py-1 text-slate-300">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              health?.sie_configured ? "bg-emerald-400" : "bg-amber-400"
            }`}
          />
          <Cpu className="h-3 w-3 text-sky-400" />
          SIE: {health?.sie_configured ? "Serverless Live" : "Fallback"}
        </span>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-[#070b13] px-2.5 py-1 text-slate-300">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              health?.gemini_configured ? "bg-emerald-400" : "bg-amber-400"
            }`}
          />
          <Sparkles className="h-3 w-3 text-purple-400" />
          {health?.gemini_decision_model || "gemini-decision-1"}
        </span>

        <Link
          href="/settings"
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition ${
            waConnected
              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600"
          }`}
        >
          <Smartphone className="h-3 w-3" />
          WA: {health?.whatsapp_gateway?.status || "offline"}
        </Link>

        {onRefresh && (
          <button
            onClick={onRefresh}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-slate-200 transition hover:bg-slate-800"
          >
            <RefreshCw className="h-3 w-3" /> Refresh
          </button>
        )}
      </div>
    </header>
  );
}
