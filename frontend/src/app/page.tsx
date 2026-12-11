"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, MessageSquareText, ShieldCheck, Wallet } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { InstallAppButton } from "@/components/InstallAppButton";
import { InteractiveOrderWorkbench } from "@/components/LandingShowcase";
import { ScrollProgressBar, ScrollReveal } from "@/components/ScrollReveal";
import { VantaWavesHero } from "@/components/VantaWavesHero";
import {
  DailySummary,
  fetchCatalog,
  fetchCustomers,
  fetchDailySummary,
  fetchHealth,
  fetchThreads,
  HealthStatus,
} from "@/lib/api";

export default function LandingPage() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [skuCount, setSkuCount] = useState<number | null>(null);
  const [customerCount, setCustomerCount] = useState<number | null>(null);
  const [threadCount, setThreadCount] = useState<number | null>(null);
  const [dailySummary, setDailySummary] = useState<DailySummary | null>(null);

  useEffect(() => {
    const tzOffsetMinutes = -new Date().getTimezoneOffset();
    Promise.allSettled([
      fetchHealth().then(setHealth),
      fetchCatalog().then((c) => setSkuCount(c.length)),
      fetchCustomers().then((u) => setCustomerCount(u.length)),
      fetchThreads().then((t) => setThreadCount(t.length)),
      fetchDailySummary({ tzOffsetMinutes, scope: "day" }).then(setDailySummary),
    ]);
  }, []);

  return (
    <div className="min-h-dvh w-full bg-[#F7F6F2] text-[#161816]">
      <ScrollProgressBar />
      <AppHeader health={health} />

      {/* HERO */}
      <VantaWavesHero>
        <div className="mx-auto w-full max-w-7xl px-6 py-16 sm:px-8 sm:py-24 lg:px-12">
          <div className="max-w-3xl space-y-6">
            <div className="animate-fade-up inline-flex items-center gap-2.5 text-xs font-medium text-white/85">
              <span
                className={`h-2 w-2 rounded-full ${
                  health?.status === "ok" ? "animate-status-pulse bg-white" : "bg-white/40"
                }`}
              />
              <span>WhatsApp Order Assistant for Shopkeepers &amp; Distributors</span>
            </div>

            <h1 className="animate-fade-up-delay-1 font-display text-4xl font-semibold tracking-tight text-white sm:text-5xl lg:text-[3.4rem] lg:leading-[1.06]">
              Take WhatsApp Orders Automatically. Zero Manual Typing.
            </h1>

            <p className="animate-fade-up-delay-2 max-w-2xl text-base leading-relaxed text-white/85 sm:text-lg">
              Your buyers can send text messages, voice notes, handwritten slips, or PDF lists in
              Hindi, Marathi, Hinglish, or English — OrderDesk reads them, checks your prices and
              credit limits, and prepares ready-to-approve bills.
            </p>

            <div className="animate-fade-up-delay-3 flex flex-wrap items-center gap-4 pt-1">
              <Link
                href="/desk"
                className="tap-target tap-press inline-flex items-center gap-2 rounded-md bg-white px-6 py-3 text-sm font-semibold text-[#003E63] transition hover:bg-white/90"
              >
                Open Order Desk <ArrowRight className="h-4 w-4" />
              </Link>
              <InstallAppButton variant="hero" />
              <Link
                href="/settings"
                className="text-sm font-medium text-white/85 transition hover:text-white hover:underline"
              >
                Connect WhatsApp
              </Link>
            </div>
          </div>

          {/* Simple Business Overview Strip */}
          <div className="animate-fade-up-delay-3 mt-14 grid grid-cols-2 gap-6 border-t border-white/15 pt-6 sm:grid-cols-4">
            <div>
              <div className="text-xs text-white/65">Products in Catalog</div>
              <div className="mt-0.5 font-display text-2xl font-semibold tabular-nums text-white sm:text-3xl">
                {skuCount !== null ? skuCount : "—"}
              </div>
            </div>
            <div>
              <div className="text-xs text-white/65">Registered Buyers</div>
              <div className="mt-0.5 font-display text-2xl font-semibold tabular-nums text-white sm:text-3xl">
                {customerCount !== null ? customerCount : "—"}
              </div>
            </div>
            <div>
              <div className="text-xs text-white/65">Customer Chats</div>
              <div className="mt-0.5 font-display text-2xl font-semibold tabular-nums text-white sm:text-3xl">
                {threadCount !== null ? threadCount : "—"}
              </div>
            </div>
            <div>
              <div className="text-xs text-white/65">Today&apos;s Order Value</div>
              <div className="mt-0.5 font-display text-2xl font-semibold tabular-nums text-white sm:text-3xl">
                {dailySummary
                  ? `₹${dailySummary.metrics.total_order_value.toLocaleString("en-IN", {
                      maximumFractionDigits: 0,
                    })}`
                  : "₹0"}
              </div>
            </div>
          </div>
        </div>
      </VantaWavesHero>

      <main className="mx-auto w-full max-w-7xl space-y-20 px-6 py-16 sm:space-y-24 sm:px-8 sm:py-20 lg:px-12">
        {/* SECTION 1: Interactive Demo */}
        <ScrollReveal>
          <section className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold uppercase tracking-wider text-[#005588]">
                  See It In Action
                </div>
                <h2 className="font-display text-2xl font-semibold tracking-tight text-[#161816] sm:text-3xl">
                  From a WhatsApp message to a ready bill in seconds
                </h2>
              </div>
              <Link
                href="/desk"
                className="text-sm font-semibold text-[#005588] transition hover:underline"
              >
                Open live Order Desk →
              </Link>
            </div>

            <InteractiveOrderWorkbench />
          </section>
        </ScrollReveal>

        {/* SECTION 2: Simple Everyday Benefits */}
        <ScrollReveal delayMs={50}>
          <section className="space-y-6 border-t border-[#E2DFD7] pt-14">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#005588]">
                Built For Daily Business
              </div>
              <h2 className="font-display text-2xl font-semibold tracking-tight text-[#161816] sm:text-3xl">
                How OrderDesk helps your team every day
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              <div className="rounded-xl border border-[#E2DFD7] bg-white p-6 space-y-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#ECF5F0] text-[#1B4D3E]">
                  <MessageSquareText className="h-5 w-5" />
                </div>
                <h3 className="font-display text-lg font-semibold text-[#161816]">
                  Reads Messages, Voice, Photos &amp; PDFs
                </h3>
                <p className="text-sm leading-relaxed text-[#525651]">
                  Whether a customer sends a quick Hinglish text, a voice note, a handwritten paper
                  slip, or a PDF order sheet, OrderDesk understands it and replies in English +
                  their language.
                </p>
              </div>

              <div className="rounded-xl border border-[#E2DFD7] bg-white p-6 space-y-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#EDF4F8] text-[#005588]">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <h3 className="font-display text-lg font-semibold text-[#161816]">
                  Never Guesses Wrong Products
                </h3>
                <p className="text-sm leading-relaxed text-[#525651]">
                  If a buyer writes &ldquo;atta&rdquo; without a brand or asks for an item not in
                  your catalog, OrderDesk politely asks them to confirm or browse your categories
                  before billing.
                </p>
              </div>

              <div className="rounded-xl border border-[#E2DFD7] bg-white p-6 space-y-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#FAF3E6] text-[#9A5B13]">
                  <Wallet className="h-5 w-5" />
                </div>
                <h3 className="font-display text-lg font-semibold text-[#161816]">
                  Protects Credit &amp; Updates Prices Easily
                </h3>
                <p className="text-sm leading-relaxed text-[#525651]">
                  Automatically holds orders when a buyer crosses their credit limit, lets you edit
                  sell prices anytime in the catalog, and exports clean Tally-ready bills.
                </p>
              </div>
            </div>
          </section>
        </ScrollReveal>

        {/* SECTION 3: Simple Comparison */}
        <ScrollReveal delayMs={80}>
          <section className="space-y-6 border-t border-[#E2DFD7] pt-14">
            <h2 className="font-display text-2xl font-semibold tracking-tight text-[#161816]">
              Why distributors switch from manual entry
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2DFD7] text-xs uppercase tracking-wider text-[#525651]">
                    <th className="pb-3 pr-6 font-medium">Usual Way</th>
                    <th className="pb-3 pr-6 font-medium">Common Problem</th>
                    <th className="pb-3 font-medium">With Kiro OrderDesk</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2DFD7] text-xs sm:text-sm">
                  <tr className="interactive-row">
                    <td className="py-4 pr-6 font-semibold text-[#161816]">
                      Typing orders into Tally / Register
                    </td>
                    <td className="py-4 pr-6 text-[#525651]">
                      Takes hours of staff time and causes missed items or wrong rates
                    </td>
                    <td className="py-4 text-[#161816]">
                      Reads WhatsApp texts, voice notes &amp; slips directly into ready bills
                    </td>
                  </tr>
                  <tr className="interactive-row">
                    <td className="py-4 pr-6 font-semibold text-[#161816]">
                      Basic WhatsApp Menu Bots
                    </td>
                    <td className="py-4 pr-6 text-[#525651]">
                      Buyers hate clicking rigid menus and cannot send photos or voice notes
                    </td>
                    <td className="py-4 text-[#161816]">
                      Buyers order naturally in their own words while you keep full approval control
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </ScrollReveal>

        {/* SECTION 4: Simple Ready-to-Start Strip */}
        <ScrollReveal delayMs={90}>
          <section className="flex flex-col items-start justify-between gap-6 rounded-2xl border border-[#B9D6C9] bg-[#ECF5F0] p-8 sm:flex-row sm:items-center">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B4D3E]">
                <CheckCircle2 className="h-4 w-4" /> Ready in minutes
              </div>
              <h2 className="font-display text-2xl font-semibold text-[#161816]">
                Start taking WhatsApp orders with Kiro OrderDesk
              </h2>
              <p className="text-sm text-[#525651]">
                Link your WhatsApp number, review incoming orders, and approve dispatches with one click.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/desk"
                className="tap-target inline-flex items-center gap-2 rounded-md bg-[#1B4D3E] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#153E32]"
              >
                Open Order Desk <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/settings"
                className="tap-target inline-flex items-center rounded-md border border-[#1B4D3E]/30 bg-white px-5 py-2.5 text-sm font-semibold text-[#1B4D3E] transition hover:bg-[#F7F6F2]"
              >
                Connect WhatsApp
              </Link>
            </div>
          </section>
        </ScrollReveal>
      </main>

      {/* FOOTER */}
      <footer className="w-full border-t border-[#1F2933] bg-[#101418] text-[#9AA5B1]">
        <div className="mx-auto w-full max-w-7xl px-6 py-12 sm:px-8 lg:px-12">
          <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
            <div className="space-y-4 md:col-span-6">
              <div className="flex items-center gap-2.5">
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 28 28"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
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
                <span className="font-display text-base font-semibold text-white">
                  Kiro OrderDesk
                </span>
              </div>
              <p className="max-w-sm text-xs leading-relaxed text-[#9AA5B1]">
                Smart WhatsApp order assistant for Indian wholesale distributors and kirana suppliers.
              </p>
            </div>

            <div className="space-y-3 md:col-span-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-white">
                Workspace
              </div>
              <ul className="space-y-2 text-xs">
                <li>
                  <Link href="/desk" className="transition hover:text-white">
                    Order Desk
                  </Link>
                </li>
                <li>
                  <Link href="/summary" className="transition hover:text-white">
                    Daily Summary
                  </Link>
                </li>
                <li>
                  <Link href="/ledger" className="transition hover:text-white">
                    Catalog &amp; Credit
                  </Link>
                </li>
                <li>
                  <Link href="/settings" className="transition hover:text-white">
                    WhatsApp Connect
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-3 md:col-span-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-white">
                Key Features
              </div>
              <ul className="space-y-2 text-xs text-[#9AA5B1]">
                <li>Text, Voice, Photo &amp; PDF Orders</li>
                <li>Category-wise WhatsApp Catalog</li>
                <li>Credit Limit &amp; Price Controls</li>
                <li>Tally / Excel CSV Export</li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col justify-between gap-4 border-t border-[#1F2933] pt-6 pb-10 text-xs text-[#7B8794] sm:flex-row sm:items-center md:pb-0">
            <span>© 2026 Kiro OrderDesk</span>
            <span>Built for Indian Distributors &amp; Shopkeepers</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
