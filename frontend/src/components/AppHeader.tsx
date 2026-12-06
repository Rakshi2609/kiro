"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Bot,
  Cpu,
  Home,
  LayoutGrid,
  Menu,
  PackageSearch,
  RefreshCw,
  Settings,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";
import { HealthStatus } from "@/lib/api";

interface AppHeaderProps {
  health: HealthStatus | null;
  onRefresh?: () => void;
}

const NAV_ITEMS = [
  { href: "/", label: "Overview", shortLabel: "Home", icon: Home },
  { href: "/desk", label: "Order Desk", shortLabel: "Desk", icon: LayoutGrid },
  { href: "/summary", label: "Daily Summary", shortLabel: "Summary", icon: BarChart3 },
  { href: "/ledger", label: "Catalog & Credit", shortLabel: "Ledger", icon: PackageSearch },
  { href: "/settings", label: "WhatsApp Connect", shortLabel: "WhatsApp", icon: Settings },
];

export function AppHeader({ health, onRefresh }: AppHeaderProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const waConnected = health?.whatsapp_gateway?.status === "connected";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-zinc-200 bg-white">
        <div className="mx-auto flex w-full max-w-[1680px] items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-4 lg:gap-6">
            <Link href="/" className="tap-target flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-zinc-300 bg-zinc-100 text-zinc-900">
                <Bot className="h-5 w-5" />
              </div>
              <div className="min-w-0 text-left">
                <span className="block truncate text-sm font-bold tracking-tight text-zinc-900">
                  Kiro OrderDesk
                </span>
                <span className="hidden text-[11px] text-zinc-500 sm:block">
                  B2B WhatsApp Order Copilot
                </span>
              </div>
            </Link>

            {/* Tablet & Desktop Navigation */}
            <nav
              aria-label="Primary navigation"
              className="hidden items-center gap-1 rounded-md border border-zinc-200 bg-zinc-100 p-1 text-xs md:flex"
            >
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
                const active = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    className={`tap-target tap-press inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-medium transition ${
                      active
                        ? "border border-zinc-300 bg-white text-zinc-900 font-semibold"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" /> {label}
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Right Status & Controls */}
          <div className="flex items-center gap-2 text-[11px]">
            <div className="hidden items-center gap-2 xl:flex">
              <span className="inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-zinc-700">
                <Cpu className="h-3 w-3 text-zinc-600" />
                SIE: {health?.sie_configured ? "Live" : "Fallback"}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-zinc-700">
                <Sparkles className="h-3 w-3 text-zinc-600" />
                {health?.gemini_decision_model || "gemini-decision-1"}
              </span>
            </div>

            <Link
              href="/settings"
              className={`tap-target tap-press hidden items-center gap-1.5 rounded border px-2.5 py-1 font-medium sm:inline-flex ${
                waConnected
                  ? "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]"
                  : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <Smartphone className="h-3 w-3" />
              WA: {health?.whatsapp_gateway?.status || "offline"}
            </Link>

            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                className="tap-target tap-press inline-flex items-center gap-1.5 rounded border border-zinc-300 bg-white px-3 py-1.5 font-medium text-zinc-800 hover:bg-zinc-100"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            )}

            <button
              type="button"
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((v) => !v)}
              className="tap-target tap-press inline-flex items-center gap-1.5 rounded border border-zinc-300 bg-white px-3 py-1.5 font-semibold text-zinc-900 md:hidden"
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              <span>Menu</span>
            </button>
          </div>
        </div>

        {/* Mobile Sheet Drawer */}
        {mobileOpen && (
          <div className="border-t border-zinc-200 bg-zinc-50 px-4 py-3 md:hidden">
            <div className="grid grid-cols-2 gap-2 text-xs">
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
                const active = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setMobileOpen(false)}
                    className={`tap-target tap-press flex items-center gap-2 rounded border px-3 py-2.5 font-medium ${
                      active
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-white text-zinc-800"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" /> {label}
                  </Link>
                );
              })}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] text-zinc-600">
              <span className="rounded border border-zinc-200 bg-white px-2 py-1">
                SIE: {health?.sie_configured ? "Live" : "Fallback"}
              </span>
              <span className="rounded border border-zinc-200 bg-white px-2 py-1">
                Gatekeeper: {health?.gemini_decision_model || "gemini-decision-1"}
              </span>
              <span className="rounded border border-zinc-200 bg-white px-2 py-1">
                WA: {health?.whatsapp_gateway?.status || "offline"}
              </span>
            </div>
          </div>
        )}
      </header>

      {/* Mobile Bottom Navigation Bar (reflows desktop nav into thumb-reachable bar) */}
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 border-t border-zinc-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {NAV_ITEMS.map(({ href, shortLabel, icon: Icon }) => {
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              className={`tap-target tap-press flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium ${
                active ? "text-[#1f6f4a] font-bold" : "text-zinc-600"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{shortLabel}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
