"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import {
  ArchitectureDiagramBand,
  BenchmarkMatrix,
  InteractiveOrderWorkbench,
  InteractivePipelineStrip,
  VisualSafeguardsGrid,
} from "@/components/LandingShowcase";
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

      {/* HERO: Full-Bleed Vanta Waves */}
      <VantaWavesHero>
        <div className="mx-auto w-full max-w-7xl px-6 py-16 sm:px-8 sm:py-24 lg:px-12">
          <div className="max-w-3xl space-y-6">
            <div className="animate-fade-up inline-flex items-center gap-2.5 text-xs font-medium text-white/85">
              <span
                className={`h-2 w-2 rounded-full ${
                  health?.status === "ok" ? "animate-status-pulse bg-white" : "bg-white/40"
                }`}
              />
              <span>Infer-a-Thon · Superlinked × GeekRoom · Track 1</span>
            </div>

            <h1 className="animate-fade-up-delay-1 font-display text-4xl font-semibold tracking-tight text-white sm:text-5xl lg:text-[3.4rem] lg:leading-[1.06]">
              Autonomous WhatsApp Order Desk for Indian B2B Distributors.
            </h1>

            <p className="animate-fade-up-delay-2 max-w-2xl text-base leading-relaxed text-white/85 sm:text-lg">
              Turns Hinglish texts, Marathi voice notes, handwritten kirana chits, and PDF POs
              into verified, credit-checked transactions — with zero manual retyping.
            </p>

            <div className="animate-fade-up-delay-3 flex flex-wrap items-center gap-6 pt-1">
              <Link
                href="/desk"
                className="tap-target tap-press inline-flex items-center gap-2 rounded-md bg-white px-6 py-3 text-sm font-semibold text-[#003E63] transition hover:bg-white/90"
              >
                Launch Order Desk <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/settings"
                className="text-sm font-medium text-white/85 transition hover:text-white hover:underline"
              >
                Connect WhatsApp
              </Link>
            </div>
          </div>

          {/* Clean Bottom Telemetry Strip */}
          <div className="animate-fade-up-delay-3 mt-14 grid grid-cols-2 gap-6 border-t border-white/15 pt-6 sm:grid-cols-4">
            <div>
              <div className="text-xs text-white/65">Catalog SKUs</div>
              <div className="mt-0.5 font-display text-2xl font-semibold tabular-nums text-white sm:text-3xl">
                {skuCount !== null ? skuCount : "—"}
              </div>
            </div>
            <div>
              <div className="text-xs text-white/65">Buyer Accounts</div>
              <div className="mt-0.5 font-display text-2xl font-semibold tabular-nums text-white sm:text-3xl">
                {customerCount !== null ? customerCount : "—"}
              </div>
            </div>
            <div>
              <div className="text-xs text-white/65">Active Threads</div>
              <div className="mt-0.5 font-display text-2xl font-semibold tabular-nums text-white sm:text-3xl">
                {threadCount !== null ? threadCount : "—"}
              </div>
            </div>
            <div>
              <div className="text-xs text-white/65">
                {dailySummary ? "Today's Volume" : "Database"}
              </div>
              <div className="mt-0.5 font-display text-2xl font-semibold tabular-nums text-white sm:text-3xl">
                {dailySummary
                  ? `₹${dailySummary.metrics.total_order_value.toLocaleString("en-IN", {
                      maximumFractionDigits: 0,
                    })}`
                  : health?.database_backend?.split("+")[0] || "sqlite"}
              </div>
            </div>
          </div>
        </div>
      </VantaWavesHero>

      <ArchitectureDiagramBand />

      <main className="mx-auto w-full max-w-7xl space-y-20 px-6 py-16 sm:space-y-24 sm:px-8 sm:py-20 lg:px-12">
        {/* SECTION 1: Interactive Visual WhatsApp -> Order Verification Workbench */}
        <ScrollReveal>
          <section className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-1.5">
                <div className="font-mono text-xs font-medium uppercase tracking-wider text-[#005588]">
                  Interactive Demo
                </div>
                <h2 className="font-display text-2xl font-semibold tracking-tight text-[#161816] sm:text-3xl">
                  From messy WhatsApp input to approved order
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

        {/* SECTION 2: 6-Case Hackathon Evaluation Matrix */}
        <ScrollReveal delayMs={50}>
          <section className="space-y-6 border-t border-[#E2DFD7] pt-14">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-1.5">
                <div className="font-mono text-xs font-medium uppercase tracking-wider text-[#005588]">
                  Automated Proof · pytest + run_demo_cases.py
                </div>
                <h2 className="font-display text-2xl font-semibold tracking-tight text-[#161816] sm:text-3xl">
                  Six verified edge-case scenarios
                </h2>
              </div>
              <span className="font-mono text-xs text-[#525651]">
                4 formats · 4 languages · 100% deterministic fallback
              </span>
            </div>

            <BenchmarkMatrix />
          </section>
        </ScrollReveal>

        {/* SECTION 3: Interactive 5-Stage Pipeline */}
        <ScrollReveal delayMs={70}>
          <section className="space-y-6 border-t border-[#E2DFD7] pt-14">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="space-y-1">
                <div className="font-mono text-xs font-medium uppercase tracking-wider text-[#005588]">
                  Agentic Architecture
                </div>
                <h2 className="font-display text-2xl font-semibold text-[#161816] sm:text-3xl">
                  Five-stage runtime pipeline
                </h2>
              </div>
              <span className="font-mono text-xs text-[#525651]">
                {health?.sie_configured ? "SIE Serverless" : "SIE + Local Fallback"} ·{" "}
                {health?.gemini_decision_model || "gemini-decision-1"}
              </span>
            </div>

            <InteractivePipelineStrip />
          </section>
        </ScrollReveal>

        {/* SECTION 4: Visual Safeguards Grid */}
        <ScrollReveal delayMs={80}>
          <section className="space-y-6 border-t border-[#E2DFD7] pt-14">
            <div className="space-y-1.5">
              <div className="font-mono text-xs font-medium uppercase tracking-wider text-[#005588]">
                Built-in Guardrails
              </div>
              <h2 className="font-display text-2xl font-semibold tracking-tight text-[#161816] sm:text-3xl">
                Controls for margins, stock, and credit risk
              </h2>
            </div>

            <VisualSafeguardsGrid />
          </section>
        </ScrollReveal>

        {/* SECTION 5: Concise Comparison */}
        <ScrollReveal delayMs={80}>
          <section className="space-y-6 border-t border-[#E2DFD7] pt-14">
            <h2 className="font-display text-2xl font-semibold tracking-tight text-[#161816]">
              Why distributors switch from manual entry
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2DFD7] text-xs uppercase tracking-wider text-[#525651]">
                    <th className="pb-3 pr-6 font-medium">Existing Tool</th>
                    <th className="pb-3 pr-6 font-medium">Limitation</th>
                    <th className="pb-3 font-medium">Kiro OrderDesk</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2DFD7] text-xs sm:text-sm">
                  <tr className="interactive-row">
                    <td className="py-4 pr-6 font-semibold text-[#161816]">
                      Zoho Inventory / TallyPrime
                    </td>
                    <td className="py-4 pr-6 text-[#525651]">
                      Requires manual retyping from WhatsApp
                    </td>
                    <td className="py-4 text-[#161816]">
                      Parses Hinglish, voice notes &amp; chits directly into Tally-ready CSVs
                    </td>
                  </tr>
                  <tr className="interactive-row">
                    <td className="py-4 pr-6 font-semibold text-[#161816]">
                      Interakt / Wati / Bikayi
                    </td>
                    <td className="py-4 pr-6 text-[#525651]">
                      Rigid button menus; no credit or SKU confidence checks
                    </td>
                    <td className="py-4 text-[#161816]">
                      Confidence-gated SKU matching, credit holds &amp; context gating
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </ScrollReveal>
      </main>

      {/* FOOTER: Clean Structured Multi-Column Dark Slate Footer */}
      <footer className="w-full border-t border-[#1F2933] bg-[#101418] text-[#9AA5B1]">
        <div className="mx-auto w-full max-w-7xl px-6 py-14 sm:px-8 lg:px-12">
          <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
            <div className="space-y-4 md:col-span-5">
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
                Multilingual B2B WhatsApp Order Copilot for Indian FMCG distributors. Built for
                Infer-a-Thon (Superlinked × GeekRoom — Track 1).
              </p>
            </div>

            <div className="space-y-3 md:col-span-2">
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
                    WhatsApp Setup
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-3 md:col-span-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-white">
                Core Stack
              </div>
              <ul className="space-y-2 font-mono text-xs text-[#9AA5B1]">
                <li>FastAPI + SQLAlchemy</li>
                <li>NestJS + Baileys</li>
                <li>SIE (Whisper · Qwen3 · GLiNER2)</li>
                <li>Gemini Decision 1 + Flash</li>
              </ul>
            </div>

            <div className="space-y-3 md:col-span-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-white">
                Verification
              </div>
              <ul className="space-y-2 text-xs text-[#9AA5B1]">
                <li>6-case pytest suite</li>
                <li>run_demo_cases.py</li>
                <li>Tally / Excel CSV export</li>
                <li>Safe-mode JID allowlist</li>
              </ul>
            </div>
          </div>

          <div className="mt-12 flex flex-col justify-between gap-4 border-t border-[#1F2933] pt-6 pb-10 text-xs text-[#7B8794] sm:flex-row sm:items-center md:pb-0">
            <span>© 2026 Kiro OrderDesk</span>
            <span>MIT License · Human-in-the-Loop B2B Order Verification</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
