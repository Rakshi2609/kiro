"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Home,
  LayoutGrid,
  LogIn,
  LogOut,
  Menu,
  PackageSearch,
  RefreshCw,
  Settings,
  User,
  X,
} from "lucide-react";
import { InstallAppButton } from "@/components/InstallAppButton";
import { AuthUser, getStoredUser, HealthStatus, logoutAccount } from "@/lib/api";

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
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const waConnected = health?.whatsapp_gateway?.status === "connected";

  useEffect(() => {
    setAuthUser(getStoredUser());
    const syncAuth = () => setAuthUser(getStoredUser());
    window.addEventListener("kiro-auth-changed", syncAuth);
    window.addEventListener("storage", syncAuth);
    return () => {
      window.removeEventListener("kiro-auth-changed", syncAuth);
      window.removeEventListener("storage", syncAuth);
    };
  }, []);

  const handleSignOut = async () => {
    await logoutAccount();
    setAuthUser(null);
    window.location.href = "/login";
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-[#E2DFD7] bg-[#FFFFFF]">
        <div className="flex w-full items-center justify-between gap-4 px-5 py-3 sm:px-8 lg:px-12">
          <div className="flex min-w-0 items-center gap-8 lg:gap-10">
            <Link href="/" className="tap-target flex items-center gap-2.5">
              <svg
                width="28"
                height="28"
                viewBox="0 0 28 28"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
                className="shrink-0"
              >
                <rect width="28" height="28" rx="6" fill="#005588" />
                <path
                  d="M8.5 8.5V19.5M8.5 14L14.5 8.5M11.5 11.25L15.5 19.5"
                  stroke="#FFFFFF"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M16.5 14.5L18.5 16.5L21.5 11.5"
                  stroke="#FFFFFF"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="truncate font-display text-base font-semibold tracking-tight text-[#161816]">
                Kiro OrderDesk
              </span>
            </Link>

            {/* Clean Unboxed Desktop Navigation */}
            <nav
              aria-label="Primary navigation"
              className="hidden items-center gap-6 text-sm md:flex"
            >
              {NAV_ITEMS.map(({ href, label }) => {
                const active = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    className={`tap-target relative py-1 font-medium transition ${
                      active
                        ? "text-[#161816] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[2px] after:bg-[#005588]"
                        : "text-[#525651] hover:text-[#161816]"
                    }`}
                  >
                    {label}
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Minimal Right Status */}
          <div className="flex items-center gap-2.5 text-xs">
            <InstallAppButton variant="header" />
            {authUser ? (
              <div className="hidden items-center gap-2 sm:inline-flex">
                <span className="inline-flex items-center gap-1 rounded-md border border-[#B9D6C9] bg-[#ECF5F0] px-2 py-1 font-semibold text-[#1B4D3E]">
                  <User className="h-3 w-3" />
                  <span className="max-w-[110px] truncate">{authUser.business_name}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  title="Sign out"
                  className="tap-target inline-flex items-center gap-1 rounded-md border border-[#D4CFC4] px-2 py-1 font-medium text-[#525651] transition hover:border-[#161816] hover:text-[#161816]"
                >
                  <LogOut className="h-3 w-3" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                className="tap-target inline-flex items-center gap-1.5 rounded-md border border-[#005588]/30 bg-[#EDF4F8] px-2.5 py-1.5 font-semibold text-[#005588] transition hover:bg-[#005588] hover:text-white"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </Link>
            )}
            <Link
              href="/settings"
              className="tap-target hidden items-center gap-2 font-medium text-[#525651] transition hover:text-[#161816] sm:inline-flex"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  waConnected ? "bg-[#1B4D3E]" : "bg-[#C8C3B8]"
                }`}
              />
              <span>WA: {health?.whatsapp_gateway?.status || "offline"}</span>
            </Link>

            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                className="tap-target tap-press inline-flex items-center gap-1.5 text-xs font-medium text-[#525651] transition hover:text-[#161816]"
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
              className="tap-target tap-press inline-flex items-center gap-1.5 font-semibold text-[#161816] md:hidden"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Sheet Drawer */}
        {mobileOpen && (
          <div className="border-t border-[#E2DFD7] bg-[#F7F6F2] px-4 py-3 md:hidden">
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
                        ? "border-[#1B4D3E] bg-[#1B4D3E] text-white"
                        : "border-[#E2DFD7] bg-white text-[#161816]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" /> {label}
                  </Link>
                );
              })}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2 font-mono text-[11px] text-[#525651]">
              <span className="rounded border border-[#E2DFD7] bg-white px-2 py-1">
                SIE: {health?.sie_configured ? "Live" : "Fallback"}
              </span>
              <span className="rounded border border-[#E2DFD7] bg-white px-2 py-1">
                Gatekeeper: {health?.gemini_decision_model || "gemini-decision-1"}
              </span>
              <span className="rounded border border-[#E2DFD7] bg-white px-2 py-1">
                WA: {health?.whatsapp_gateway?.status || "offline"}
              </span>
            </div>
          </div>
        )}
      </header>

      {/* Mobile Bottom Navigation Bar (reflows desktop nav into thumb-reachable bar) */}
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 border-t border-[#E2DFD7] bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {NAV_ITEMS.map(({ href, shortLabel, icon: Icon }) => {
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              className={`tap-target tap-press flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium ${
                active ? "text-[#1B4D3E] font-bold" : "text-[#525651]"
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
