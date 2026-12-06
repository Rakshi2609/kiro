"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, FileText, Image as ImageIcon, MessageSquare, Mic } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { ScrollProgressBar, ScrollReveal } from "@/components/ScrollReveal";
import {
  DailySummary,
  fetchCatalog,
  fetchCustomers,
  fetchDailySummary,
  fetchHealth,
  fetchThreads,
  HealthStatus,
} from "@/lib/api";

const INPUT_FORMATS = [
  {
    id: "text",
    icon: MessageSquare,
    format: "WhatsApp Text",
    languages: "Hinglish, Hindi, Marathi, English",
    sample: "Bhaiya 5 peti Maggi 12 wala box aur 3 packet Tata Salt bhej dena kal subah",
    pipeline:
      "Context Gatekeeper checks open threads -> SIE GLiNER2 + parser extracts items -> SIE Embeddings + Reranker matches MAG-70G-12 and TATA-SALT-1KG -> Stock & credit check -> Hinglish reply vetted by SIE Guard.",
    output: '{"sku_code": "MAG-70G-12", "qty": 5, "confidence": 0.97, "status": "pending_approval"}',
  },
  {
    id: "voice",
    icon: Mic,
    format: "Voice Note (.ogg / .wav)",
    languages: "Marathi, Hindi, Hinglish",
    sample: "Namaskar dada, kal sakali 10 Parle-G family pack ani 4 Fortune telache pouch pathva",
    pipeline:
      "SIE Whisper (/v1/audio/transcriptions) transcribes Marathi audio -> SKU matcher resolves PARLE-G-800G and FORTUNE-OIL-1L -> Drafts confirmation in Marathi -> Waits for approval before sending.",
    output: '{"detected_language": "marathi", "total_amount": 1390, "guard_status": "PASS"}',
  },
  {
    id: "image",
    icon: ImageIcon,
    format: "Handwritten Chit Photo",
    languages: "Mixed Hindi / English slips",
    sample: "Photo of kirana slip: 4 Amul Butter 500g, 6 Surf Excel 1kg, 5 Red Label 250g",
    pipeline:
      "Gemini multimodal extracts line items from the uploaded chit image -> Matches each SKU with confidence bars -> Computes line totals and credit utilization.",
    output: '{"items_matched": 3, "total_amount": 2945, "guard_status": "PASS"}',
  },
  {
    id: "pdf",
    icon: FileText,
    format: "Purchase Order PDF",
    languages: "Structured B2B POs",
    sample: "PO #PO-2026-881: 100 Maggi 48 peti, 50 Fortune 5L jar (Gupta Traders)",
    pipeline:
      "pypdf extracts table rows -> Applies stock partial-fill on MAG-70G-48 -> Detects Rs. 64,200 exceeds Rs. 25,000 available credit -> Sets status held_credit with rupee math explanation.",
    output: '{"status": "held_credit", "available_credit": 25000, "guard_status": "PASS"}',
  },
];

const PIPELINE_STAGES = [
  {
    step: "01",
    name: "WhatsApp Ingestion",
    module: "whatsapp-gateway/",
    detail: "NestJS + Baileys receives 1:1 text, audio, image, and PDF messages using DB-stored session keys.",
  },
  {
    step: "02",
    name: "Context Gatekeeper",
    module: "context_gatekeeper.py",
    detail: "Gemini Decision 1 + topic cosine similarity decides CONTINUE_THREAD vs NEW_CHAT before injecting history.",
  },
  {
    step: "03",
    name: "Extract & Rerank",
    module: "sie_client.py · sku_matcher.py",
    detail: "SIE Whisper, GLiNER2, Qwen3-Embedding, and Qwen3-Reranker match messy phrases or flag ambiguity.",
  },
  {
    step: "04",
    name: "Rules & Guard",
    module: "order_agent.py",
    detail: "Checks live inventory and buyer credit limits, drafts a buyer-language reply, and verifies with SIE Guard.",
  },
  {
    step: "05",
    name: "Human Approval",
    module: "Order Desk (/desk)",
    detail: "Distributor reviews JSON and confidence scores, approves once, and dispatches the WhatsApp confirmation.",
  },
];

const TECH_SPECS = [
  {
    name: "DB-Backed Baileys Auth",
    file: "db-auth-state.ts",
    desc: "Stores Signal credentials via BufferJSON in whatsapp_auth_sessions; supports QR code and 8-digit pairing codes.",
  },
  {
    name: "No-Guessing Ambiguity Threshold",
    file: "sku_matcher.py",
    desc: "Flags items when confidence < 0.58 or top-2 category scores differ by < 0.06 so vague requests ask instead of guessing.",
  },
  {
    name: "Live Stock & Credit Ledger",
    file: "order_agent.py",
    desc: "Deducts SKU stock_qty and updates customer outstanding_balance only when a pending order is explicitly approved.",
  },
  {
    name: "Safe Mode Allowlist",
    file: "whatsapp.service.ts",
    desc: "Restricts live WhatsApp ingestion and replies to configured WHATSAPP_ALLOWED_JIDS while testing.",
  },
  {
    name: "Dual Postgres + SQLite Store",
    file: "db/database.py",
    desc: "Runs on PostgreSQL + pgvector via Docker Compose or zero-config SQLite + cosine vectors locally.",
  },
  {
    name: "6-Case Automated Verification",
    file: "tests/test_order_agent.py",
    desc: "Pytest suite and CLI runner verifying all 4 formats, ambiguity handling, credit holds, context gating, and SIE Guard.",
  },
];

export default function LandingPage() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [skuCount, setSkuCount] = useState<number | null>(null);
  const [customerCount, setCustomerCount] = useState<number | null>(null);
  const [threadCount, setThreadCount] = useState<number | null>(null);
  const [dailySummary, setDailySummary] = useState<DailySummary | null>(null);
  const [activeFormatId, setActiveFormatId] = useState<string>("text");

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

  const activeFormat =
    INPUT_FORMATS.find((f) => f.id === activeFormatId) || INPUT_FORMATS[0];

  return (
    <div className="min-h-dvh bg-[#f6f6f4] pb-24 text-[#141413] md:pb-12">
      <ScrollProgressBar />
      <AppHeader health={health} />

      <main className="mx-auto w-full max-w-[1680px] space-y-10 px-4 py-6 sm:space-y-14 sm:px-6 sm:py-10 lg:px-10">
        {/* HERO: Asymmetric Left-Aligned Split */}
        <section className="grid grid-cols-1 gap-8 border-b border-zinc-200 pb-10 lg:grid-cols-12 lg:items-start">
          <div className="min-w-0 space-y-5 text-left lg:col-span-7">
            <h1 className="fluid-h1 max-w-3xl font-bold text-[#141413]">
              Turn messy WhatsApp orders into verified B2B transactions without retyping.
            </h1>

            <p className="max-w-2xl text-sm leading-relaxed text-zinc-700 sm:text-base">
              Built for Indian FMCG distributors receiving Hinglish texts, Marathi and Hindi voice
              notes, handwritten chit photos, and PDF purchase orders. Powered by Superlinked
              Inference Engine (SIE), Gemini Decision 1, and an open-source NestJS Baileys gateway.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/desk"
                className="tap-target tap-press inline-flex items-center gap-2 rounded-md bg-[#1f6f4a] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#195a3c]"
              >
                Open Order Desk <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/summary"
                className="tap-target tap-press inline-flex items-center rounded-md border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-900 hover:bg-zinc-100"
              >
                Daily Summary
              </Link>
              <Link
                href="/settings"
                className="tap-target tap-press inline-flex items-center rounded-md border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-900 hover:bg-zinc-100"
              >
                Connect WhatsApp
              </Link>
              <Link
                href="/ledger"
                className="tap-target tap-press inline-flex items-center rounded-md border border-zinc-300 bg-white px-4 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
              >
                Catalog & Credit
              </Link>
            </div>
          </div>

          {/* Live System Telemetry Card (Real API State Only) */}
          <div className="min-w-0 rounded-lg border border-zinc-200 bg-white p-5 text-left lg:col-span-5">
            <div className="flex items-center justify-between border-b border-zinc-200 pb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-700">
                Live Environment State
              </span>
              <span
                className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                  health?.status === "ok"
                    ? "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]"
                    : "border-zinc-300 bg-zinc-100 text-zinc-700"
                }`}
              >
                {health?.status === "ok" ? "Backend Online" : "Offline / Starting"}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2">
              <div className="rounded border border-zinc-200 bg-zinc-50 p-3">
                <div className="text-[11px] text-zinc-500">Catalog SKUs</div>
                <div className="mt-1 text-xl font-bold text-zinc-900">
                  {skuCount !== null ? skuCount : "—"}
                </div>
              </div>
              <div className="rounded border border-zinc-200 bg-zinc-50 p-3">
                <div className="text-[11px] text-zinc-500">Buyer Accounts</div>
                <div className="mt-1 text-xl font-bold text-zinc-900">
                  {customerCount !== null ? customerCount : "—"}
                </div>
              </div>
              <div className="rounded border border-zinc-200 bg-zinc-50 p-3">
                <div className="text-[11px] text-zinc-500">Stored Threads</div>
                <div className="mt-1 text-xl font-bold text-zinc-900">
                  {threadCount !== null ? threadCount : "—"}
                </div>
              </div>
              <div className="rounded border border-zinc-200 bg-zinc-50 p-3">
                <div className="text-[11px] text-zinc-500">WhatsApp Gateway</div>
                <div className="mt-1 text-sm font-bold uppercase text-zinc-900">
                  {health?.whatsapp_gateway?.status || "offline"}
                </div>
              </div>
            </div>

            <dl className="mt-4 space-y-2 border-t border-zinc-200 pt-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500">Inference Engine</dt>
                <dd className="font-mono font-semibold text-zinc-900">
                  {health?.sie_configured ? "SIE Serverless (Live)" : "SIE + Local Fallback"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500">Context Gatekeeper</dt>
                <dd className="font-mono font-semibold text-zinc-900">
                  {health?.gemini_decision_model || "gemini-decision-1"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500">Database Backend</dt>
                <dd className="font-mono font-semibold text-zinc-900">
                  {health?.database_backend || "sqlite+local_vector"}
                </dd>
              </div>
            </dl>

            {dailySummary && (
              <div className="mt-4 flex items-center justify-between gap-3 rounded border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-xs">
                <div>
                  <div className="font-semibold text-zinc-900">
                    Today: {dailySummary.metrics.inbound_messages} inbound ·{" "}
                    ₹{dailySummary.metrics.total_order_value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {dailySummary.metrics.pending_approval_count} pending ·{" "}
                    {dailySummary.metrics.held_credit_count} credit holds
                  </div>
                </div>
                <Link
                  href="/summary"
                  className="shrink-0 font-semibold text-[#1f6f4a] hover:underline"
                >
                  Summary →
                </Link>
              </div>
            )}
          </div>
        </section>

        {/* SECTION 2: Interactive 4-Format Input Explorer */}
        <ScrollReveal>
          <section className="space-y-5 text-left">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="fluid-h2 font-bold text-zinc-900">
                  Four input formats across four languages
                </h2>
                <p className="mt-1 max-w-2xl text-sm text-zinc-600">
                  Select an input format to inspect the actual sample fixture, pipeline path, and
                  structured JSON emitted by the backend.
                </p>
              </div>
              <Link
                href="/desk"
                className="tap-target inline-flex items-center text-xs font-semibold text-zinc-900 underline"
              >
                Run all 6 cases in Order Desk
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Format Selector List (tappable on touch, clickable on desktop) */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:col-span-5 lg:grid-cols-1">
                {INPUT_FORMATS.map((item) => {
                  const Icon = item.icon;
                  const active = item.id === activeFormat.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveFormatId(item.id)}
                      className={`tap-target tap-press flex w-full items-center justify-between gap-3 rounded-lg border p-3.5 text-left transition ${
                        active
                          ? "border-zinc-900 bg-white"
                          : "border-zinc-200 bg-zinc-50 hover:bg-white"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded border ${
                            active
                              ? "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]"
                              : "border-zinc-200 bg-white text-zinc-700"
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-zinc-900">
                            {item.format}
                          </div>
                          <div className="truncate text-xs text-zinc-500">{item.languages}</div>
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-zinc-500">
                        {active ? "Selected" : "Inspect"}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Detail Panel for Selected Format */}
              <div className="min-w-0 rounded-lg border border-zinc-200 bg-white p-5 space-y-4 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-3">
                  <span className="text-sm font-bold text-zinc-900">{activeFormat.format}</span>
                  <span className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-medium text-zinc-700">
                    {activeFormat.languages}
                  </span>
                </div>

                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Incoming Buyer Payload
                  </div>
                  <p className="mt-1.5 rounded border border-zinc-200 bg-zinc-50 p-3 font-mono text-xs leading-relaxed text-zinc-800 break-words">
                    {activeFormat.sample}
                  </p>
                </div>

                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Execution Path
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-700">
                    {activeFormat.pipeline}
                  </p>
                </div>

                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Structured Output Sample
                  </div>
                  <pre className="mt-1.5 overflow-x-auto rounded border border-zinc-200 bg-zinc-50 p-3 font-mono text-[11px] text-zinc-800">
                    {activeFormat.output}
                  </pre>
                </div>
              </div>
            </div>
          </section>
        </ScrollReveal>

        {/* SECTION 3: Flagship Engineering Differentiators + Spec List */}
        <ScrollReveal delayMs={40}>
          <section className="space-y-6 text-left">
            <h2 className="fluid-h2 font-bold text-zinc-900">
              How decisions, context, and safety are enforced
            </h2>

            {/* Two Flagship Cards (Asymmetric Emphasis) */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-zinc-200 bg-white p-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-zinc-900">
                    1. Context Gatekeeper Agent
                  </h3>
                  <code className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] text-zinc-700">
                    gemini-decision-1
                  </code>
                </div>
                <p className="text-xs leading-relaxed text-zinc-700 sm:text-sm">
                  Before parsing items, a dedicated gatekeeper inspects open thread summaries and
                  topic embedding similarity to decide{" "}
                  <code className="font-mono text-zinc-900">CONTINUE_THREAD</code> (for follow-ups
                  like &ldquo;Ok make it 2 boxes only&rdquo;) vs{" "}
                  <code className="font-mono text-zinc-900">NEW_CHAT</code> (preventing stale order
                  leakage into a fresh order).
                </p>
              </div>

              <div className="rounded-lg border border-zinc-200 bg-white p-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-zinc-900">
                    2. SIE Retrieval, Reranking & Guardrails
                  </h3>
                  <code className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] text-zinc-700">
                    sie-sdk
                  </code>
                </div>
                <p className="text-xs leading-relaxed text-zinc-700 sm:text-sm">
                  Uses SIE Whisper for voice transcription,{" "}
                  <code className="font-mono text-zinc-900">Qwen3-Embedding-4B</code> +{" "}
                  <code className="font-mono text-zinc-900">Qwen3-Reranker-0.6B</code> for SKU
                  confidence scoring, <code className="font-mono text-zinc-900">GLiNER2</code> for
                  entity extraction, and <code className="font-mono text-zinc-900">Qwen3Guard</code>{" "}
                  to verify every outgoing WhatsApp reply before human approval.
                </p>
              </div>
            </div>

            {/* Supporting Capabilities as Clean 2-Col Specification Table */}
            <div className="rounded-lg border border-zinc-200 bg-white divide-y divide-zinc-200 md:grid md:grid-cols-2 md:divide-y-0">
              {TECH_SPECS.map((spec, idx) => (
                <div
                  key={spec.name}
                  className={`p-4 space-y-1 ${
                    idx % 2 === 0 ? "md:border-r md:border-zinc-200" : ""
                  } ${idx < TECH_SPECS.length - 2 ? "md:border-b md:border-zinc-200" : ""}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-zinc-900">{spec.name}</span>
                    <code className="text-[10px] text-zinc-500">{spec.file}</code>
                  </div>
                  <p className="text-xs leading-relaxed text-zinc-600">{spec.desc}</p>
                </div>
              ))}
            </div>
          </section>
        </ScrollReveal>

        {/* SECTION 4: 5-Stage Pipeline */}
        <ScrollReveal delayMs={60}>
          <section className="rounded-lg border border-zinc-200 bg-white p-5 space-y-4 text-left">
            <div>
              <h2 className="text-base font-bold text-zinc-900 sm:text-lg">
                Five-stage runtime pipeline
              </h2>
              <p className="mt-1 text-xs text-zinc-600">
                Every stage writes provider name, latency in milliseconds, and payload to{" "}
                <code>agent_traces</code>.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
              {PIPELINE_STAGES.map((st) => (
                <div
                  key={st.step}
                  className="rounded border border-zinc-200 bg-zinc-50 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#1f6f4a]">{st.step}</span>
                    <span className="truncate font-mono text-[10px] text-zinc-500">
                      {st.module}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-zinc-900">{st.name}</div>
                  <p className="text-xs leading-relaxed text-zinc-600">{st.detail}</p>
                </div>
              ))}
            </div>
          </section>
        </ScrollReveal>

        {/* SECTION 5: Competitive Comparison (Mobile Cards + Desktop Table) */}
        <ScrollReveal delayMs={80}>
          <section className="rounded-lg border border-zinc-200 bg-white overflow-hidden text-left">
            <div className="border-b border-zinc-200 px-5 py-4">
              <h2 className="text-base font-bold text-zinc-900">
                What already exists vs. what Kiro OrderDesk handles
              </h2>
            </div>

            {/* Mobile stacked view (< sm) */}
            <div className="divide-y divide-zinc-200 sm:hidden">
              <div className="p-4 space-y-1.5 text-xs">
                <div className="font-bold text-zinc-900">Zoho Inventory / TallyPrime</div>
                <div className="text-zinc-500">
                  Handles: Clean structured invoices, GST ledger, stock accounting.
                </div>
                <div className="text-zinc-800">
                  Gap closed: Parses Hinglish texts, Marathi voice notes, and chit photos with zero
                  manual retyping.
                </div>
              </div>
              <div className="p-4 space-y-1.5 text-xs">
                <div className="font-bold text-zinc-900">Interakt / Wati / Bikayi</div>
                <div className="text-zinc-500">
                  Handles: Template broadcasts and rigid button-menu catalogues.
                </div>
                <div className="text-zinc-800">
                  Gap closed: Confidence-scored SKU matching, no-guess clarification, credit-limit
                  holds, context gating, and SIE Guard.
                </div>
              </div>
            </div>

            {/* Tablet/Desktop table (>= sm) */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500">
                  <tr>
                    <th className="px-5 py-3">Existing Product</th>
                    <th className="px-5 py-3">What It Handles</th>
                    <th className="px-5 py-3">What Kiro OrderDesk Handles Instead</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  <tr>
                    <td className="px-5 py-3.5 font-semibold text-zinc-900">
                      Zoho Inventory / TallyPrime
                    </td>
                    <td className="px-5 py-3.5 text-zinc-600">
                      Clean structured invoices, GST ledger, stock accounting
                    </td>
                    <td className="px-5 py-3.5 text-zinc-800">
                      Parses Hinglish text, Marathi voice notes, and handwritten chit photos into
                      structured JSON without retyping
                    </td>
                  </tr>
                  <tr>
                    <td className="px-5 py-3.5 font-semibold text-zinc-900">
                      Interakt / Wati / Bikayi
                    </td>
                    <td className="px-5 py-3.5 text-zinc-600">
                      Template broadcasts and rigid button-menu catalogues
                    </td>
                    <td className="px-5 py-3.5 text-zinc-800">
                      Confidence-scored SKU matching, no-guess clarification, credit-limit holds,
                      context gating, and SIE Guard
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </ScrollReveal>
      </main>
    </div>
  );
}
