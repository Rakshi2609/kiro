"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  CheckCheck,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Lock,
  Mic,
  ShieldCheck,
} from "lucide-react";

const HERO_TRACES = [
  {
    badge: "CASE 01 · HINGLISH TEXT",
    input: '"5 peti Maggi 12 wala box aur 3 Tata Salt bhej dena"',
    stages: [
      { label: "Context Gatekeeper", value: "NEW_CHAT", meta: "gemini-decision-1" },
      { label: "SIE Reranker", value: "MAG-70G-12 (97%)", meta: "Qwen3-Reranker" },
      { label: "SIE Guard & Credit", value: "PASS · ₹924", meta: "Qwen3Guard" },
    ],
  },
  {
    badge: "CASE 02 · MARATHI VOICE",
    input: '"Namaskar dada, 10 Parle-G family pack ani 4 Fortune tel"',
    stages: [
      { label: "SIE Whisper", value: "Marathi → Text", meta: "whisper-v3-turbo" },
      { label: "SKU Resolution", value: "PARLE-G-800G (95%)", meta: "Qwen3-Embed" },
      { label: "Draft Reply", value: "Marathi · PASS", meta: "Qwen3Guard" },
    ],
  },
  {
    badge: "CASE 05 · PDF PO CREDIT HOLD",
    input: '"PO #PO-2026-881: 100 Maggi 48 peti, 50 Fortune 5L"',
    stages: [
      { label: "PDF Table Extract", value: "2 Line Items", meta: "pypdf" },
      { label: "Credit Check", value: "₹64,200 > ₹25,000", meta: "Rule Engine" },
      { label: "Order Status", value: "HELD_CREDIT", meta: "Owner Review" },
    ],
  },
];

export function HeroLiveTraceCard() {
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setIdx((prev) => (prev + 1) % HERO_TRACES.length);
    }, 4200);
    return () => clearInterval(timer);
  }, []);

  const trace = HERO_TRACES[idx];

  return (
    <div className="rounded-xl border border-white/20 bg-[#0A1926]/85 p-5 text-left backdrop-blur-sm">
      <div className="flex items-center justify-between border-b border-white/15 pb-3">
        <span className="font-mono text-[11px] font-semibold tracking-wider text-white/80">
          {trace.badge}
        </span>
        <div className="flex items-center gap-1.5">
          {HERO_TRACES.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Show trace ${i + 1}`}
              onClick={() => setIdx(i)}
              className={`h-1.5 rounded-full transition-all ${
                i === idx ? "w-5 bg-white" : "w-1.5 bg-white/30 hover:bg-white/60"
              }`}
            />
          ))}
        </div>
      </div>

      <div key={trace.badge} className="animate-fade-up mt-4 space-y-4">
        <div className="rounded-md border border-white/10 bg-white/5 px-3.5 py-2.5 font-mono text-xs text-white/95">
          {trace.input}
        </div>

        <div className="space-y-2.5">
          {trace.stages.map((st, sIdx) => (
            <div
              key={st.label}
              className="flex items-center justify-between gap-3 rounded-md border border-white/10 bg-white/[0.04] px-3 py-2"
            >
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-[10px] text-white/50">0{sIdx + 1}</span>
                <span className="text-xs font-medium text-white/85">{st.label}</span>
              </div>
              <div className="text-right">
                <div className="font-mono text-xs font-semibold text-white">{st.value}</div>
                <div className="font-mono text-[10px] text-white/55">{st.meta}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const BENCHMARK_CASES = [
  {
    id: "01",
    title: "Hinglish WhatsApp Text",
    input: "5 peti Maggi 12 wala + 3 Tata Salt",
    outcome: "Matched 97% · Pending Approval",
    tone: "ok",
  },
  {
    id: "02",
    title: "Marathi Voice Note",
    input: ".wav audio transcribed via Whisper",
    outcome: "Marathi Reply · SIE Guard PASS",
    tone: "ok",
  },
  {
    id: "03",
    title: "Handwritten Chit Photo",
    input: "EXIF-normalized kirana slip",
    outcome: "3 SKUs Extracted · ₹2,945",
    tone: "ok",
  },
  {
    id: "04",
    title: "Ambiguous Request",
    input: '"Maggi aur tel bhej dena"',
    outcome: "Confidence < 58% · Asks Buyer",
    tone: "warn",
  },
  {
    id: "05",
    title: "PDF PO Credit Limit",
    input: "₹64,200 PO vs ₹25,000 limit",
    outcome: "Status: HELD_CREDIT",
    tone: "warn",
  },
  {
    id: "06",
    title: "Context Gatekeeper",
    input: '"Ok make it 2 boxes only"',
    outcome: "CONTINUE_THREAD vs NEW_CHAT",
    tone: "info",
  },
];

export function ArchitectureDiagramBand() {
  return (
    <section className="w-full border-b border-[#E2DFD7] bg-[#EFECE4]">
      <div className="mx-auto w-full max-w-7xl px-6 py-12 sm:px-8 sm:py-14 lg:px-12">
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-4">
            <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#005588]">
              System Flow
            </div>
            <h2 className="font-display text-2xl font-semibold tracking-tight text-[#161816]">
              Three services, one verified order loop
            </h2>
            <p className="text-sm leading-relaxed text-[#525651]">
              WhatsApp Web ingestion, AI extraction &amp; credit rules, and human-in-the-loop
              dispatch running in lockstep.
            </p>
          </div>

          <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-3 lg:col-span-8">
            <div className="flex flex-col justify-between rounded-lg bg-[#161816] p-5 text-white">
              <div className="font-mono text-[11px] text-white/60">01 · GATEWAY</div>
              <div className="mt-3 space-y-1">
                <div className="font-display text-base font-semibold">whatsapp-gateway/</div>
                <div className="text-xs text-white/75">
                  NestJS + Baileys 1:1 WebSocket, QR / 8-digit pairing, DB auth state
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-lg bg-[#005588] p-5 text-white">
              <div className="font-mono text-[11px] text-white/70">02 · AI &amp; LEDGER</div>
              <div className="mt-3 space-y-1">
                <div className="font-display text-base font-semibold">backend/</div>
                <div className="text-xs text-white/80">
                  FastAPI, SIE (Whisper · Qwen3 · GLiNER2), Gemini Decision 1, Stock &amp; Credit
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-[#D4CFC4] bg-white p-5 text-[#161816]">
              <div className="font-mono text-[11px] text-[#005588]">03 · OPERATOR UI</div>
              <div className="mt-3 space-y-1">
                <div className="font-display text-base font-semibold">frontend/</div>
                <div className="text-xs text-[#525651]">
                  Next.js Order Desk, Daily Summary, Credit &amp; Restock Ledger, Tally CSV
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function BenchmarkMatrix() {
  return (
    <div className="divide-y divide-[#E2DFD7] border-y border-[#E2DFD7]">
      {BENCHMARK_CASES.map((c) => (
        <div
          key={c.id}
          className="interactive-row grid grid-cols-1 items-center gap-3 py-4 sm:grid-cols-12 sm:gap-6"
        >
          <div className="flex items-center gap-3 sm:col-span-4">
            <span className="font-mono text-xs font-bold text-[#005588]">{c.id}</span>
            <span className="font-display text-base font-semibold text-[#161816]">{c.title}</span>
          </div>
          <div className="font-mono text-xs text-[#525651] sm:col-span-4">{c.input}</div>
          <div className="flex items-center justify-between gap-3 sm:col-span-4 sm:justify-end">
            <span className="font-mono text-xs font-medium text-[#161816]">{c.outcome}</span>
            <span
              className={`shrink-0 rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                c.tone === "ok"
                  ? "bg-[#ECF5F0] text-[#1B4D3E]"
                  : c.tone === "warn"
                  ? "bg-[#FAF3E6] text-[#9A5B13]"
                  : "bg-[#EDF5FA] text-[#005588]"
              }`}
            >
              PASS
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

interface FormatScenario {
  id: "text" | "voice" | "image" | "pdf";
  label: string;
  buyer: string;
  time: string;
  language: string;
  message: string;
  items: { sku: string; name: string; qty: string; confidence: number; amount: string }[];
  total: string;
  creditUsedPct: number;
  status: "pending_approval" | "held_credit";
  replyDraft: string;
}

const SCENARIOS: FormatScenario[] = [
  {
    id: "text",
    label: "Hinglish Text",
    buyer: "Sharma Kirana Store",
    time: "10:14 AM",
    language: "Hinglish",
    message: "Bhaiya 5 peti Maggi 12 wala box aur 3 packet Tata Salt bhej dena kal subah",
    items: [
      { sku: "MAG-70G-12", name: "Maggi Noodles 70g (12-pack)", qty: "5 peti", confidence: 97, amount: "₹840" },
      { sku: "TATA-SALT-1KG", name: "Tata Salt 1kg Pack", qty: "3 pkt", confidence: 94, amount: "₹84" },
    ],
    total: "₹924",
    creditUsedPct: 38,
    status: "pending_approval",
    replyDraft: "Ji bhaiya, 5 peti Maggi 12-pack aur 3 Tata Salt kal subah dispatch ho jayega. Total: ₹924.",
  },
  {
    id: "voice",
    label: "Marathi Voice",
    buyer: "Patil Supermart",
    time: "10:28 AM",
    language: "Marathi",
    message: "Namaskar dada, kal sakali 10 Parle-G family pack ani 4 Fortune telache pouch pathva",
    items: [
      { sku: "PARLE-G-800G", name: "Parle-G Family Pack 800g", qty: "10 pkt", confidence: 95, amount: "₹850" },
      { sku: "FORTUNE-OIL-1L", name: "Fortune Sunflower Oil 1L", qty: "4 pouch", confidence: 92, amount: "₹540" },
    ],
    total: "₹1,390",
    creditUsedPct: 45,
    status: "pending_approval",
    replyDraft: "Namaskar! 10 Parle-G Family Pack ani 4 Fortune 1L udya sakali pathavto. Total: ₹1,390.",
  },
  {
    id: "image",
    label: "Chit Photo",
    buyer: "Mahalaxmi Traders",
    time: "11:05 AM",
    language: "Handwritten Slip",
    message: "4 Amul Butter 500g · 6 Surf Excel 1kg · 5 Red Label 250g",
    items: [
      { sku: "AMUL-BUTTER-500", name: "Amul Butter 500g", qty: "4 pcs", confidence: 91, amount: "₹1,140" },
      { sku: "SURF-1KG", name: "Surf Excel Quick Wash 1kg", qty: "6 pcs", confidence: 89, amount: "₹1,180" },
      { sku: "RED-LABEL-250", name: "Brooke Bond Red Label 250g", qty: "5 pcs", confidence: 93, amount: "₹625" },
    ],
    total: "₹2,945",
    creditUsedPct: 62,
    status: "pending_approval",
    replyDraft: "Chit received! 4 Amul Butter, 6 Surf Excel 1kg & 5 Red Label 250g confirmed. Total: ₹2,945.",
  },
  {
    id: "pdf",
    label: "PO PDF",
    buyer: "Gupta Traders",
    time: "11:42 AM",
    language: "B2B Purchase Order",
    message: "PO #PO-2026-881 — 100 Maggi 48 peti, 50 Fortune 5L jar",
    items: [
      { sku: "MAG-70G-48", name: "Maggi 70g Carton (48-pack)", qty: "100 peti", confidence: 98, amount: "₹31,200" },
      { sku: "FORTUNE-5L", name: "Fortune Oil 5L Jar", qty: "50 jars", confidence: 96, amount: "₹33,000" },
    ],
    total: "₹64,200",
    creditUsedPct: 100,
    status: "held_credit",
    replyDraft: "PO #PO-2026-881 received (₹64,200). Available credit is ₹25,000 — held for accounts review.",
  },
];

export function InteractiveOrderWorkbench() {
  const [selectedId, setSelectedId] = useState<FormatScenario["id"]>("text");
  const [simulatedApproved, setSimulatedApproved] = useState<Record<string, boolean>>({});

  const scenario = SCENARIOS.find((s) => s.id === selectedId) || SCENARIOS[0];
  const isApproved = !!simulatedApproved[scenario.id];

  return (
    <div className="space-y-6">
      {/* Format Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2DFD7] pb-4">
        <div className="flex flex-wrap gap-2">
          {SCENARIOS.map((item) => {
            const active = item.id === scenario.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`tap-target tap-press rounded-md px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                  active
                    ? "bg-[#005588] text-white"
                    : "bg-[#EFECE4] text-[#525651] hover:bg-[#E5E1D6] hover:text-[#161816]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <span className="font-mono text-xs text-[#525651]">
          Interactive Preview · Click Approve to test
        </span>
      </div>

      {/* Visual Split: Left = WhatsApp Buyer View, Right = OrderDesk Verification Card */}
      <div
        key={scenario.id}
        className="animate-fade-up grid grid-cols-1 gap-6 lg:grid-cols-12"
      >
        {/* LEFT: WhatsApp Chat Graphic */}
        <div className="flex flex-col justify-between overflow-hidden rounded-xl border border-[#D8D3C8] bg-[#ECE7DD] lg:col-span-5">
          {/* Mock WhatsApp Header */}
          <div className="flex items-center justify-between bg-[#1B4D3E] px-4 py-3 text-white">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 font-display text-xs font-bold">
                {scenario.buyer.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="text-sm font-semibold leading-tight">{scenario.buyer}</div>
                <div className="text-[11px] text-white/75">{scenario.language}</div>
              </div>
            </div>
            <span className="rounded bg-white/15 px-2 py-0.5 font-mono text-[10px]">
              Baileys 1:1
            </span>
          </div>

          {/* Chat Thread */}
          <div className="flex-1 space-y-4 p-4 sm:p-5">
            {/* Inbound Bubble */}
            <div className="max-w-[88%] space-y-2 rounded-lg rounded-tl-none border border-[#DED9CE] bg-white p-3.5 text-sm text-[#161816]">
              {scenario.id === "voice" && (
                <div className="flex items-center gap-2.5 rounded bg-[#F7F6F2] px-3 py-2">
                  <Mic className="h-4 w-4 shrink-0 text-[#005588]" />
                  <div className="flex flex-1 items-center gap-1">
                    {[40, 75, 55, 90, 65, 85, 45, 70, 95, 60, 50, 80, 40, 65].map((h, idx) => (
                      <span
                        key={idx}
                        className="w-1 rounded-full bg-[#005588]"
                        style={{ height: `${Math.round(h * 0.22)}px` }}
                      />
                    ))}
                  </div>
                  <span className="font-mono text-[10px] text-[#525651]">0:09</span>
                </div>
              )}

              {scenario.id === "image" && (
                <div className="flex items-center gap-3 rounded border border-dashed border-[#C8C3B8] bg-[#F7F6F2] p-2.5">
                  <ImageIcon className="h-5 w-5 shrink-0 text-[#005588]" />
                  <div className="text-xs text-[#525651]">
                    <div className="font-semibold text-[#161816]">kirana_chit_04.jpg</div>
                    <div>EXIF normalized · Gemini Vision</div>
                  </div>
                </div>
              )}

              {scenario.id === "pdf" && (
                <div className="flex items-center gap-3 rounded border border-[#E2DFD7] bg-[#F7F6F2] p-2.5">
                  <FileText className="h-5 w-5 shrink-0 text-[#005588]" />
                  <div className="text-xs text-[#525651]">
                    <div className="font-semibold text-[#161816]">PO-2026-881.pdf</div>
                    <div>2 line items · pypdf table extract</div>
                  </div>
                </div>
              )}

              <p className="text-xs leading-relaxed sm:text-sm">{scenario.message}</p>
              <div className="text-right font-mono text-[10px] text-[#525651]">
                {scenario.time}
              </div>
            </div>

            {/* Outbound Reply Preview (animates when approved) */}
            <div
              className={`ml-auto max-w-[88%] rounded-lg rounded-tr-none border p-3.5 text-xs transition-all duration-300 sm:text-sm ${
                isApproved
                  ? "border-[#B9D6C9] bg-[#DCF2E6] text-[#161816]"
                  : "border-dashed border-[#C8C3B8] bg-white/60 text-[#525651]"
              }`}
            >
              <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider">
                <span>{isApproved ? "Dispatched via WhatsApp" : "SIE Guard Draft Reply"}</span>
                <ShieldCheck className="h-3.5 w-3.5 text-[#1B4D3E]" />
              </div>
              <p className="leading-relaxed">{scenario.replyDraft}</p>
              <div className="mt-1 flex items-center justify-end gap-1 font-mono text-[10px]">
                <span>{isApproved ? "Sent" : "Waiting approval"}</span>
                {isApproved && <CheckCheck className="h-3.5 w-3.5 text-[#005588]" />}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT: Extracted Order Verification Card */}
        <div className="flex flex-col justify-between rounded-xl border border-[#E2DFD7] bg-white p-5 sm:p-6 lg:col-span-7">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DFD7] pb-4">
              <div>
                <div className="font-mono text-[11px] uppercase tracking-wider text-[#525651]">
                  Extracted Order Payload
                </div>
                <div className="font-display text-lg font-semibold text-[#161816]">
                  {scenario.buyer}
                </div>
              </div>

              <span
                className={`rounded border px-2.5 py-1 font-mono text-[11px] font-semibold ${
                  isApproved
                    ? "border-[#B9D6C9] bg-[#ECF5F0] text-[#1B4D3E]"
                    : scenario.status === "held_credit"
                    ? "border-[#E6C999] bg-[#FAF3E6] text-[#9A5B13]"
                    : "border-[#B8D4E6] bg-[#EDF5FA] text-[#005588]"
                }`}
              >
                {isApproved ? "APPROVED & SENT" : scenario.status.toUpperCase()}
              </span>
            </div>

            {/* Matched SKU Rows with Confidence Bars */}
            <div className="space-y-3">
              {scenario.items.map((item) => (
                <div
                  key={item.sku}
                  className="flex flex-col gap-2 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#005588]">
                        {item.sku}
                      </span>
                      <span className="text-xs font-semibold text-[#161816]">{item.qty}</span>
                    </div>
                    <div className="text-xs text-[#525651]">{item.name}</div>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="w-24 space-y-1">
                      <div className="flex justify-between font-mono text-[10px] text-[#525651]">
                        <span>Match</span>
                        <span>{item.confidence}%</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2DFD7]">
                        <div
                          className="h-full rounded-full bg-[#1B4D3E] transition-all duration-500"
                          style={{ width: `${item.confidence}%` }}
                        />
                      </div>
                    </div>
                    <div className="w-16 text-right font-mono text-sm font-semibold tabular-nums text-[#161816]">
                      {item.amount}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Credit Utilization Bar */}
            <div className="space-y-1.5 rounded-lg border border-[#E2DFD7] p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#525651]">Buyer Credit Utilization</span>
                <span className="font-mono font-semibold tabular-nums text-[#161816]">
                  {scenario.creditUsedPct}% {scenario.creditUsedPct >= 100 ? "(Limit Exceeded)" : ""}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFECE4]">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    scenario.creditUsedPct >= 100 ? "bg-[#9A5B13]" : "bg-[#005588]"
                  }`}
                  style={{ width: `${scenario.creditUsedPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Bottom Action Bar */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[#E2DFD7] pt-4">
            <div>
              <span className="text-xs text-[#525651]">Order Total</span>
              <div className="font-display text-2xl font-semibold tabular-nums text-[#161816]">
                {scenario.total}
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                setSimulatedApproved((prev) => ({ ...prev, [scenario.id]: !prev[scenario.id] }))
              }
              className={`tap-target tap-press inline-flex items-center gap-2 rounded-md px-5 py-2.5 text-sm font-semibold transition ${
                isApproved
                  ? "border border-[#B9D6C9] bg-[#ECF5F0] text-[#1B4D3E]"
                  : scenario.status === "held_credit"
                  ? "border border-[#E6C999] bg-[#FAF3E6] text-[#9A5B13]"
                  : "bg-[#1B4D3E] text-white hover:bg-[#143B2F]"
              }`}
            >
              {isApproved ? (
                <>
                  <Check className="h-4 w-4" /> Approved (Click to Reset)
                </>
              ) : scenario.status === "held_credit" ? (
                <>
                  <Lock className="h-4 w-4" /> Override &amp; Approve
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" /> Simulate Approve &amp; Send
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const PIPELINE_NODES = [
  {
    step: "01",
    title: "Baileys Gateway",
    metric: "QR / 8-digit code",
    summary: "Receives 1:1 text, .ogg/.wav voice, chit photos & PDFs with DB-backed Signal keys.",
  },
  {
    step: "02",
    title: "Context Gatekeeper",
    metric: "gemini-decision-1",
    summary: "Vector similarity + LLM router separates follow-up edits from brand-new orders.",
  },
  {
    step: "03",
    title: "SIE Multimodal",
    metric: "Whisper · Qwen3",
    summary: "Transcribes Marathi/Hindi audio, extracts entities, and reranks SKU candidates.",
  },
  {
    step: "04",
    title: "Rules & Guard",
    metric: "Qwen3Guard + Credit",
    summary: "Validates stock, credit limits, and internal stockout shield before drafting reply.",
  },
  {
    step: "05",
    title: "Human Approval",
    metric: "1-Click Dispatch",
    summary: "Distributor approves in Order Desk; stock deducts and WhatsApp confirmation sends.",
  },
];

export function InteractivePipelineStrip() {
  const [activeStep, setActiveStep] = useState(0);
  const [inView, setInView] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const current = PIPELINE_NODES[activeStep];

  useEffect(() => {
    const el = stripRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setInView(true);
        }
      },
      { threshold: 0.25 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!inView || userPaused) return;
    const timer = setInterval(() => {
      setActiveStep((prev) => (prev + 1) % PIPELINE_NODES.length);
    }, 2800);
    return () => clearInterval(timer);
  }, [inView, userPaused]);

  const handleSelectStep = (idx: number) => {
    setUserPaused(true);
    setActiveStep(idx);
  };

  return (
    <div ref={stripRef} className="space-y-8">
      {/* Connected Horizontal Stepper */}
      <div className="relative grid grid-cols-1 gap-4 sm:grid-cols-5 sm:gap-2">
        <div
          aria-hidden="true"
          className="absolute left-6 right-6 top-4 hidden h-[2px] bg-[#E2DFD7] sm:block"
        />
        <div
          aria-hidden="true"
          className="absolute left-6 top-4 hidden h-[2px] bg-[#005588] transition-all duration-500 sm:block"
          style={{ width: `calc(${(activeStep / (PIPELINE_NODES.length - 1)) * 100}% - 3rem)` }}
        />
        {PIPELINE_NODES.map((node, idx) => {
          const active = idx === activeStep;
          const passed = idx <= activeStep;
          return (
            <button
              key={node.step}
              type="button"
              onClick={() => handleSelectStep(idx)}
              className="tap-target group relative z-10 flex flex-row items-center gap-3 text-left sm:flex-col sm:items-start sm:gap-2.5"
            >
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-mono text-xs font-bold transition duration-300 ${
                  active
                    ? "border-[#005588] bg-[#005588] text-white"
                    : passed
                    ? "border-[#005588] bg-[#EDF5FA] text-[#005588]"
                    : "border-[#C8C3B8] bg-[#F7F6F2] text-[#525651] group-hover:border-[#005588]"
                }`}
              >
                {node.step}
              </span>
              <span
                className={`text-sm font-semibold transition ${
                  active ? "text-[#161816]" : "text-[#525651] group-hover:text-[#161816]"
                }`}
              >
                {node.title}
              </span>
            </button>
          );
        })}
      </div>

      {/* Active Stage Detail Bar */}
      <div
        key={current.step}
        className="animate-fade-up flex flex-col justify-between gap-4 border-l-2 border-[#005588] bg-[#EFECE4]/80 px-5 py-4 sm:flex-row sm:items-center"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-xs font-bold text-[#005588]">
              STAGE {current.step}
            </span>
            <span className="font-display text-lg font-semibold text-[#161816]">
              {current.title}
            </span>
          </div>
          <p className="text-sm text-[#525651]">{current.summary}</p>
        </div>
        <span className="shrink-0 rounded bg-[#161816] px-3 py-1.5 font-mono text-xs font-medium text-white">
          {current.metric}
        </span>
      </div>
    </div>
  );
}

export function VisualSafeguardsGrid() {
  const [visible, setVisible] = useState(false);
  const guardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = guardRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={guardRef} className="grid grid-cols-1 gap-8 lg:grid-cols-2">
      {/* Left: 2 Interactive/Visual Meter Rows */}
      <div
        className={`space-y-6 transition-all duration-500 ${
          visible ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"
        }`}
      >
        <div className="space-y-3 border-b border-[#E2DFD7] pb-6">
          <div className="flex items-center justify-between">
            <span className="font-display text-lg font-semibold text-[#161816]">
              No-Guessing Confidence Threshold
            </span>
            <span className="font-mono text-xs font-semibold text-[#9A5B13]">Cutoff: 58%</span>
          </div>
          <p className="text-sm text-[#525651]">
            Ambiguous requests like &ldquo;Maggi aur tel&rdquo; fall below 58% confidence, so the
            agent asks the buyer to clarify instead of guessing wrong SKUs.
          </p>
          <div className="space-y-1.5 pt-1">
            <div className="flex justify-between font-mono text-[11px] text-[#525651]">
              <span>&ldquo;Maggi aur tel&rdquo; → Ask Clarification</span>
              <span className="text-[#9A5B13]">42%</span>
            </div>
            <div className="relative h-2 w-full overflow-hidden rounded-full bg-[#EFECE4]">
              <div
                className="h-full rounded-full bg-[#9A5B13] transition-all duration-700 ease-out"
                style={{ width: visible ? "42%" : "0%" }}
              />
              <div className="absolute bottom-0 top-0 left-[58%] w-0.5 bg-[#161816]" />
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-display text-lg font-semibold text-[#161816]">
              Credit Hold &amp; Payment Release
            </span>
            <span className="font-mono text-xs font-semibold text-[#1B4D3E]">Auto-Unlock</span>
          </div>
          <p className="text-sm text-[#525651]">
            Orders exceeding available buyer credit are held as <code className="font-mono">held_credit</code> and
            automatically unlocked once a payment is recorded in the Ledger.
          </p>
          <div className="flex items-center justify-between rounded-md bg-[#EFECE4] px-4 py-2.5 font-mono text-xs">
            <span className="font-semibold text-[#9A5B13]">HELD_CREDIT</span>
            <span className="text-[#525651]">→ Payment Logged →</span>
            <span className="font-semibold text-[#1B4D3E]">READY FOR APPROVAL</span>
          </div>
        </div>
      </div>

      {/* Right: Dark Contrast Operations Panel */}
      <div
        className={`flex flex-col justify-between space-y-6 rounded-xl bg-[#161816] p-6 text-white transition-all delay-150 duration-500 sm:p-8 ${
          visible ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"
        }`}
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-white/15 pb-4">
            <div>
              <div className="font-display text-lg font-semibold">Customer Stockout Shield</div>
              <p className="mt-1 text-xs text-white/70">
                Low-stock and shortage alerts stay internal for the distributor owner; Qwen3Guard
                blocks stockout leaks in buyer replies.
              </p>
            </div>
            <ShieldCheck className="h-6 w-6 shrink-0 text-[#4ADE80]" />
          </div>

          <div className="flex items-center justify-between pt-1">
            <div>
              <div className="font-display text-lg font-semibold">
                Purchase Bills &amp; Tally CSV
              </div>
              <p className="mt-1 text-xs text-white/70">
                Upload supplier bills (PDF, photo, or text) to estimate gross margin, restock
                SKUs, and export Tally/Excel-ready CSVs.
              </p>
            </div>
            <FileSpreadsheet className="h-6 w-6 shrink-0 text-white/80" />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-4 font-mono text-xs text-white/75">
          <span>/api/v1/export/orders.csv</span>
          <span>/api/v1/export/purchase-bills.csv</span>
        </div>
      </div>
    </div>
  );
}
