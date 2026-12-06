"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  X,
  Zap,
  XCircle,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import {
  approveOrder,
  CatalogItem,
  CustomerLedger,
  fetchCatalog,
  fetchCustomers,
  fetchHealth,
  fetchThreadDetail,
  fetchThreads,
  HealthStatus,
  rejectOrder,
  resolveOrderItems,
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
  const icon =
    fmt === "voice" ? (
      <Mic className="h-2.5 w-2.5" />
    ) : fmt === "image" ? (
      <ImageIcon className="h-2.5 w-2.5" />
    ) : fmt === "pdf" ? (
      <FileText className="h-2.5 w-2.5" />
    ) : (
      <MessageSquare className="h-2.5 w-2.5" />
    );
  const label = fmt === "image" ? "photo" : fmt;

  return (
    <span className="inline-flex items-center gap-1 rounded border border-zinc-300 bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-zinc-700">
      {icon} {label}
    </span>
  );
}

function statusPill(status: string) {
  const map: Record<string, string> = {
    pending_approval: "border-amber-300 bg-[#fef9ee] text-[#92400e]",
    approved: "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]",
    held_credit: "border-red-300 bg-[#fef2f2] text-[#991b1b]",
    needs_clarification: "border-stone-300 bg-stone-100 text-stone-800",
    clarification_sent: "border-zinc-300 bg-zinc-100 text-zinc-800",
    rejected: "border-zinc-300 bg-zinc-100 text-zinc-600",
  };
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
        map[status] || "border-zinc-300 bg-zinc-100 text-zinc-700"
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

  // Mobile/Tablet pane selector (< lg)
  const [mobilePane, setMobilePane] = useState<"threads" | "chat" | "agent">("chat");

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "action" | "held" | "approved">("all");

  const [simBuyer, setSimBuyer] = useState("919820112233@s.whatsapp.net|Rajesh Sharma");
  const [customers, setCustomers] = useState<CustomerLedger[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [simFormat, setSimFormat] = useState("text");
  const [simText, setSimText] = useState("");
  const [simFile, setSimFile] = useState<File | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAll = useCallback(async (focusThreadId?: string) => {
    try {
      const [h, list, custList, catList] = await Promise.all([
        fetchHealth(),
        fetchThreads(),
        fetchCustomers().catch(() => [] as CustomerLedger[]),
        fetchCatalog().catch(() => [] as CatalogItem[]),
      ]);
      setHealth(h);
      setThreads(list);
      if (custList.length > 0) setCustomers(custList);
      if (catList.length > 0) setCatalog(catList);
      const target = focusThreadId || selectedIdRef.current || list[0]?.id;
      if (target) {
        selectedIdRef.current = target;
        setSelectedId(target);
        const d = await fetchThreadDetail(target);
        setDetail(d);
        setReplyDraft(d.orders[0]?.draft_reply || "");
      }
    } catch {
      // backend booting
    }
  }, []);

  useEffect(() => {
    const queryThread =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("thread") || undefined
        : undefined;
    loadAll(queryThread);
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
    selectedIdRef.current = tid;
    setSelectedId(tid);
    try {
      const d = await fetchThreadDetail(tid);
      setDetail(d);
      setReplyDraft(d.orders[0]?.draft_reply || "");
      setMobilePane("chat");
    } catch (err: unknown) {
      setToast({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to load thread details",
      });
    }
  };

  const handleDemoCase = async (caseId: string) => {
    setBusyAction(caseId);
    setToast(null);
    try {
      const res = await runDemoCase(caseId);
      setCompletedCases((prev) => ({ ...prev, [caseId]: true }));
      await loadAll(res.thread_id);
      setMobilePane("agent");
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
        text: "All 6 rubric cases executed end-to-end across Text, Voice, Photo & PDF.",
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
      if (fileInputRef.current) fileInputRef.current.value = "";
      await loadAll(res.thread_id);
      setMobilePane("agent");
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
    setToast(null);
    try {
      await rejectOrder(order.id);
      await loadAll(detail?.thread.id);
      setToast({ type: "ok", text: "Order marked rejected." });
    } catch (err: unknown) {
      setToast({ type: "err", text: err instanceof Error ? err.message : "Reject failed" });
    } finally {
      setBusyAction(null);
    }
  };

  const handleResolveCandidate = async (index: number, skuCode: string, qty?: number) => {
    const order = detail?.orders[0];
    if (!order || !skuCode) return;
    setBusyAction(`resolve_${index}`);
    setToast(null);
    try {
      const res = await resolveOrderItems(order.id, [{ index, sku_code: skuCode, qty }]);
      await loadAll(detail?.thread.id);
      setToast({
        type: "ok",
        text: `Resolved item to ${skuCode} -> Status: ${res.status}`,
      });
    } catch (err: unknown) {
      setToast({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to resolve item",
      });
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
  const safeCreditLimit = creditLimit > 0 ? creditLimit : 1;
  const outstanding = creditCheck?.outstanding_balance ?? detail?.customer?.outstanding_balance ?? 0;
  const orderTotal = latestOrder?.total_amount || 0;
  const usedPct = Math.min(100, Math.round((outstanding / safeCreditLimit) * 100));
  const orderPct = Math.min(100 - usedPct, Math.round((orderTotal / safeCreditLimit) * 100));

  return (
    <div className="flex min-h-dvh flex-col bg-[#f6f6f4] pb-20 text-zinc-900 md:pb-0 lg:h-dvh">
      <AppHeader health={health} onRefresh={() => loadAll()} />

      {/* Demo Cases Strip */}
      <div className="border-b border-zinc-200 bg-zinc-50">
        <div className="mx-auto flex w-full max-w-[1680px] flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-600">
              <Zap className="h-3.5 w-3.5 text-zinc-700" /> Demo Cases:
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
                  className={`touch-target inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                    done
                      ? "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]"
                      : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100"
                  }`}
                >
                  {done ? (
                    <CheckCircle2 className="h-3 w-3 text-[#1f6f4a]" />
                  ) : (
                    <Play className="h-2.5 w-2.5 text-zinc-600" />
                  )}
                  {running ? "Running..." : dc.short}
                </button>
              );
            })}
          </div>

          <button
            disabled={busyAction !== null}
            onClick={handleRunAllCases}
            className="touch-target inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {busyAction === "run_all" ? "Running All 6..." : "Run Full 6-Case Demo"}
          </button>
        </div>
      </div>

      {/* Mobile/Tablet Pane Switcher (< lg) */}
      <div className="grid grid-cols-3 gap-1 border-b border-zinc-200 bg-white p-2 lg:hidden">
        {(
          [
            ["threads", `Threads (${threads.length})`],
            ["chat", "Conversation"],
            ["agent", "Agent & Approve"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setMobilePane(key)}
            className={`touch-target rounded-md border px-2 py-2 text-xs font-semibold ${
              mobilePane === key
                ? "border-zinc-900 bg-zinc-900 text-white"
                : "border-zinc-200 bg-zinc-50 text-zinc-700"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {toast && (
        <div
          className={`flex items-center justify-between border-b px-4 py-2 text-xs font-medium sm:px-6 lg:px-8 ${
            toast.type === "ok"
              ? "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]"
              : "border-red-300 bg-[#fef2f2] text-[#991b1b]"
          }`}
        >
          <span>{toast.text}</span>
          <button onClick={() => setToast(null)} className="ml-3 shrink-0 text-[11px] underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Responsive 3-Pane Workspace */}
      <div className="mx-auto grid min-h-0 w-full max-w-[1680px] flex-1 grid-cols-1 lg:grid-cols-12">
        {/* LEFT PANE: Buyer Threads */}
        <aside
          className={`${
            mobilePane === "threads" ? "flex" : "hidden"
          } lg:flex lg:col-span-3 flex-col border-r border-zinc-200 bg-white min-h-0`}
        >
          <div className="border-b border-zinc-200 p-3 space-y-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search buyer or SKU..."
                className="touch-target w-full rounded-md border border-zinc-300 bg-zinc-50 py-1.5 pl-8 pr-3 text-xs text-zinc-900 placeholder-zinc-400 focus:border-zinc-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-4 gap-1 rounded-md border border-zinc-200 bg-zinc-100 p-0.5 text-[10px] font-semibold">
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
                  className={`touch-target rounded py-1 transition ${
                    statusFilter === key
                      ? "bg-white text-zinc-900 border border-zinc-200"
                      : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-zinc-200">
            {filteredThreads.map((t) => {
              const active = t.id === selectedId;
              const bizName = t.customer?.business_name || t.title;
              return (
                <button
                  key={t.id}
                  onClick={() => selectThread(t.id)}
                  className={`touch-target w-full px-3.5 py-3 text-left transition ${
                    active
                      ? "bg-zinc-100 border-l-2 border-zinc-900"
                      : "hover:bg-zinc-50"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-zinc-300 bg-zinc-100 text-[11px] font-bold text-zinc-800">
                      {initials(bizName)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-semibold text-zinc-900">
                          {bizName}
                        </span>
                        {t.latest_message && formatBadge(t.latest_message.input_format)}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-medium uppercase text-zinc-600">
                          {t.latest_message?.detected_language || t.customer?.preferred_language || "hinglish"}
                        </span>
                        {t.latest_message?.gatekeeper_decision && (
                          <span
                            className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                              t.latest_message.gatekeeper_decision === "CONTINUE_THREAD"
                                ? "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]"
                                : "border-zinc-200 bg-zinc-100 text-zinc-600"
                            }`}
                          >
                            <GitBranch className="h-2.5 w-2.5" />
                            {t.latest_message.gatekeeper_decision === "CONTINUE_THREAD"
                              ? "CONTEXT"
                              : "NEW"}
                          </span>
                        )}
                      </div>

                      <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-zinc-600">
                        {t.latest_message?.preview || t.summary}
                      </p>

                      <div className="mt-2 flex items-center justify-between">
                        {t.latest_order ? statusPill(t.latest_order.status) : <span />}
                        {t.latest_order && (
                          <span className="text-xs font-bold text-zinc-900">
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
              <div className="p-6 text-center text-xs text-zinc-500">
                No matching buyer threads.
              </div>
            )}
          </div>
        </aside>

        {/* CENTER PANE: WhatsApp Conversation + Multimodal Simulator */}
        <main
          className={`${
            mobilePane === "chat" ? "flex" : "hidden"
          } lg:flex lg:col-span-4 flex-col border-r border-zinc-200 min-h-[60dvh] lg:min-h-0`}
        >
          <div className="flex items-center justify-between border-b border-zinc-200 bg-white px-4 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-zinc-300 bg-zinc-100 text-xs font-bold text-zinc-800">
                {initials(detail?.customer?.business_name || "KO")}
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-zinc-900">
                  {detail?.customer?.business_name || "Select a Buyer Thread"}
                </div>
                <div className="truncate text-[11px] text-zinc-500">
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
                          ? "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]"
                          : "border-zinc-300 bg-white text-zinc-700"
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
                    className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs border ${
                      m.direction === "outbound"
                        ? "bg-[#e7f3ec] border-[#b7d9c6] text-zinc-900"
                        : "bg-white border-zinc-200 text-zinc-900"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px] text-zinc-500">
                      <div className="flex items-center gap-1.5">
                        {formatBadge(m.input_format)}
                        <span className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 uppercase text-zinc-600">
                          {m.detected_language}
                        </span>
                      </div>
                      <span>
                        {new Date(m.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap leading-relaxed text-[13px] text-zinc-900">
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
            className="border-t border-zinc-200 bg-white p-3 space-y-2"
          >
            <div className="flex flex-wrap gap-1">
              {QUICK_PROMPTS.map((qp, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setSimText(qp)}
                  className="truncate max-w-[200px] rounded border border-zinc-200 bg-zinc-50 px-2 py-1 text-[10px] text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                >
                  &ldquo;{qp}&rdquo;
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <select
                value={simBuyer}
                onChange={(e) => setSimBuyer(e.target.value)}
                className="touch-target flex-1 rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
              >
                {customers.length > 0 ? (
                  customers.map((c) => (
                    <option key={c.id} value={`${c.phone_jid}|${c.name}`}>
                      {c.name} ({c.business_name} · {c.preferred_language.toUpperCase()})
                    </option>
                  ))
                ) : (
                  <>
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
                  </>
                )}
              </select>
              <select
                value={simFormat}
                onChange={(e) => setSimFormat(e.target.value)}
                className="touch-target rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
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
                className="touch-target flex cursor-pointer items-center justify-center rounded-md border border-zinc-300 bg-zinc-50 px-2.5 py-2 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              >
                <Paperclip className="h-4 w-4" />
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => setSimFile(e.target.files?.[0] || null)}
                />
              </label>
              {simFile && (
                <button
                  type="button"
                  title="Remove attached file"
                  onClick={() => {
                    setSimFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = "";
                  }}
                  className="touch-target inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-zinc-100 px-2 py-2 text-[11px] text-zinc-700 hover:bg-zinc-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <input
                type="text"
                value={simText}
                onChange={(e) => setSimText(e.target.value)}
                placeholder={
                  simFile
                    ? `Attached: ${simFile.name} (optional caption...)`
                    : "Send Hinglish/Marathi order or follow-up..."
                }
                className="touch-target flex-1 rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder-zinc-400 focus:border-zinc-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busyAction === "simulate"}
                className="touch-target inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" /> Send
              </button>
            </div>
          </form>
        </main>

        {/* RIGHT PANE: Agent Decision Intelligence & Approval */}
        <section
          className={`${
            mobilePane === "agent" ? "flex" : "hidden"
          } lg:flex lg:col-span-5 flex-col overflow-y-auto bg-[#f6f6f4] p-4 space-y-3.5 min-h-0`}
        >
          {!latestOrder ? (
            <div className="flex h-full items-center justify-center text-xs text-zinc-500">
              Select a buyer thread or click a Demo Case above to inspect the full SIE + Gemini pipeline.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-zinc-200 bg-white p-2.5">
                {(detail?.traces || []).map((tr, i) => (
                  <React.Fragment key={tr.id}>
                    <div className="rounded border border-zinc-200 bg-zinc-50 px-2 py-1 text-[10px]">
                      <div className="font-semibold text-zinc-900">{tr.step_name}</div>
                      <div className="text-zinc-500">
                        {tr.provider} · {tr.latency_ms}ms
                      </div>
                    </div>
                    {i < (detail?.traces.length || 0) - 1 && (
                      <span className="text-zinc-400">→</span>
                    )}
                  </React.Fragment>
                ))}
              </div>

              <div className="rounded-lg border border-zinc-200 bg-white p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-700">
                    <GitBranch className="h-3.5 w-3.5" /> Context Gatekeeper Agent
                  </span>
                  <span
                    className={`rounded border px-2 py-0.5 text-[11px] font-bold ${
                      latestInbound?.gatekeeper_decision === "CONTINUE_THREAD"
                        ? "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]"
                        : "border-zinc-300 bg-zinc-100 text-zinc-800"
                    }`}
                  >
                    {latestInbound?.gatekeeper_decision || "NEW_CHAT"} ·{" "}
                    {Math.round((latestInbound?.gatekeeper_confidence || 0.9) * 100)}%
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">
                  {latestInbound?.gatekeeper_reason ||
                    "Evaluated thread continuity before injecting conversation context."}
                </p>
              </div>

              <div className="rounded-lg border border-zinc-200 bg-white p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-700">
                    SIE Embeddings + Reranker Match
                  </span>
                  <span className="text-sm font-extrabold text-zinc-900">
                    {formatCurrency(latestOrder.total_amount)}
                  </span>
                </div>

                {(latestOrder.structured_json.items || []).map((item, idx) => (
                  <div
                    key={idx}
                    className="rounded-md border border-zinc-200 bg-zinc-50 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-zinc-600">
                        &ldquo;{item.raw_name}&rdquo; × {item.qty}
                      </span>
                      <span
                        className={`font-bold ${
                          item.status === "matched" ? "text-[#1f6f4a]" : "text-[#92400e]"
                        }`}
                      >
                        {Math.round((item.confidence || 0) * 100)}% match
                      </span>
                    </div>

                    {item.status === "matched" ? (
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono text-[11px] font-bold text-zinc-900">
                            {item.sku_code}
                          </span>{" "}
                          <span className="text-zinc-700">{item.name}</span>
                          {item.fill_status === "partial_fill" && (
                            <span className="ml-1.5 rounded border border-amber-300 bg-[#fef9ee] px-1.5 py-0.5 text-[10px] text-[#92400e]">
                              Partial: {item.filled_qty}/{item.qty}
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 font-bold text-zinc-900">
                          {formatCurrency(item.line_total || 0)}
                        </span>
                      </div>
                    ) : (
                      <div className="mt-1.5 space-y-2">
                        <div className="flex items-start gap-1.5 text-[#92400e]">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>Ask instead of guessing: {item.clarification_question}</span>
                        </div>
                        {latestOrder.status !== "approved" && latestOrder.status !== "rejected" && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(item.candidates || []).map((cand) => (
                              <button
                                key={cand.sku_code}
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() => handleResolveCandidate(idx, cand.sku_code, item.qty)}
                                className="rounded border border-zinc-300 bg-white px-2 py-1 text-[10px] font-semibold text-zinc-800 hover:border-[#1f6f4a] hover:bg-[#eef6f1] hover:text-[#14532d] disabled:opacity-40"
                              >
                                Use {cand.sku_code} ({Math.round(cand.confidence * 100)}%)
                              </button>
                            ))}
                            {catalog.length > 0 && (
                              <select
                                defaultValue=""
                                disabled={busyAction !== null}
                                onChange={(e) => {
                                  if (e.target.value) {
                                    handleResolveCandidate(idx, e.target.value, item.qty);
                                    e.target.value = "";
                                  }
                                }}
                                className="rounded border border-zinc-300 bg-white px-2 py-1 text-[10px] text-zinc-700"
                              >
                                <option value="">Pick any SKU...</option>
                                {catalog.map((s) => (
                                  <option key={s.sku_code} value={s.sku_code}>
                                    {s.sku_code} — {s.name}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
                      <div
                        className={`h-full transition-all ${
                          item.status === "matched" ? "bg-[#1f6f4a]" : "bg-[#b45309]"
                        }`}
                        style={{ width: `${Math.round((item.confidence || 0) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-lg border border-zinc-200 bg-white p-3.5 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-700">
                    Rules & Credit Utilization
                  </span>
                  <span className="text-[11px] text-zinc-600">
                    Limit {formatCurrency(creditLimit)} · Avail{" "}
                    <strong className="text-zinc-900">
                      {formatCurrency(Math.max(0, creditLimit - outstanding))}
                    </strong>
                  </span>
                </div>

                <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 flex">
                  <div
                    className="bg-zinc-500"
                    style={{ width: `${usedPct}%` }}
                    title={`Existing Outstanding: ${formatCurrency(outstanding)}`}
                  />
                  <div
                    className={
                      latestOrder.status === "held_credit" ? "bg-[#991b1b]" : "bg-[#1f6f4a]"
                    }
                    style={{ width: `${orderPct}%` }}
                    title={`This Order: ${formatCurrency(orderTotal)}`}
                  />
                </div>
                <p className="text-zinc-700">{latestOrder.rule_explanation}</p>
              </div>

              <div className="rounded-lg border border-zinc-200 bg-white p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-700">
                    {latestOrder.guard_status === "PASS" ? (
                      <ShieldCheck className="h-4 w-4 text-[#1f6f4a]" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 text-[#991b1b]" />
                    )}
                    SIE Guard & Multilingual WhatsApp Reply
                  </span>
                  <span
                    className={`rounded border px-2 py-0.5 text-[10px] font-bold ${
                      latestOrder.guard_status === "PASS"
                        ? "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]"
                        : "border-red-300 bg-[#fef2f2] text-[#991b1b]"
                    }`}
                  >
                    {latestOrder.guard_status}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500">{latestOrder.guard_reason}</p>

                <textarea
                  rows={3}
                  value={replyDraft}
                  onChange={(e) => setReplyDraft(e.target.value)}
                  className="w-full rounded-md border border-zinc-300 bg-zinc-50 p-2.5 text-xs text-zinc-900 focus:border-zinc-600 focus:outline-none"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    disabled={
                      busyAction !== null ||
                      latestOrder.status === "approved" ||
                      latestOrder.status === "rejected"
                    }
                    onClick={handleApprove}
                    className="touch-target inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#1f6f4a] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#195a3c] disabled:opacity-40"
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
                    className="touch-target inline-flex items-center gap-1 rounded-md border border-red-300 bg-[#fef2f2] px-3 py-2 text-xs font-semibold text-[#991b1b] hover:bg-red-100 disabled:opacity-40"
                  >
                    <XCircle className="h-4 w-4" /> Reject
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-zinc-200 bg-white p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-700">
                    Structured Order JSON
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={copyJson}
                      className="touch-target inline-flex items-center gap-1 text-[11px] text-zinc-600 hover:text-zinc-900"
                    >
                      {copiedJson ? (
                        <>
                          <Check className="h-3 w-3 text-[#1f6f4a]" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> Copy
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => setShowJson((v) => !v)}
                      className="touch-target text-[11px] font-medium text-zinc-900 underline"
                    >
                      {showJson ? "Hide JSON" : "Expand JSON"}
                    </button>
                  </div>
                </div>
                {showJson && (
                  <pre className="mt-2 max-h-64 overflow-auto rounded-md border border-zinc-200 bg-zinc-50 p-3 text-[11px] text-zinc-800">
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
