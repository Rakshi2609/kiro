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
import { PaginationBar } from "@/components/PaginationBar";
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
    <span className="inline-flex items-center gap-1 rounded border border-[#E2DFD7] bg-[#F7F6F2] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#525651]">
      {icon} {label}
    </span>
  );
}

function statusPill(status: string) {
  const map: Record<string, string> = {
    pending_approval: "border-[#E6C999] bg-[#FAF3E6] text-[#9A5B13]",
    approved: "border-[#B9D6C9] bg-[#ECF5F0] text-[#1B4D3E]",
    held_credit: "border-red-300 bg-[#FEF2F2] text-[#991B1B]",
    needs_clarification: "border-[#D8D3C8] bg-[#EFECE4] text-[#525651]",
    clarification_sent: "border-[#E2DFD7] bg-[#F7F6F2] text-[#525651]",
    rejected: "border-[#E2DFD7] bg-[#F7F6F2] text-[#525651]",
  };
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide ${
        map[status] || "border-[#E2DFD7] bg-[#F7F6F2] text-[#525651]"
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
  const [rightTab, setRightTab] = useState<"review" | "json">("review");
  const [showDemoMenu, setShowDemoMenu] = useState(false);
  const [showTraces, setShowTraces] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);

  // Mobile/Tablet pane selector (< lg)
  const [mobilePane, setMobilePane] = useState<"threads" | "chat" | "agent">("chat");

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "action" | "held" | "approved">("all");
  const [threadPage, setThreadPage] = useState(1);

  const [simBuyer, setSimBuyer] = useState("919820112233@s.whatsapp.net|Rajesh Sharma");
  const [customers, setCustomers] = useState<CustomerLedger[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [simFormat, setSimFormat] = useState("text");
  const [simText, setSimText] = useState("");
  const [simFile, setSimFile] = useState<File | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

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

  useEffect(() => {
    setThreadPage(1);
  }, [statusFilter, searchQuery]);

  const pagedThreads = useMemo(() => {
    const start = (threadPage - 1) * 7;
    return filteredThreads.slice(start, start + 7);
  }, [filteredThreads, threadPage]);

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
    <div className="flex min-h-dvh flex-col bg-[#F7F6F2] pb-20 text-[#161816] md:pb-0 lg:h-dvh">
      <AppHeader health={health} onRefresh={() => loadAll()} />

      {/* Compact Demo Cases Bar */}
      <div className="relative border-b border-[#E2DFD7] bg-[#EFECE4]/70">
        <div className="mx-auto flex w-full max-w-[1680px] items-center justify-between gap-3 px-5 py-2 sm:px-8 lg:px-12">
          <div className="relative flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowDemoMenu((v) => !v)}
              className="touch-target inline-flex items-center gap-2 rounded-md border border-[#D4CFC4] bg-white px-3 py-1.5 text-xs font-semibold text-[#161816] transition hover:border-[#005588]"
            >
              <Zap className="h-3.5 w-3.5 text-[#005588]" />
              <span>
                Demo Scenarios ({Object.keys(completedCases).length}/{DEMO_CASES.length})
              </span>
            </button>

            {showDemoMenu && (
              <div className="absolute left-0 top-full z-30 mt-1.5 w-72 rounded-lg border border-[#D4CFC4] bg-white p-1.5">
                {DEMO_CASES.map((dc) => {
                  const done = completedCases[dc.id];
                  const running = busyAction === dc.id;
                  return (
                    <button
                      key={dc.id}
                      disabled={busyAction !== null}
                      onClick={() => {
                        setShowDemoMenu(false);
                        handleDemoCase(dc.id);
                      }}
                      className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-xs transition hover:bg-[#F7F6F2] disabled:opacity-50"
                    >
                      <div>
                        <div className="font-semibold text-[#161816]">
                          {running ? "Running..." : dc.short}
                        </div>
                        <div className="text-[10px] text-[#525651]">{dc.hint}</div>
                      </div>
                      {done ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1B4D3E]" />
                      ) : (
                        <Play className="h-3.5 w-3.5 shrink-0 text-[#005588]" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            disabled={busyAction !== null}
            onClick={handleRunAllCases}
            className="touch-target inline-flex items-center gap-1.5 rounded-md bg-[#005588] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#00446E] disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {busyAction === "run_all" ? "Running All 6..." : "Run Full 6-Case Demo"}
          </button>
        </div>
      </div>

      {/* Mobile/Tablet Pane Switcher (< lg) */}
      <div className="grid grid-cols-3 gap-1 border-b border-[#E2DFD7] bg-white p-2 lg:hidden">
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
            className={`touch-target rounded-md border px-2 py-2 text-xs font-semibold transition ${
              mobilePane === key
                ? "border-[#005588] bg-[#005588] text-white"
                : "border-[#E2DFD7] bg-[#F7F6F2] text-[#525651]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`animate-fade-up fixed bottom-20 right-4 z-50 flex max-w-md items-start gap-3 rounded-lg border px-4 py-3 text-xs font-medium shadow-sm md:bottom-5 md:right-5 ${
            toast.type === "ok"
              ? "border-[#B9D6C9] border-l-4 border-l-[#1B4D3E] bg-white text-[#161816]"
              : "border-red-300 border-l-4 border-l-[#991B1B] bg-white text-[#991B1B]"
          }`}
        >
          {toast.type === "ok" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4D3E]" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#991B1B]" />
          )}
          <span className="flex-1 leading-relaxed">{toast.text}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
            className="shrink-0 text-[#525651] transition hover:text-[#161816]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Responsive 3-Pane Workspace */}
      <div className="mx-auto grid min-h-0 w-full max-w-[1680px] flex-1 grid-cols-1 lg:grid-cols-12">
        {/* LEFT PANE: Buyer Threads */}
        <aside
          className={`${
            mobilePane === "threads" ? "flex" : "hidden"
          } lg:flex lg:col-span-3 flex-col border-r border-[#E2DFD7] bg-white min-h-0`}
        >
          <div className="space-y-2.5 border-b border-[#E2DFD7] p-3.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#525651]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search buyer or SKU..."
                className="touch-target w-full rounded-md border border-[#D4CFC4] bg-[#F7F6F2] py-1.5 pl-8 pr-3 text-xs text-[#161816] placeholder-[#8E928E] focus:border-[#005588] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-4 gap-1 rounded-md border border-[#E2DFD7] bg-[#F1EFE9] p-0.5 text-[10px] font-semibold">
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
                      ? "border border-[#D4CFC4] bg-white text-[#161816]"
                      : "text-[#525651] hover:text-[#161816]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 divide-y divide-[#E2DFD7] overflow-y-auto">
            {pagedThreads.map((t) => {
              const active = t.id === selectedId;
              const bizName = t.customer?.business_name || t.title;
              return (
                <button
                  key={t.id}
                  onClick={() => selectThread(t.id)}
                  className={`touch-target w-full px-3.5 py-3 text-left transition ${
                    active
                      ? "border-l-2 border-l-[#005588] bg-[#EDF5FA]/60"
                      : "hover:bg-[#F7F6F2]"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-display text-[11px] font-bold ${
                        active
                          ? "border-[#005588] bg-[#005588] text-white"
                          : "border-[#D4CFC4] bg-[#F1EFE9] text-[#161816]"
                      }`}
                    >
                      {initials(bizName)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-semibold text-[#161816]">
                          {bizName}
                        </span>
                        {t.latest_message && formatBadge(t.latest_message.input_format)}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className="rounded border border-[#E2DFD7] bg-[#F7F6F2] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-[#525651]">
                          {t.latest_message?.detected_language || t.customer?.preferred_language || "hinglish"}
                        </span>
                        {t.latest_message?.gatekeeper_decision && (
                          <span
                            className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                              t.latest_message.gatekeeper_decision === "CONTINUE_THREAD"
                                ? "border-[#B9D6C9] bg-[#ECF5F0] text-[#1B4D3E]"
                                : "border-[#E2DFD7] bg-[#F1EFE9] text-[#525651]"
                            }`}
                          >
                            <GitBranch className="h-2.5 w-2.5" />
                            {t.latest_message.gatekeeper_decision === "CONTINUE_THREAD"
                              ? "CONTEXT"
                              : "NEW"}
                          </span>
                        )}
                      </div>

                      <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-[#525651]">
                        {t.latest_message?.preview || t.summary}
                      </p>

                      <div className="mt-2 flex items-center justify-between">
                        {t.latest_order ? statusPill(t.latest_order.status) : <span />}
                        {t.latest_order && (
                          <span className="font-mono text-xs font-bold tabular-nums text-[#161816]">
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
              <div className="p-6 text-center text-xs text-[#525651]">
                No matching buyer threads.
              </div>
            )}
          </div>
          <PaginationBar
            page={threadPage}
            totalItems={filteredThreads.length}
            pageSize={7}
            onPageChange={setThreadPage}
          />
        </aside>

        {/* CENTER PANE: WhatsApp Conversation + Multimodal Simulator */}
        <main
          className={`${
            mobilePane === "chat" ? "flex" : "hidden"
          } lg:flex lg:col-span-4 flex-col border-r border-[#E2DFD7] min-h-[60dvh] lg:min-h-0`}
        >
          <div className="flex items-center justify-between border-b border-[#E2DFD7] bg-white px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1B4D3E] font-display text-xs font-bold text-white">
                {initials(detail?.customer?.business_name || "KO")}
              </div>
              <div className="min-w-0">
                <div className="truncate font-display text-xs font-bold text-[#161816]">
                  {detail?.customer?.business_name || "Select a Buyer Thread"}
                </div>
                <div className="truncate font-mono text-[10px] text-[#525651]">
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
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                        m.gatekeeper_decision === "CONTINUE_THREAD"
                          ? "border-[#B9D6C9] bg-[#ECF5F0] text-[#1B4D3E]"
                          : "border-[#D4CFC4] bg-white text-[#525651]"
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
                    className={`max-w-[92%] rounded-xl border px-3.5 py-2.5 text-xs ${
                      m.direction === "outbound"
                        ? "border-[#B9D6C9] bg-[#DCF2E6] text-[#161816]"
                        : "border-[#DED9CE] bg-white text-[#161816]"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px] text-[#525651]">
                      <div className="flex items-center gap-1.5">
                        {formatBadge(m.input_format)}
                        <span className="rounded border border-[#E2DFD7] bg-[#F7F6F2] px-1.5 py-0.5 font-mono uppercase text-[#525651]">
                          {m.detected_language}
                        </span>
                      </div>
                      <span className="font-mono">
                        {new Date(m.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-[#161816]">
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
            className="space-y-2 border-t border-[#E2DFD7] bg-white p-3.5"
          >
            {showTemplates && (
              <div className="flex flex-wrap gap-1.5 pb-1">
                {QUICK_PROMPTS.map((qp, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setSimText(qp);
                      setShowTemplates(false);
                    }}
                    className="max-w-[220px] truncate rounded border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-1 text-[11px] text-[#525651] transition hover:border-[#005588] hover:bg-[#EDF5FA] hover:text-[#161816]"
                  >
                    &ldquo;{qp}&rdquo;
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              <select
                value={simBuyer}
                onChange={(e) => setSimBuyer(e.target.value)}
                className="touch-target flex-1 rounded-md border border-[#D4CFC4] bg-white px-2.5 py-1.5 text-xs text-[#161816] focus:border-[#005588] focus:outline-none"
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
                className="touch-target rounded-md border border-[#D4CFC4] bg-white px-2.5 py-1.5 text-xs text-[#161816] focus:border-[#005588] focus:outline-none"
              >
                <option value="text">Text</option>
                <option value="voice">Voice (.ogg/.wav)</option>
                <option value="image">Chit Photo</option>
                <option value="pdf">PDF PO</option>
              </select>
              <button
                type="button"
                onClick={() => setShowTemplates((v) => !v)}
                className={`touch-target rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition ${
                  showTemplates
                    ? "border-[#005588] bg-[#EDF5FA] text-[#005588]"
                    : "border-[#D4CFC4] bg-[#F7F6F2] text-[#525651] hover:text-[#161816]"
                }`}
              >
                Templates
              </button>
            </div>

            <div className="flex items-center gap-2">
              <label
                title="Attach audio, photo, or PDF"
                className="touch-target flex cursor-pointer items-center justify-center rounded-md border border-[#D4CFC4] bg-[#F7F6F2] px-2.5 py-2 text-[#525651] transition hover:border-[#005588] hover:text-[#161816]"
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
                  className="touch-target inline-flex items-center gap-1 rounded-md border border-[#D4CFC4] bg-[#EFECE4] px-2 py-2 text-[11px] text-[#161816] hover:bg-[#E2DFD7]"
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
                className="touch-target flex-1 rounded-md border border-[#D4CFC4] bg-white px-3 py-2 text-xs text-[#161816] placeholder-[#8E928E] focus:border-[#005588] focus:outline-none"
              />
              <button
                type="submit"
                disabled={busyAction === "simulate"}
                className="touch-target inline-flex items-center gap-1.5 rounded-md bg-[#005588] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#00446E] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" /> Send
              </button>
            </div>
          </form>
        </main>

        {/* RIGHT PANE: Agent Decision Intelligence & Sticky Approval Dock */}
        <section
          className={`${
            mobilePane === "agent" ? "flex" : "hidden"
          } lg:flex lg:col-span-5 flex-col bg-[#F7F6F2] min-h-0`}
        >
          {!latestOrder ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
              <div className="font-display text-base font-semibold text-[#161816]">
                No order selected
              </div>
              <p className="max-w-xs text-xs leading-relaxed text-[#525651]">
                Select a buyer thread on the left or run a demo scenario to inspect SKU matching,
                credit rules, and SIE Guard verification.
              </p>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => handleDemoCase("case1_hinglish_text")}
                className="mt-1 inline-flex items-center gap-1.5 rounded-md bg-[#005588] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#00446E] disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" /> Run Case 1 (Hinglish Text)
              </button>
            </div>
          ) : (
            <>
              {/* Top Tab & Gatekeeper Summary Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DFD7] bg-white px-4 py-2.5">
                <div className="flex items-center gap-4 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setRightTab("review")}
                    className={`relative py-1 transition ${
                      rightTab === "review"
                        ? "text-[#161816] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[2px] after:bg-[#005588]"
                        : "text-[#525651] hover:text-[#161816]"
                    }`}
                  >
                    Order Review
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightTab("json")}
                    className={`relative py-1 transition ${
                      rightTab === "json"
                        ? "text-[#161816] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[2px] after:bg-[#005588]"
                        : "text-[#525651] hover:text-[#161816]"
                    }`}
                  >
                    Raw JSON
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      latestInbound?.gatekeeper_decision === "CONTINUE_THREAD"
                        ? "border-[#B9D6C9] bg-[#ECF5F0] text-[#1B4D3E]"
                        : "border-[#D4CFC4] bg-[#F1EFE9] text-[#161816]"
                    }`}
                  >
                    <GitBranch className="h-3 w-3" />
                    {latestInbound?.gatekeeper_decision || "NEW_CHAT"} ·{" "}
                    {Math.round((latestInbound?.gatekeeper_confidence || 0.9) * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowTraces((v) => !v)}
                    className="rounded border border-[#E2DFD7] bg-[#F7F6F2] px-2 py-0.5 font-mono text-[10px] font-medium text-[#525651] hover:text-[#161816]"
                  >
                    {showTraces ? "Hide Traces" : `Traces (${detail?.traces?.length || 0})`}
                  </button>
                </div>
              </div>

              {/* Scrollable Middle Inspection Area */}
              <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
                {showTraces && (
                  <div className="space-y-2.5 rounded-lg border border-[#E2DFD7] bg-white p-3.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(detail?.traces || []).map((tr, i) => (
                        <React.Fragment key={tr.id}>
                          <div className="rounded border border-[#E2DFD7] bg-[#F7F6F2] px-2 py-1 text-[10px]">
                            <div className="font-semibold text-[#161816]">{tr.step_name}</div>
                            <div className="font-mono text-[#525651]">
                              {tr.provider} · {tr.latency_ms}ms
                            </div>
                          </div>
                          {i < (detail?.traces.length || 0) - 1 && (
                            <span className="text-[#8E928E]">→</span>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                    <p className="text-[11px] leading-relaxed text-[#525651]">
                      {latestInbound?.gatekeeper_reason ||
                        "Evaluated thread continuity before injecting conversation context."}
                    </p>
                  </div>
                )}

                {rightTab === "review" ? (
                  <>
                    <div className="space-y-2.5 rounded-lg border border-[#E2DFD7] bg-white p-4">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#525651]">
                          SIE Embeddings + Reranker Match
                        </span>
                        <span className="font-display text-base font-bold tabular-nums text-[#161816]">
                          {formatCurrency(latestOrder.total_amount)}
                        </span>
                      </div>

                      {(latestOrder.structured_json.items || []).map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-md border border-[#E2DFD7] bg-[#F7F6F2] p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] text-[#525651]">
                              &ldquo;{item.raw_name}&rdquo; × {item.qty}
                            </span>
                            <span
                              className={`font-mono font-bold tabular-nums ${
                                item.status === "matched" ? "text-[#1B4D3E]" : "text-[#9A5B13]"
                              }`}
                            >
                              {Math.round((item.confidence || 0) * 100)}% match
                            </span>
                          </div>

                          {item.status === "matched" ? (
                            <div className="mt-1 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <span className="font-mono text-[11px] font-bold text-[#005588]">
                                  {item.sku_code}
                                </span>{" "}
                                <span className="text-[#161816]">{item.name}</span>
                                {item.fill_status === "partial_fill" && (
                                  <span className="ml-1.5 rounded border border-[#E6C999] bg-[#FAF3E6] px-1.5 py-0.5 font-mono text-[10px] text-[#9A5B13]">
                                    Partial: {item.filled_qty}/{item.qty}
                                  </span>
                                )}
                              </div>
                              <span className="shrink-0 font-mono font-bold tabular-nums text-[#161816]">
                                {formatCurrency(item.line_total || 0)}
                              </span>
                            </div>
                          ) : (
                            <div className="mt-1.5 space-y-2">
                              <div className="flex items-start gap-1.5 text-[#9A5B13]">
                                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span>Ask instead of guessing: {item.clarification_question}</span>
                              </div>
                              {latestOrder.status !== "approved" &&
                                latestOrder.status !== "rejected" && (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {(item.candidates || []).map((cand) => (
                                      <button
                                        key={cand.sku_code}
                                        type="button"
                                        disabled={busyAction !== null}
                                        onClick={() =>
                                          handleResolveCandidate(idx, cand.sku_code, item.qty)
                                        }
                                        className="rounded border border-[#D4CFC4] bg-white px-2 py-1 font-mono text-[10px] font-semibold text-[#161816] transition hover:border-[#1B4D3E] hover:bg-[#ECF5F0] hover:text-[#1B4D3E] disabled:opacity-40"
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
                                        className="rounded border border-[#D4CFC4] bg-white px-2 py-1 text-[10px] text-[#161816]"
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

                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E2DFD7]">
                            <div
                              className={`h-full transition-all duration-500 ${
                                item.status === "matched" ? "bg-[#1B4D3E]" : "bg-[#9A5B13]"
                              }`}
                              style={{ width: `${Math.round((item.confidence || 0) * 100)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-2 rounded-lg border border-[#E2DFD7] bg-white p-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#525651]">
                          Rules &amp; Credit Utilization
                        </span>
                        <span className="font-mono text-[11px] text-[#525651]">
                          Limit {formatCurrency(creditLimit)} · Avail{" "}
                          <strong className="text-[#161816]">
                            {formatCurrency(Math.max(0, creditLimit - outstanding))}
                          </strong>
                        </span>
                      </div>

                      <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#EFECE4]">
                        <div
                          className="bg-[#525651]"
                          style={{ width: `${usedPct}%` }}
                          title={`Existing Outstanding: ${formatCurrency(outstanding)}`}
                        />
                        <div
                          className={
                            latestOrder.status === "held_credit" ? "bg-[#991B1B]" : "bg-[#005588]"
                          }
                          style={{ width: `${orderPct}%` }}
                          title={`This Order: ${formatCurrency(orderTotal)}`}
                        />
                      </div>
                      <p className="text-[#525651]">{latestOrder.rule_explanation}</p>
                    </div>
                  </>
                ) : (
                  <div className="space-y-3 rounded-lg border border-[#E2DFD7] bg-white p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#525651]">
                        Structured Order JSON
                      </span>
                      <button
                        onClick={copyJson}
                        className="touch-target inline-flex items-center gap-1 text-[11px] font-medium text-[#525651] hover:text-[#161816]"
                      >
                        {copiedJson ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#1B4D3E]" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" /> Copy JSON
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="max-h-[420px] overflow-auto rounded-md bg-[#161816] p-4 font-mono text-[11px] leading-relaxed text-[#F7F6F2]">
                      {JSON.stringify(latestOrder.structured_json, null, 2)}
                    </pre>
                  </div>
                )}
              </div>

              {/* Sticky Bottom Reply & Approve Dock */}
              <div className="space-y-2.5 border-t border-[#E2DFD7] bg-white p-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-[#525651]">
                    {latestOrder.guard_status === "PASS" ? (
                      <ShieldCheck className="h-4 w-4 text-[#1B4D3E]" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 text-[#991B1B]" />
                    )}
                    SIE Guard &amp; WhatsApp Reply
                  </span>
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${
                      latestOrder.guard_status === "PASS"
                        ? "border-[#B9D6C9] bg-[#ECF5F0] text-[#1B4D3E]"
                        : "border-red-300 bg-[#FEF2F2] text-[#991B1B]"
                    }`}
                  >
                    {latestOrder.guard_status}
                  </span>
                </div>

                <textarea
                  rows={2}
                  value={replyDraft}
                  onChange={(e) => setReplyDraft(e.target.value)}
                  className="w-full rounded-md border border-[#D4CFC4] bg-[#F7F6F2] p-2.5 text-xs text-[#161816] focus:border-[#005588] focus:bg-white focus:outline-none"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    disabled={
                      busyAction !== null ||
                      latestOrder.status === "approved" ||
                      latestOrder.status === "rejected"
                    }
                    onClick={handleApprove}
                    className="touch-target inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#1B4D3E] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#143B2F] disabled:opacity-40"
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
                    className="touch-target inline-flex items-center gap-1 rounded-md border border-red-300 bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B] transition hover:bg-red-100 disabled:opacity-40"
                  >
                    <XCircle className="h-4 w-4" /> Reject
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
