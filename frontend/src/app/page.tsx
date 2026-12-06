"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  FileText,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  Play,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import {
  approveOrder,
  fetchHealth,
  fetchThreadDetail,
  fetchThreads,
  HealthStatus,
  rejectOrder,
  runDemoCase,
  simulateMessage,
  ThreadDetail,
  ThreadSummary,
} from "@/lib/api";

const DEMO_CASES = [
  { id: "case1_hinglish_text", label: "1. Hinglish Text (Messy SKU)" },
  { id: "case2_marathi_voice", label: "2. Marathi Voice Note" },
  { id: "case3_chit_photo", label: "3. Handwritten Chit Photo" },
  { id: "case4_unclear_ask", label: "4. Unclear (Ask, Don't Guess)" },
  { id: "case5_pdf_credit_hold", label: "5. PDF PO (Credit Hold)" },
  { id: "case6_context_followup", label: "6. Context Follow-Up" },
];

function formatBadge(fmt: string) {
  switch (fmt) {
    case "voice":
      return (
        <span className="inline-flex items-center gap-1 rounded bg-purple-500/15 px-1.5 py-0.5 text-[11px] font-medium text-purple-300">
          <Mic className="h-3 w-3" /> voice
        </span>
      );
    case "image":
      return (
        <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-300">
          <ImageIcon className="h-3 w-3" /> photo
        </span>
      );
    case "pdf":
      return (
        <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-medium text-rose-300">
          <FileText className="h-3 w-3" /> pdf
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-medium text-sky-300">
          <MessageSquare className="h-3 w-3" /> text
        </span>
      );
  }
}

function statusPill(status: string) {
  const map: Record<string, string> = {
    pending_approval: "bg-amber-500/20 text-amber-300 border-amber-500/40",
    approved: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
    held_credit: "bg-rose-500/20 text-rose-300 border-rose-500/40",
    needs_clarification: "bg-indigo-500/20 text-indigo-300 border-indigo-500/40",
    clarification_sent: "bg-sky-500/20 text-sky-300 border-sky-500/40",
    rejected: "bg-slate-600/30 text-slate-300 border-slate-500/40",
  };
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
        map[status] || "bg-slate-700 text-slate-200 border-slate-600"
      }`}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}

export default function OrderDeskPage() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ThreadDetail | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [showJson, setShowJson] = useState(false);

  // Simulator state
  const [simBuyer, setSimBuyer] = useState("919820112233@s.whatsapp.net|Rajesh Sharma");
  const [simFormat, setSimFormat] = useState("text");
  const [simText, setSimText] = useState("");
  const [simFile, setSimFile] = useState<File | null>(null);

  const loadAll = useCallback(async (focusThreadId?: string) => {
    try {
      const [h, list] = await Promise.all([fetchHealth(), fetchThreads()]);
      setHealth(h);
      setThreads(list);
      const target = focusThreadId || selectedId || list[0]?.id;
      if (target) {
        setSelectedId(target);
        const d = await fetchThreadDetail(target);
        setDetail(d);
        setReplyDraft(d.orders[0]?.draft_reply || "");
      }
    } catch {
      // backend might be booting
    }
  }, [selectedId]);

  useEffect(() => {
    loadAll();
    const timer = setInterval(() => {
      fetchThreads().then(setThreads).catch(() => {});
      fetchHealth().then(setHealth).catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [loadAll]);

  const selectThread = async (tid: string) => {
    setSelectedId(tid);
    const d = await fetchThreadDetail(tid);
    setDetail(d);
    setReplyDraft(d.orders[0]?.draft_reply || "");
  };

  const handleDemoCase = async (caseId: string) => {
    setBusyAction(caseId);
    setToast(null);
    try {
      const res = await runDemoCase(caseId);
      await loadAll(res.thread_id);
      setToast({
        type: "ok",
        text: `Executed ${caseId}: Gate=${res.gatekeeper.decision} | Status=${res.order_status} | Guard=${res.guard_status}`,
      });
    } catch (err: unknown) {
      setToast({ type: "err", text: err instanceof Error ? err.message : "Demo run failed" });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSimulateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simText.trim() && !simFile) return;
    setBusyAction("simulate");
    setToast(null);
    try {
      const [phoneJid, senderName] = simBuyer.split("|");
      const fd = new FormData();
      fd.append("phone_jid", phoneJid);
      fd.append("sender_name", senderName);
      fd.append("input_format", simFormat);
      fd.append("text", simText);
      if (simFile) fd.append("file", simFile);
      const res = await simulateMessage(fd);
      setSimText("");
      setSimFile(null);
      await loadAll(res.thread_id);
      setToast({
        type: "ok",
        text: `Processed via ${res.gatekeeper.provider} -> ${res.order_status}`,
      });
    } catch (err: unknown) {
      setToast({ type: "err", text: err instanceof Error ? err.message : "Simulation failed" });
    } finally {
      setBusyAction(null);
    }
  };

  const handleApprove = async () => {
    const order = detail?.orders[0];
    if (!order) return;
    setBusyAction("approve");
    setToast(null);
    try {
      const res = await approveOrder(order.id, replyDraft);
      await loadAll(detail?.thread.id);
      setToast({
        type: "ok",
        text: `Approved & committed! WhatsApp sent=${Boolean(res.whatsapp_delivery?.sent)}`,
      });
    } catch (err: unknown) {
      setToast({ type: "err", text: err instanceof Error ? err.message : "Approval failed" });
    } finally {
      setBusyAction(null);
    }
  };

  const handleReject = async () => {
    const order = detail?.orders[0];
    if (!order) return;
    setBusyAction("reject");
    try {
      await rejectOrder(order.id);
      await loadAll(detail?.thread.id);
      setToast({ type: "ok", text: "Order held/rejected." });
    } finally {
      setBusyAction(null);
    }
  };

  const latestOrder = detail?.orders[0];
  const latestInbound = [...(detail?.messages || [])]
    .reverse()
    .find((m) => m.direction === "inbound");

  return (
    <div className="flex h-screen flex-col bg-[#090d16] text-slate-100">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-[#0d1322] px-5 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight text-white">
              Kiro OrderDesk <span className="text-xs font-normal text-emerald-400">Track 1 · B2B WhatsApp Agent</span>
            </h1>
            <p className="text-xs text-slate-400">
              SIE (Whisper · Embed · Rerank · GLiNER · Guard) + Gemini Decision 1 Gatekeeper + Baileys
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-2.5 py-1">
            <Cpu className="h-3.5 w-3.5 text-sky-400" />
            SIE: {health?.sie_configured ? "Live API" : "Fallback Mode"}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-2.5 py-1">
            <Sparkles className="h-3.5 w-3.5 text-purple-400" />
            {health?.gemini_decision_model || "gemini-decision-1"}: {health?.gemini_configured ? "Live" : "Fallback"}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-2.5 py-1">
            <Database className="h-3.5 w-3.5 text-amber-400" />
            WA: {health?.whatsapp_gateway?.status || "offline"}
          </span>
          <button
            onClick={() => loadAll()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500"
          >
            <Settings className="h-3.5 w-3.5" /> Connect WhatsApp (QR / Code)
          </Link>
        </div>
      </header>

      {/* Demo Launcher Bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 bg-[#0b101d] px-5 py-2.5">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
          5-Case Rubric Runner:
        </span>
        {DEMO_CASES.map((dc) => (
          <button
            key={dc.id}
            disabled={busyAction !== null}
            onClick={() => handleDemoCase(dc.id)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-emerald-500/60 hover:bg-slate-800 disabled:opacity-50"
          >
            <Play className="h-3 w-3 text-emerald-400" />
            {busyAction === dc.id ? "Running..." : dc.label}
          </button>
        ))}
      </div>

      {toast && (
        <div
          className={`border-b px-5 py-2 text-xs font-medium ${
            toast.type === "ok"
              ? "border-emerald-800 bg-emerald-950/60 text-emerald-200"
              : "border-rose-800 bg-rose-950/60 text-rose-200"
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Main 3-Pane Workspace */}
      <div className="grid min-h-0 flex-1 grid-cols-12">
        {/* Left Pane: Threads */}
        <aside className="col-span-3 flex flex-col border-r border-slate-800 bg-[#0b101b] overflow-y-auto">
          <div className="border-b border-slate-800 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Buyer Threads ({threads.length})
          </div>
          <div className="divide-y divide-slate-800/80">
            {threads.map((t) => {
              const active = t.id === selectedId;
              return (
                <button
                  key={t.id}
                  onClick={() => selectThread(t.id)}
                  className={`w-full px-4 py-3 text-left transition ${
                    active ? "bg-slate-800/80 border-l-2 border-emerald-400" : "hover:bg-slate-900/70"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-white">
                      {t.customer?.business_name || t.title}
                    </span>
                    {t.latest_message && formatBadge(t.latest_message.input_format)}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 uppercase text-slate-300">
                      {t.latest_message?.detected_language || t.customer?.preferred_language || "hinglish"}
                    </span>
                    {t.latest_message?.gatekeeper_decision && (
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold ${
                          t.latest_message.gatekeeper_decision === "CONTINUE_THREAD"
                            ? "bg-teal-500/20 text-teal-300"
                            : "bg-slate-700 text-slate-300"
                        }`}
                      >
                        {t.latest_message.gatekeeper_decision}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-xs text-slate-400">
                    {t.latest_message?.preview || t.summary}
                  </p>
                  <div className="mt-2 flex items-center justify-between">
                    {t.latest_order ? statusPill(t.latest_order.status) : <span />}
                    {t.latest_order && (
                      <span className="text-xs font-semibold text-slate-200">
                        Rs. {t.latest_order.total_amount.toLocaleString("en-IN")}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center Pane: Conversation + Simulator */}
        <main className="col-span-4 flex flex-col border-r border-slate-800 bg-[#090d16] min-h-0">
          <div className="border-b border-slate-800 px-4 py-3">
            <div className="text-sm font-semibold text-white">
              {detail?.customer?.business_name || "Select a Thread"}
            </div>
            <div className="text-xs text-slate-400">
              {detail?.customer?.name} · {detail?.customer?.phone_jid} · {detail?.customer?.city}
            </div>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {detail?.messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${
                  m.direction === "outbound" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-sm ${
                    m.direction === "outbound"
                      ? "bg-emerald-900/50 border border-emerald-700/50 text-emerald-50"
                      : "bg-slate-800/90 border border-slate-700 text-slate-100"
                  }`}
                >
                  <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px] opacity-80">
                    {formatBadge(m.input_format)}
                    <span className="uppercase">{m.detected_language}</span>
                    {m.gatekeeper_decision && (
                      <span className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[10px]">
                        Gate: {m.gatekeeper_decision} ({Math.round((m.gatekeeper_confidence || 0) * 100)}%)
                      </span>
                    )}
                  </div>
                  <p className="whitespace-pre-wrap leading-relaxed">{m.normalized_text}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Interactive Simulator Input */}
          <form
            onSubmit={handleSimulateSubmit}
            className="border-t border-slate-800 bg-[#0d1322] p-3 space-y-2"
          >
            <div className="flex gap-2">
              <select
                value={simBuyer}
                onChange={(e) => setSimBuyer(e.target.value)}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="919820112233@s.whatsapp.net|Rajesh Sharma">
                  Rajesh Sharma (Sharma Kirana)
                </option>
                <option value="919765443322@s.whatsapp.net|Suresh Patil">
                  Suresh Patil (Marathi)
                </option>
                <option value="919811998877@s.whatsapp.net|Vikram Gupta">
                  Vikram Gupta (Low Credit)
                </option>
                <option value="919898776655@s.whatsapp.net|Kiran Mehta">
                  Kiran Mehta (EN)
                </option>
              </select>
              <select
                value={simFormat}
                onChange={(e) => setSimFormat(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="text">Text</option>
                <option value="voice">Voice Note</option>
                <option value="image">Chit Photo</option>
                <option value="pdf">PDF PO</option>
              </select>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={simText}
                onChange={(e) => setSimText(e.target.value)}
                placeholder="Type Hinglish/Marathi order or 'Make it 2 boxes only'..."
                className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busyAction === "simulate"}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" /> Test
              </button>
            </div>
            <input
              type="file"
              onChange={(e) => setSimFile(e.target.files?.[0] || null)}
              className="block w-full text-[11px] text-slate-400 file:mr-2 file:rounded file:border-0 file:bg-slate-800 file:px-2 file:py-1 file:text-xs file:text-slate-200"
            />
          </form>
        </main>

        {/* Right Pane: Agent Decision, Confidence, Rules, Guard & Approval */}
        <section className="col-span-5 flex flex-col overflow-y-auto bg-[#0b101b] p-4 space-y-4">
          {!latestOrder ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-500">
              Select a thread or click a Demo Case above to inspect the agent trace.
            </div>
          ) : (
            <>
              {/* Context Gatekeeper Card */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-purple-300">
                    Context Gatekeeper Agent
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      latestInbound?.gatekeeper_decision === "CONTINUE_THREAD"
                        ? "bg-teal-500/20 text-teal-300"
                        : "bg-slate-700 text-slate-200"
                    }`}
                  >
                    {latestInbound?.gatekeeper_decision || "NEW_CHAT"} (
                    {Math.round((latestInbound?.gatekeeper_confidence || 0.9) * 100)}%)
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-slate-300">
                  {latestInbound?.gatekeeper_reason || "Evaluated thread continuity before injecting history."}
                </p>
              </div>

              {/* SKU Matching & Confidence */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-sky-300">
                    SIE SKU Match & Confidence
                  </span>
                  {statusPill(latestOrder.status)}
                </div>

                {(latestOrder.structured_json.items || []).map((item, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-800 bg-[#090d16] p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-slate-400">
                        &ldquo;{item.raw_name}&rdquo; × {item.qty}
                      </span>
                      <span
                        className={`font-semibold ${
                          item.status === "matched" ? "text-emerald-400" : "text-amber-300"
                        }`}
                      >
                        {Math.round((item.confidence || 0) * 100)}% conf
                      </span>
                    </div>

                    {item.status === "matched" ? (
                      <div className="mt-1 flex items-center justify-between text-slate-200">
                        <span className="font-semibold">
                          → {item.sku_code} · {item.name}
                        </span>
                        <span className="font-bold text-white">
                          Rs. {(item.line_total || 0).toLocaleString("en-IN")}
                        </span>
                      </div>
                    ) : (
                      <div className="mt-1 text-amber-300">
                        ⚠ Ambiguous — Ask instead of guessing: {item.clarification_question}
                      </div>
                    )}

                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full ${
                          item.status === "matched" ? "bg-emerald-500" : "bg-amber-400"
                        }`}
                        style={{ width: `${Math.round((item.confidence || 0) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}

                <div className="flex items-center justify-between border-t border-slate-800 pt-2 text-sm font-bold text-white">
                  <span>Order Total</span>
                  <span>Rs. {latestOrder.total_amount.toLocaleString("en-IN")}</span>
                </div>
              </div>

              {/* Rule & Credit Check */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold uppercase tracking-wider text-amber-300">
                    Rules & Credit Engine
                  </span>
                  {latestOrder.structured_json.credit_check && (
                    <span className="text-slate-300">
                      Available Credit: Rs.{" "}
                      {latestOrder.structured_json.credit_check.available_credit.toLocaleString("en-IN")}
                    </span>
                  )}
                </div>
                <p className="text-slate-200">{latestOrder.rule_explanation}</p>
              </div>

              {/* SIE Guard + Human Approval Gate */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                    <ShieldCheck className="h-4 w-4" /> SIE Guard & Outgoing WhatsApp Reply
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      latestOrder.guard_status === "PASS"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-rose-500/20 text-rose-300"
                    }`}
                  >
                    {latestOrder.guard_status}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">{latestOrder.guard_reason}</p>

                <textarea
                  rows={3}
                  value={replyDraft}
                  onChange={(e) => setReplyDraft(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#090d16] p-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    disabled={
                      busyAction !== null ||
                      latestOrder.status === "approved" ||
                      latestOrder.status === "rejected"
                    }
                    onClick={handleApprove}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {latestOrder.status === "approved"
                      ? `Approved by ${latestOrder.approved_by}`
                      : latestOrder.status === "held_credit"
                      ? "Send Credit-Hold Notice on WhatsApp"
                      : latestOrder.status === "needs_clarification"
                      ? "Send Clarification Question on WhatsApp"
                      : "Approve Order & Send WhatsApp Confirmation"}
                  </button>
                  <button
                    disabled={busyAction !== null || latestOrder.status === "approved"}
                    onClick={handleReject}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-700/60 bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-900/50 disabled:opacity-40"
                  >
                    <XCircle className="h-4 w-4" /> Reject
                  </button>
                </div>
              </div>

              {/* Structured JSON & Agent Traces */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold uppercase tracking-wider text-slate-300">
                    Pipeline Trace ({detail?.traces.length || 0} steps)
                  </span>
                  <button
                    onClick={() => setShowJson((v) => !v)}
                    className="text-sky-400 hover:underline"
                  >
                    {showJson ? "Show Traces" : "View Structured JSON"}
                  </button>
                </div>

                {showJson ? (
                  <pre className="mt-2 max-h-64 overflow-auto rounded bg-[#090d16] p-2.5 text-[11px] text-emerald-300">
                    {JSON.stringify(latestOrder.structured_json, null, 2)}
                  </pre>
                ) : (
                  <div className="mt-2 space-y-1.5">
                    {detail?.traces.map((tr) => (
                      <div
                        key={tr.id}
                        className="flex items-center justify-between rounded bg-[#090d16] px-2.5 py-1.5"
                      >
                        <span className="font-mono text-slate-200">{tr.step_name}</span>
                        <span className="text-slate-400">
                          {tr.provider} · {tr.latency_ms}ms
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
