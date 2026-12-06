"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  GitBranch,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  Paperclip,
  Play,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
  XCircle,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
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
  { id: "case1_hinglish_text", short: "1. Hinglish Text", hint: "Messy SKU match" },
  { id: "case2_marathi_voice", short: "2. Marathi Voice", hint: "Audio transcription" },
  { id: "case3_chit_photo", short: "3. Chit Photo", hint: "Handwritten OCR" },
  { id: "case4_unclear_ask", short: "4. Ask Don't Guess", hint: "Ambiguous items" },
  { id: "case5_pdf_credit_hold", short: "5. PDF Credit Hold", hint: "Rule enforcement" },
  { id: "case6_context_followup", short: "6. Context Follow-Up", hint: "CONTINUE_THREAD" },
];

const QUICK_PROMPTS = [
  "Bhaiya 5 peti Maggi 12 wala box aur 3 packet Tata Salt bhej dena",
  "Ok make it 2 boxes only",
  "Naya order: 20 atta aur 5 cold drink bhej do",
];

function formatCurrency(val: number) {
  return `₹${val.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function initials(name: string) {
  return name
    .split(" ")
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function formatBadge(fmt: string) {
  switch (fmt) {
    case "voice":
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-purple-300 ring-1 ring-purple-500/30">
          <Mic className="h-2.5 w-2.5" /> voice
        </span>
      );
    case "image":
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300 ring-1 ring-amber-500/30">
          <ImageIcon className="h-2.5 w-2.5" /> photo
        </span>
      );
    case "pdf":
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-rose-300 ring-1 ring-rose-500/30">
          <FileText className="h-2.5 w-2.5" /> pdf
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sky-300 ring-1 ring-sky-500/30">
          <MessageSquare className="h-2.5 w-2.5" /> text
        </span>
      );
  }
}

function statusPill(status: string) {
  const map: Record<string, string> = {
    pending_approval: "bg-amber-500/15 text-amber-300 ring-amber-500/35",
    approved: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/35",
    held_credit: "bg-rose-500/15 text-rose-300 ring-rose-500/35",
    needs_clarification: "bg-indigo-500/15 text-indigo-300 ring-indigo-500/35",
    clarification_sent: "bg-sky-500/15 text-sky-300 ring-sky-500/35",
    rejected: "bg-slate-600/25 text-slate-300 ring-slate-500/35",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ${
        map[status] || "bg-slate-700/40 text-slate-200 ring-slate-600"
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
  const [completedCases, setCompletedCases] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [showJson, setShowJson] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  // Left pane search & filter
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "action" | "held" | "approved">("all");

  // Simulator composer state
  const [simBuyer, setSimBuyer] = useState("919820112233@s.whatsapp.net|Rajesh Sharma");
  const [simFormat, setSimFormat] = useState("text");
  const [simText, setSimText] = useState("");
  const [simFile, setSimFile] = useState<File | null>(null);

  const loadAll = useCallback(
    async (focusThreadId?: string) => {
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
        // backend booting
      }
    },
    [selectedId]
  );

  useEffect(() => {
    loadAll();
    const timer = setInterval(() => {
      fetchThreads().then(setThreads).catch(() => {});
      fetchHealth().then(setHealth).catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [loadAll]);

  const filteredThreads = useMemo(() => {
    return threads.filter((t) => {
      const st = t.latest_order?.status || t.status;
      if (statusFilter === "action" && st !== "pending_approval" && st !== "needs_clarification") {
        return false;
      }
      if (statusFilter === "held" && st !== "held_credit" && st !== "rejected") {
        return false;
      }
      if (statusFilter === "approved" && st !== "approved") {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const blob = `${t.customer?.business_name || ""} ${t.customer?.name || ""} ${t.summary} ${
          t.latest_message?.preview || ""
        }`.toLowerCase();
        return blob.includes(q);
      }
      return true;
    });
  }, [threads, statusFilter, searchQuery]);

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
      setCompletedCases((prev) => ({ ...prev, [caseId]: true }));
      await loadAll(res.thread_id);
      setToast({
        type: "ok",
        text: `Executed ${caseId}: Gate=${res.gatekeeper.decision} · Status=${res.order_status} · Guard=${res.guard_status}`,
      });
    } catch (err: unknown) {
      setToast({ type: "err", text: err instanceof Error ? err.message : "Demo run failed" });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunAllCases = async () => {
    setBusyAction("run_all");
    setToast(null);
    try {
      let lastTid: string | undefined;
      for (const dc of DEMO_CASES) {
        const res = await runDemoCase(dc.id);
        setCompletedCases((prev) => ({ ...prev, [dc.id]: true }));
        lastTid = res.thread_id;
      }
      await loadAll(lastTid);
      setToast({
        type: "ok",
        text: "All 6 rubric cases executed end-to-end across Text, Voice, Photo & PDF!",
      });
    } catch (err: unknown) {
      setToast({ type: "err", text: err instanceof Error ? err.message : "Batch run failed" });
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
        text: `Gatekeeper=${res.gatekeeper.decision} (${Math.round(
          res.gatekeeper.confidence * 100
        )}%) -> ${res.order_status}`,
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
        text: `Order committed & reply dispatched (WhatsApp live sent=${Boolean(
          res.whatsapp_delivery?.sent
        )}).`,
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
      setToast({ type: "ok", text: "Order marked rejected." });
    } finally {
      setBusyAction(null);
    }
  };

  const copyJson = async () => {
    if (!latestOrder) return;
    await navigator.clipboard.writeText(JSON.stringify(latestOrder.structured_json, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  };

  const latestOrder = detail?.orders[0];
  const latestInbound = [...(detail?.messages || [])]
    .reverse()
    .find((m) => m.direction === "inbound");

  const creditCheck = latestOrder?.structured_json?.credit_check;
  const creditLimit = creditCheck?.credit_limit || detail?.customer?.credit_limit || 100000;
  const outstanding = creditCheck?.outstanding_balance ?? detail?.customer?.outstanding_balance ?? 0;
  const orderTotal = latestOrder?.total_amount || 0;
  const usedPct = Math.min(100, Math.round((outstanding / creditLimit) * 100));
  const orderPct = Math.min(100 - usedPct, Math.round((orderTotal / creditLimit) * 100));

  return (
    <div className="flex h-screen flex-col bg-[#060911] text-slate-100">
      <AppHeader health={health} onRefresh={() => loadAll()} />

      {/* Judge Rubric Runner Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#090e1a] px-5 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <Zap className="h-3.5 w-3.5 text-amber-400" /> Demo Cases:
          </span>
          {DEMO_CASES.map((dc) => {
            const done = completedCases[dc.id];
            const running = busyAction === dc.id;
            return (
              <button
                key={dc.id}
                disabled={busyAction !== null}
                onClick={() => handleDemoCase(dc.id)}
                title={dc.hint}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                  done
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                    : "border-slate-800 bg-[#0e1526] text-slate-300 hover:border-sky-500/50 hover:text-white"
                }`}
              >
                {done ? (
                  <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Play className="h-2.5 w-2.5 text-sky-400" />
                )}
                {running ? "Running..." : dc.short}
              </button>
            );
          })}
        </div>

        <button
          disabled={busyAction !== null}
          onClick={handleRunAllCases}
          className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm transition hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50"
        >
          <Sparkles className="h-3.5 w-3.5" />
          {busyAction === "run_all" ? "Running All 6..." : "Run Full 6-Case Demo"}
        </button>
      </div>

      {toast && (
        <div
          className={`flex items-center justify-between border-b px-5 py-2 text-xs font-medium ${
            toast.type === "ok"
              ? "border-emerald-800/70 bg-emerald-950/60 text-emerald-200"
              : "border-rose-800/70 bg-rose-950/60 text-rose-200"
          }`}
        >
          <span>{toast.text}</span>
          <button onClick={() => setToast(null)} className="text-[11px] opacity-70 hover:opacity-100">
            Dismiss
          </button>
        </div>
      )}

      {/* Main 3-Pane Workspace */}
      <div className="grid min-h-0 flex-1 grid-cols-12">
        {/* LEFT PANE: Buyer Threads */}
        <aside className="col-span-3 flex flex-col border-r border-slate-800/90 bg-[#090d18] min-h-0">
          <div className="border-b border-slate-800/80 p-3 space-y-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search buyer or SKU..."
                className="w-full rounded-lg border border-slate-800 bg-[#060911] py-1.5 pl-8 pr-3 text-xs text-slate-200 placeholder-slate-500 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-4 gap-1 rounded-lg bg-[#060911] p-1 text-[10px] font-semibold">
              {(
                [
                  ["all", "All"],
                  ["action", "Action"],
                  ["held", "Held"],
                  ["approved", "Done"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setStatusFilter(key)}
                  className={`rounded-md py-1 transition ${
                    statusFilter === key
                      ? "bg-slate-800 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60">
            {filteredThreads.map((t) => {
              const active = t.id === selectedId;
              const bizName = t.customer?.business_name || t.title;
              return (
                <button
                  key={t.id}
                  onClick={() => selectThread(t.id)}
                  className={`w-full px-3.5 py-3 text-left transition ${
                    active
                      ? "bg-slate-800/70 border-l-2 border-emerald-400"
                      : "hover:bg-slate-900/60"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-700 to-slate-800 text-[11px] font-bold text-emerald-300 ring-1 ring-slate-600/60">
                      {initials(bizName)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-semibold text-white">
                          {bizName}
                        </span>
                        {t.latest_message && formatBadge(t.latest_message.input_format)}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-300">
                          {t.latest_message?.detected_language || t.customer?.preferred_language || "hinglish"}
                        </span>
                        {t.latest_message?.gatekeeper_decision && (
                          <span
                            className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              t.latest_message.gatekeeper_decision === "CONTINUE_THREAD"
                                ? "bg-teal-500/15 text-teal-300"
                                : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            <GitBranch className="h-2.5 w-2.5" />
                            {t.latest_message.gatekeeper_decision === "CONTINUE_THREAD"
                              ? "CONTEXT"
                              : "NEW"}
                          </span>
                        )}
                      </div>

                      <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-slate-400">
                        {t.latest_message?.preview || t.summary}
                      </p>

                      <div className="mt-2 flex items-center justify-between">
                        {t.latest_order ? statusPill(t.latest_order.status) : <span />}
                        {t.latest_order && (
                          <span className="text-xs font-bold text-slate-100">
                            {formatCurrency(t.latest_order.total_amount)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
            {filteredThreads.length === 0 && (
              <div className="p-6 text-center text-xs text-slate-500">
                No matching buyer threads.
              </div>
            )}
          </div>
        </aside>

        {/* CENTER PANE: WhatsApp Conversation + Multimodal Simulator */}
        <main className="col-span-4 flex flex-col border-r border-slate-800/90 min-h-0">
          <div className="flex items-center justify-between border-b border-slate-800/80 bg-[#0b101d] px-4 py-2.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500/20 text-xs font-bold text-emerald-300">
                {initials(detail?.customer?.business_name || "KO")}
              </div>
              <div>
                <div className="text-xs font-bold text-white">
                  {detail?.customer?.business_name || "Select a Buyer Thread"}
                </div>
                <div className="text-[11px] text-slate-400">
                  {detail?.customer?.name} · {detail?.customer?.city} · {detail?.customer?.phone_jid}
                </div>
              </div>
            </div>
            {latestOrder && statusPill(latestOrder.status)}
          </div>

          <div className="wa-chat-bg flex-1 space-y-3 overflow-y-auto p-4">
            {detail?.messages.map((m) => (
              <div key={m.id} className="space-y-1.5">
                {m.direction === "inbound" && m.gatekeeper_decision && (
                  <div className="flex justify-center">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                        m.gatekeeper_decision === "CONTINUE_THREAD"
                          ? "border-teal-500/40 bg-teal-950/70 text-teal-300"
                          : "border-slate-700 bg-slate-900/80 text-slate-300"
                      }`}
                    >
                      <GitBranch className="h-2.5 w-2.5" />
                      Gatekeeper: {m.gatekeeper_decision} (
                      {Math.round((m.gatekeeper_confidence || 0) * 100)}%)
                    </span>
                  </div>
                )}

                <div
                  className={`flex ${
                    m.direction === "outbound" ? "justify-end" : "justify-start"
                  }`}
                >
                  <div
                    className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs shadow-md ${
                      m.direction === "outbound"
                        ? "rounded-tr-sm bg-emerald-900/60 border border-emerald-700/50 text-emerald-50"
                        : "rounded-tl-sm bg-[#12192b] border border-slate-700/80 text-slate-100"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px] opacity-80">
                      <div className="flex items-center gap-1.5">
                        {formatBadge(m.input_format)}
                        <span className="rounded bg-black/25 px-1.5 py-0.5 uppercase">
                          {m.detected_language}
                        </span>
                      </div>
                      <span className="text-slate-400">
                        {new Date(m.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap leading-relaxed text-[13px]">
                      {m.normalized_text}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Interactive Multimodal Composer */}
          <form
            onSubmit={handleSimulateSubmit}
            className="border-t border-slate-800/90 bg-[#0b101d] p-3 space-y-2"
          >
            <div className="flex flex-wrap gap-1">
              {QUICK_PROMPTS.map((qp, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setSimText(qp)}
                  className="truncate max-w-[180px] rounded-md border border-slate-800 bg-[#070b13] px-2 py-0.5 text-[10px] text-slate-400 hover:border-slate-600 hover:text-slate-200"
                >
                  &ldquo;{qp}&rdquo;
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <select
                value={simBuyer}
                onChange={(e) => setSimBuyer(e.target.value)}
                className="flex-1 rounded-lg border border-slate-800 bg-[#070b13] px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="919820112233@s.whatsapp.net|Rajesh Sharma">
                  Rajesh Sharma (Sharma Kirana · Hinglish)
                </option>
                <option value="919765443322@s.whatsapp.net|Suresh Patil">
                  Suresh Patil (Patil Provision · Marathi)
                </option>
                <option value="919811998877@s.whatsapp.net|Vikram Gupta">
                  Vikram Gupta (Gupta Traders · Low Credit)
                </option>
                <option value="919898776655@s.whatsapp.net|Kiran Mehta">
                  Kiran Mehta (Mehta Daily Needs · EN)
                </option>
              </select>
              <select
                value={simFormat}
                onChange={(e) => setSimFormat(e.target.value)}
                className="rounded-lg border border-slate-800 bg-[#070b13] px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="text">Text</option>
                <option value="voice">Voice (.ogg/.wav)</option>
                <option value="image">Chit Photo</option>
                <option value="pdf">PDF PO</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label
                title="Attach audio, photo, or PDF"
                className="flex cursor-pointer items-center justify-center rounded-lg border border-slate-800 bg-[#070b13] p-2 text-slate-400 hover:border-slate-600 hover:text-white"
              >
                <Paperclip className="h-4 w-4" />
                <input
                  type="file"
                  className="hidden"
                  onChange={(e) => setSimFile(e.target.files?.[0] || null)}
                />
              </label>
              <input
                type="text"
                value={simText}
                onChange={(e) => setSimText(e.target.value)}
                placeholder={
                  simFile
                    ? `Attached: ${simFile.name} (optional caption...)`
                    : "Send Hinglish/Marathi order or follow-up..."
                }
                className="flex-1 rounded-lg border border-slate-800 bg-[#070b13] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busyAction === "simulate"}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" /> Send
              </button>
            </div>
          </form>
        </main>

        {/* RIGHT PANE: Agent Decision Intelligence & Approval */}
        <section className="col-span-5 flex flex-col overflow-y-auto bg-[#090d18] p-4 space-y-3.5 min-h-0">
          {!latestOrder ? (
            <div className="flex h-full items-center justify-center text-xs text-slate-500">
              Select a buyer thread or click a Demo Case above to inspect the full SIE + Gemini pipeline.
            </div>
          ) : (
            <>
              {/* Pipeline Latency Strip */}
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800/90 bg-[#060911] p-2.5">
                {(detail?.traces || []).map((tr, i) => (
                  <React.Fragment key={tr.id}>
                    <div className="rounded-lg border border-slate-800 bg-[#0d1324] px-2 py-1 text-[10px]">
                      <div className="font-semibold text-slate-200">{tr.step_name}</div>
                      <div className="text-slate-400">
                        {tr.provider} · {tr.latency_ms}ms
                      </div>
                    </div>
                    {i < (detail?.traces.length || 0) - 1 && (
                      <span className="text-slate-600">→</span>
                    )}
                  </React.Fragment>
                ))}
              </div>

              {/* Context Gatekeeper Decision */}
              <div className="rounded-xl border border-slate-800/90 bg-[#0d1324] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-purple-300">
                    <GitBranch className="h-3.5 w-3.5" /> Context Gatekeeper Agent
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      latestInbound?.gatekeeper_decision === "CONTINUE_THREAD"
                        ? "bg-teal-500/20 text-teal-300 ring-1 ring-teal-500/40"
                        : "bg-slate-700/60 text-slate-200 ring-1 ring-slate-600"
                    }`}
                  >
                    {latestInbound?.gatekeeper_decision || "NEW_CHAT"} ·{" "}
                    {Math.round((latestInbound?.gatekeeper_confidence || 0.9) * 100)}%
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                  {latestInbound?.gatekeeper_reason ||
                    "Evaluated thread continuity before injecting conversation context."}
                </p>
              </div>

              {/* SIE SKU Match & Confidence */}
              <div className="rounded-xl border border-slate-800/90 bg-[#0d1324] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                    SIE Embeddings + Reranker Match
                  </span>
                  <span className="text-sm font-extrabold text-white">
                    {formatCurrency(latestOrder.total_amount)}
                  </span>
                </div>

                {(latestOrder.structured_json.items || []).map((item, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-800 bg-[#070b14] p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-slate-400">
                        &ldquo;{item.raw_name}&rdquo; × {item.qty}
                      </span>
                      <span
                        className={`font-bold ${
                          item.status === "matched" ? "text-emerald-400" : "text-amber-300"
                        }`}
                      >
                        {Math.round((item.confidence || 0) * 100)}% match
                      </span>
                    </div>

                    {item.status === "matched" ? (
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono text-[11px] font-bold text-sky-300">
                            {item.sku_code}
                          </span>{" "}
                          <span className="text-slate-200">{item.name}</span>
                          {item.fill_status === "partial_fill" && (
                            <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                              Partial: {item.filled_qty}/{item.qty}
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 font-bold text-white">
                          {formatCurrency(item.line_total || 0)}
                        </span>
                      </div>
                    ) : (
                      <div className="mt-1.5 flex items-start gap-1.5 text-amber-300">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>Ask instead of guessing: {item.clarification_question}</span>
                      </div>
                    )}

                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full transition-all ${
                          item.status === "matched" ? "bg-emerald-500" : "bg-amber-400"
                        }`}
                        style={{ width: `${Math.round((item.confidence || 0) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Credit Utilization & Rules Engine */}
              <div className="rounded-xl border border-slate-800/90 bg-[#0d1324] p-3.5 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                    Rules & Credit Utilization
                  </span>
                  <span className="text-[11px] text-slate-300">
                    Limit {formatCurrency(creditLimit)} · Avail{" "}
                    <strong className="text-white">
                      {formatCurrency(Math.max(0, creditLimit - outstanding))}
                    </strong>
                  </span>
                </div>

                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800 flex">
                  <div
                    className="bg-slate-500"
                    style={{ width: `${usedPct}%` }}
                    title={`Existing Outstanding: ${formatCurrency(outstanding)}`}
                  />
                  <div
                    className={
                      latestOrder.status === "held_credit" ? "bg-rose-500" : "bg-emerald-500"
                    }
                    style={{ width: `${orderPct}%` }}
                    title={`This Order: ${formatCurrency(orderTotal)}`}
                  />
                </div>
                <p className="text-slate-300">{latestOrder.rule_explanation}</p>
              </div>

              {/* SIE Guard + Human Approval Gate */}
              <div className="rounded-xl border border-slate-800/90 bg-[#0d1324] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                    {latestOrder.guard_status === "PASS" ? (
                      <ShieldCheck className="h-4 w-4" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 text-rose-400" />
                    )}
                    SIE Guard & Multilingual WhatsApp Reply
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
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
                  className="w-full rounded-lg border border-slate-800 bg-[#060911] p-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    disabled={
                      busyAction !== null ||
                      latestOrder.status === "approved" ||
                      latestOrder.status === "rejected"
                    }
                    onClick={handleApprove}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {latestOrder.status === "approved"
                      ? `Approved by ${latestOrder.approved_by}`
                      : latestOrder.status === "held_credit"
                      ? "Send Credit-Hold Notice on WhatsApp"
                      : latestOrder.status === "needs_clarification"
                      ? "Send Clarification on WhatsApp"
                      : "Approve & Send WhatsApp Confirmation"}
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

              {/* Structured JSON Drawer */}
              <div className="rounded-xl border border-slate-800/90 bg-[#0d1324] p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                    Structured Order JSON
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={copyJson}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white"
                    >
                      {copiedJson ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> Copy
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => setShowJson((v) => !v)}
                      className="text-[11px] font-medium text-sky-400 hover:underline"
                    >
                      {showJson ? "Hide JSON" : "Expand JSON"}
                    </button>
                  </div>
                </div>
                {showJson && (
                  <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-[#060911] p-3 text-[11px] text-emerald-300">
                    {JSON.stringify(latestOrder.structured_json, null, 2)}
                  </pre>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
