"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileText,
  GitBranch,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  Package,
  Send,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Users,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { PaginationBar } from "@/components/PaginationBar";
import {
  DailySummary,
  fetchDailySummary,
  fetchHealth,
  getOrdersCsvUrl,
  getOrdersExcelUrl,
  HealthStatus,
  sendDailySummaryWhatsApp,
  sendExcelReportWhatsApp,
} from "@/lib/api";

function formatCurrency(val: number) {
  return `₹${val.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function getLocalTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatBadge(fmt: string) {
  const icon =
    fmt === "voice" ? (
      <Mic className="h-3 w-3" />
    ) : fmt === "image" ? (
      <ImageIcon className="h-3 w-3" />
    ) : fmt === "pdf" ? (
      <FileText className="h-3 w-3" />
    ) : (
      <MessageSquare className="h-3 w-3" />
    );
  const label = fmt === "image" ? "photo" : fmt;
  return (
    <span className="inline-flex items-center gap-1 rounded border border-[#E2DFD7] bg-[#F7F6F2] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#525651]">
      {icon} {label}
    </span>
  );
}

function statusPill(status: string | null) {
  if (!status) return <span className="text-[11px] text-[#8E928E]">—</span>;
  const map: Record<string, string> = {
    pending_approval: "border-[#E6C999] bg-[#FAF3E6] text-[#9A5B13]",
    approved: "border-[#B9D6C9] bg-[#ECF5F0] text-[#1B4D3E]",
    held_credit: "border-red-300 bg-[#FEF2F2] text-[#991B1B]",
    needs_clarification: "border-[#D8D3C8] bg-[#EFECE4] text-[#525651]",
    clarification_sent: "border-[#E2DFD7] bg-[#F7F6F2] text-[#525651]",
    rejected: "border-[#E2DFD7] bg-[#F7F6F2] text-[#525651]",
    superseded: "border-[#E2DFD7] bg-[#F7F6F2] text-[#8E928E]",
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

export default function DailySummaryPage() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [scope, setScope] = useState<"day" | "all">("day");
  const [selectedDate, setSelectedDate] = useState<string>(getLocalTodayIso);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedDigest, setCopiedDigest] = useState(false);
  const [sendingDigest, setSendingDigest] = useState(false);
  const [digestStatus, setDigestStatus] = useState<string | null>(null);
  const [feedPage, setFeedPage] = useState(1);
  const [skuPage, setSkuPage] = useState(1);
  const [actionFilter, setActionFilter] = useState<"all" | "hold" | "approve" | "clarify">("all");
  const [actionPage, setActionPage] = useState(1);
  const [exportFrom, setExportFrom] = useState<string>(getLocalTodayIso);
  const [exportTo, setExportTo] = useState<string>(getLocalTodayIso);
  const [exportPeriod, setExportPeriod] = useState<"all" | "daily" | "weekly" | "monthly">("daily");
  const [sendingExcel, setSendingExcel] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const tzOffsetMinutes = -new Date().getTimezoneOffset();
      const [h, s] = await Promise.all([
        fetchHealth().catch(() => null),
        fetchDailySummary({
          date: selectedDate,
          tzOffsetMinutes,
          scope,
        }),
      ]);
      if (h) setHealth(h);
      setSummary(s);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load daily summary");
    } finally {
      setLoading(false);
    }
  }, [selectedDate, scope]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setFeedPage(1);
    setSkuPage(1);
    setActionPage(1);
  }, [selectedDate, scope]);

  const m = summary?.metrics;
  const b = summary?.breakdowns;
  const alerts = summary?.alerts;
  const incomingFeed = summary?.incoming_feed || [];
  const pagedFeed = incomingFeed.slice((feedPage - 1) * 7, feedPage * 7);
  const topSkus = summary?.top_skus || [];
  const pagedTopSkus = topSkus.slice((skuPage - 1) * 7, skuPage * 7);

  const creditHoldItems = (alerts?.credit_holds || []).map((ch) => ({
    kind: "hold" as const,
    order_id: ch.order_id,
    thread_id: ch.thread_id,
    business_name: ch.business_name,
    amount: ch.total_amount,
    detail: ch.rule_explanation,
    cta: "Review",
  }));
  const pendingApprovalItems = (alerts?.pending_approvals || []).map((pa) => ({
    kind: "approve" as const,
    order_id: pa.order_id,
    thread_id: pa.thread_id,
    business_name: pa.business_name,
    amount: pa.total_amount,
    detail: "Ready for confirmation & dispatch",
    cta: "Confirm",
  }));
  const clarificationItems = (alerts?.clarifications_open || []).map((cl) => ({
    kind: "clarify" as const,
    order_id: cl.order_id,
    thread_id: cl.thread_id,
    business_name: cl.business_name,
    amount: 0,
    detail:
      cl.clarifications.length > 0
        ? cl.clarifications[0]
        : "Awaiting item/quantity details from buyer",
    cta: "Open",
  }));

  const allPendingActions = [...creditHoldItems, ...pendingApprovalItems, ...clarificationItems];
  const filteredActions =
    actionFilter === "all"
      ? allPendingActions
      : allPendingActions.filter((a) => a.kind === actionFilter);
  const pagedActions = filteredActions.slice((actionPage - 1) * 4, actionPage * 4);

  const copyDigest = async () => {
    if (!summary?.eod_digest) return;
    await navigator.clipboard.writeText(summary.eod_digest);
    setCopiedDigest(true);
    setTimeout(() => setCopiedDigest(false), 1800);
  };

  const handleSendDigestWhatsApp = async () => {
    setSendingDigest(true);
    setDigestStatus(null);
    try {
      const tzOffsetMinutes = -new Date().getTimezoneOffset();
      const res = await sendDailySummaryWhatsApp({
        date: selectedDate,
        tzOffsetMinutes,
        scope,
      });
      setDigestStatus(
        res.whatsapp_delivery?.sent
          ? `Sent EOD summary on WhatsApp to ${res.owner_whatsapp_jid}.`
          : `Prepared summary (WhatsApp not sent: ${res.whatsapp_delivery?.reason || "gateway disconnected"}).`
      );
    } catch (err: unknown) {
      setDigestStatus(err instanceof Error ? err.message : "Failed to send WhatsApp digest");
    } finally {
      setSendingDigest(false);
    }
  };

  const handleSendExcelOwner = async () => {
    setSendingExcel(true);
    setDigestStatus(null);
    try {
      const tzOffsetMinutes = -new Date().getTimezoneOffset();
      const res = await sendExcelReportWhatsApp({
        dateFrom: exportFrom,
        dateTo: exportTo,
        period: exportPeriod,
        tzOffsetMinutes,
      });
      if (res.sent) {
        setDigestStatus(`Excel report (${res.filename}) sent on WhatsApp to ${res.target_jid}`);
      } else {
        setDigestStatus(
          res.delivery?.reason || "WhatsApp offline — Excel report generated, send skipped."
        );
      }
    } catch (err: unknown) {
      setDigestStatus(err instanceof Error ? err.message : "Failed to send Excel report to owner");
    } finally {
      setSendingExcel(false);
    }
  };

  return (
    <div className="min-h-dvh overflow-x-hidden bg-[#F7F6F2] pb-24 text-[#161816] md:pb-12">
      <AppHeader health={health} onRefresh={loadData} />

      <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-7 text-left sm:px-6 lg:px-10">
        {/* Header & Date / Scope Controls */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E2DFD7] pb-5">
          <div>
            <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-[#005588]">
              <BarChart3 className="h-4 w-4" /> Operations &amp; EOD Report
            </div>
            <h1 className="mt-1 font-display text-2xl font-semibold text-[#161816] sm:text-3xl">
              Daily Summary — What Came In &amp; Action Items
            </h1>
            <p className="mt-1 text-xs text-[#525651] sm:text-sm">
              Complete breakdown of inbound WhatsApp orders, formats, languages, revenue,
              gatekeeper decisions, stock shortages, and credit alerts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-[#E2DFD7] bg-[#EFECE4] p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setScope("day")}
                className={`tap-target rounded px-3 py-1.5 transition ${
                  scope === "day"
                    ? "border border-[#D4CFC4] bg-white text-[#161816]"
                    : "text-[#525651] hover:text-[#161816]"
                }`}
              >
                By Date
              </button>
              <button
                type="button"
                onClick={() => setScope("all")}
                className={`tap-target rounded px-3 py-1.5 transition ${
                  scope === "all"
                    ? "border border-[#D4CFC4] bg-white text-[#161816]"
                    : "text-[#525651] hover:text-[#161816]"
                }`}
              >
                All Activity
              </button>
            </div>

            {scope === "day" && (
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="tap-target rounded-md border border-[#D4CFC4] bg-white px-3 py-1.5 font-mono text-xs font-medium text-[#161816] focus:border-[#005588] focus:outline-none"
              />
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-300 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]">
            {error}
          </div>
        )}

        {/* TOP ASYMMETRIC BAND: KPIs & Telemetry (7 cols) + Owner EOD Digest (5 cols) */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
          {/* LEFT 7 COLS: KPIs + Visual Breakdowns */}
          <div className="min-w-0 space-y-4 lg:col-span-7">
            {/* Primary Revenue & Volume Row */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              {/* Featured Dark Pine Revenue Card */}
              <div className="flex flex-col justify-between rounded-xl bg-[#1B4D3E] p-4 text-white">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-white/75">
                    Approved Revenue
                  </span>
                  <span className="h-2 w-2 rounded-full bg-white/80" />
                </div>
                <div className="mt-2 font-display text-3xl font-semibold tabular-nums">
                  {m ? formatCurrency(m.approved_value) : "—"}
                </div>
                <div className="mt-2 text-xs text-white/75">
                  {m ? `${m.approved_count} committed to ledger` : "Loading..."}
                </div>
              </div>

              {/* Active Order Value with Visual Mix Bar */}
              <div className="flex flex-col justify-between rounded-xl border border-[#E2DFD7] bg-white p-4">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#525651]">
                    Active Order Value
                  </span>
                  <span className="h-2 w-2 rounded-full bg-[#005588]" />
                </div>
                <div className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#161816]">
                  {m ? formatCurrency(m.total_order_value) : "—"}
                </div>
                <div className="mt-2 space-y-1.5">
                  <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[#EFECE4]">
                    {m && m.total_order_value > 0 && (
                      <>
                        <div
                          className="bg-[#1B4D3E]"
                          style={{ width: `${Math.round((m.approved_value / m.total_order_value) * 100)}%` }}
                        />
                        <div
                          className="bg-[#9A5B13]"
                          style={{ width: `${Math.round((m.pending_approval_value / m.total_order_value) * 100)}%` }}
                        />
                        <div
                          className="bg-[#991B1B]"
                          style={{ width: `${Math.round((m.held_credit_value / m.total_order_value) * 100)}%` }}
                        />
                      </>
                    )}
                  </div>
                  <div className="text-xs text-[#525651]">
                    {m ? `${m.total_orders} active (${m.superseded_orders} superseded)` : "Loading..."}
                  </div>
                </div>
              </div>

              {/* Pending Approval */}
              <div className="flex flex-col justify-between rounded-xl border border-[#E2DFD7] bg-white p-4">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#525651]">
                    Pending Approval
                  </span>
                  <span className="rounded bg-[#FAF3E6] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#9A5B13]">
                    OPS
                  </span>
                </div>
                <div className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#9A5B13]">
                  {m ? formatCurrency(m.pending_approval_value) : "—"}
                </div>
                <div className="mt-2 text-xs text-[#525651]">
                  {m ? `${m.pending_approval_count} awaiting approval` : "Loading..."}
                </div>
              </div>
            </div>

            {/* Secondary Activity + Holds Row */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="flex items-center justify-between rounded-xl border border-[#E2DFD7] bg-white px-4 py-3.5">
                <div>
                  <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#525651]">
                    Inbound Messages
                  </div>
                  <div className="mt-0.5 text-xs text-[#525651]">
                    {m ? `${m.unique_buyers}/${m.total_buyers} buyers · ${m.outbound_messages} replies` : "Loading..."}
                  </div>
                </div>
                <div className="font-display text-2xl font-semibold tabular-nums text-[#005588]">
                  {m ? m.inbound_messages : "—"}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-[#E2DFD7] bg-white px-4 py-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#525651]">
                      Holds &amp; Clarifications
                    </span>
                    {m && m.held_credit_count > 0 && (
                      <span className="rounded bg-[#FEF2F2] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#991B1B]">
                        ACTION
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-[#525651]">
                    {m ? `${formatCurrency(m.held_credit_value)} held · ${m.rejected_count} rejected` : "Loading..."}
                  </div>
                </div>
                <div className="font-display text-2xl font-semibold tabular-nums text-[#991B1B]">
                  {m ? `${m.held_credit_count} / ${m.clarification_count}` : "—"}
                </div>
              </div>
            </div>

            {/* Visual Telemetry Strip: Formats, Languages, AI Gatekeeper */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              <div className="space-y-2.5 rounded-xl border border-[#E2DFD7] bg-white p-4">
                <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#525651]">
                  Input Formats
                </div>
                <div className="space-y-2 text-xs">
                  {(["text", "voice", "image", "pdf"] as const).map((fmt) => {
                    const count = b?.by_format?.[fmt] ?? 0;
                    const maxFmt = Math.max(
                      1,
                      ...(["text", "voice", "image", "pdf"] as const).map(
                        (k) => b?.by_format?.[k] ?? 0
                      )
                    );
                    return (
                      <div key={fmt} className="space-y-1">
                        <div className="flex items-center justify-between">
                          {formatBadge(fmt)}
                          <span className="font-mono font-bold tabular-nums text-[#161816]">
                            {count}
                          </span>
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded-full bg-[#EFECE4]">
                          <div
                            className="h-full rounded-full bg-[#005588] transition-all duration-500"
                            style={{ width: `${Math.round((count / maxFmt) * 100)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5 rounded-xl border border-[#E2DFD7] bg-white p-4">
                <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#525651]">
                  Languages
                </div>
                <div className="space-y-2 text-xs">
                  {(["hinglish", "marathi", "hindi", "en"] as const).map((lang) => {
                    const count = b?.by_language?.[lang] ?? 0;
                    const maxLang = Math.max(
                      1,
                      ...(["hinglish", "marathi", "hindi", "en"] as const).map(
                        (k) => b?.by_language?.[k] ?? 0
                      )
                    );
                    return (
                      <div key={lang} className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-[10px] font-semibold uppercase text-[#525651]">
                            {lang}
                          </span>
                          <span className="font-mono font-bold tabular-nums text-[#161816]">
                            {count}
                          </span>
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded-full bg-[#EFECE4]">
                          <div
                            className="h-full rounded-full bg-[#1B4D3E] transition-all duration-500"
                            style={{ width: `${Math.round((count / maxLang) * 100)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col justify-between space-y-2 rounded-xl border border-[#E2DFD7] bg-white p-4 text-xs">
                <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#525651]">
                  AI Pipeline
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between rounded-md bg-[#F7F6F2] px-2.5 py-2">
                    <span className="inline-flex items-center gap-1.5 text-[#525651]">
                      <GitBranch className="h-3.5 w-3.5 text-[#005588]" /> Gate
                    </span>
                    <span className="font-mono font-bold tabular-nums text-[#161816]">
                      {b?.gatekeeper.CONTINUE_THREAD ?? 0}/{b?.gatekeeper.NEW_CHAT ?? 0} (
                      {Math.round((b?.gatekeeper.avg_confidence ?? 0) * 100)}%)
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-md bg-[#F7F6F2] px-2.5 py-2">
                    <span className="inline-flex items-center gap-1.5 text-[#525651]">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#1B4D3E]" /> Guard
                    </span>
                    <span className="font-mono font-bold tabular-nums text-[#161816]">
                      {b?.guard.PASS ?? 0} / {b?.guard.BLOCKED ?? 0}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-md bg-[#F7F6F2] px-2.5 py-2">
                    <span className="inline-flex items-center gap-1.5 text-[#525651]">
                      <Clock className="h-3.5 w-3.5 text-[#525651]" /> Latency
                    </span>
                    <span className="font-mono font-bold tabular-nums text-[#161816]">
                      {m?.avg_pipeline_latency_ms ?? 0} ms
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT 5 COLS: Docked Owner WhatsApp EOD Digest */}
          <section className="flex h-full min-w-0 flex-col justify-between space-y-3 rounded-xl border border-[#E2DFD7] bg-white p-5 lg:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#161816]">
                  Owner WhatsApp Digest
                </span>
                {summary?.digest_provider && (
                  <code className="rounded border border-[#E2DFD7] bg-[#F7F6F2] px-2 py-0.5 font-mono text-[10px] text-[#525651]">
                    {summary.digest_provider}
                  </code>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={getOrdersExcelUrl({
                    dateFrom: exportFrom,
                    dateTo: exportTo,
                    period: exportPeriod,
                    tzOffsetMinutes: typeof window !== "undefined" ? -new Date().getTimezoneOffset() : 330,
                  })}
                  download
                  className="tap-target inline-flex items-center gap-1.5 rounded-md border border-[#1B4D3E]/35 bg-[#ECF5F0] px-2.5 py-1 text-[11px] font-semibold text-[#1B4D3E] transition hover:bg-[#1B4D3E] hover:text-white"
                >
                  <Download className="h-3 w-3" /> Excel (.xlsx)
                </a>
                <button
                  type="button"
                  onClick={handleSendExcelOwner}
                  disabled={sendingExcel}
                  className="tap-target inline-flex items-center gap-1.5 rounded-md bg-[#1B4D3E] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#153E32] disabled:opacity-50"
                >
                  <Send className="h-3 w-3" /> {sendingExcel ? "Sending..." : "Send Excel to Owner"}
                </button>
                <a
                  href={getOrdersCsvUrl()}
                  download
                  className="tap-target inline-flex items-center gap-1.5 rounded-md border border-[#D4CFC4] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#161816] transition hover:border-[#005588] hover:bg-[#F7F6F2]"
                >
                  <Download className="h-3 w-3" /> CSV
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-2.5 text-[11px] sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-[#525651]">
                <span className="font-semibold">From Date</span>
                <input
                  type="date"
                  value={exportFrom}
                  onChange={(e) => setExportFrom(e.target.value)}
                  className="rounded border border-[#D4CFC4] bg-white px-2 py-1 text-xs text-[#161816] focus:border-[#005588] focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1 text-[#525651]">
                <span className="font-semibold">To Date</span>
                <input
                  type="date"
                  value={exportTo}
                  onChange={(e) => setExportTo(e.target.value)}
                  className="rounded border border-[#D4CFC4] bg-white px-2 py-1 text-xs text-[#161816] focus:border-[#005588] focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1 text-[#525651]">
                <span className="font-semibold">Excel View</span>
                <select
                  value={exportPeriod}
                  onChange={(e) =>
                    setExportPeriod(e.target.value as "all" | "daily" | "weekly" | "monthly")
                  }
                  className="rounded border border-[#D4CFC4] bg-white px-2 py-1 text-xs text-[#161816] focus:border-[#005588] focus:outline-none"
                >
                  <option value="daily">Daily Summary</option>
                  <option value="weekly">Weekly Summary</option>
                  <option value="monthly">Monthly Summary</option>
                  <option value="all">All Orders + Sheets</option>
                </select>
              </label>
            </div>

            {digestStatus && (
              <div className="rounded-md border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs text-[#161816]">
                {digestStatus}
              </div>
            )}

            <pre className="flex-1 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-3.5 font-sans text-xs leading-relaxed text-[#161816]">
              {loading && !summary ? "Generating daily summary..." : summary?.eod_digest || "No summary available."}
            </pre>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleSendDigestWhatsApp}
                disabled={sendingDigest || !summary?.eod_digest}
                className="tap-target inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#1B4D3E] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#143B2F] disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                {sendingDigest ? "Sending..." : "Send to Owner WA"}
              </button>
              <button
                type="button"
                onClick={copyDigest}
                disabled={!summary?.eod_digest}
                className="tap-target inline-flex items-center gap-1.5 rounded-md border border-[#D4CFC4] bg-white px-3 py-2 text-xs font-semibold text-[#161816] transition hover:bg-[#F7F6F2] disabled:opacity-40"
              >
                {copiedDigest ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#1B4D3E]" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </>
                )}
              </button>
            </div>
          </section>
        </div>

        {/* MIDDLE ASYMMETRIC BAND: Inbound Feed (8 cols) + Pending & Credit Risk (4 cols) */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* LEFT 8 COLS: What Came In Today */}
          <section className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-[#E2DFD7] bg-white lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DFD7] px-5 py-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#161816]">
                    What Came In ({summary?.incoming_feed.length ?? 0})
                  </h2>
                  <p className="text-xs text-[#525651]">
                    Inbound WhatsApp messages, parsed SKUs, gatekeeper decisions, and order status.
                  </p>
                </div>
                <Link
                  href="/desk"
                  className="tap-target inline-flex items-center gap-1 text-xs font-semibold text-[#005588] hover:underline"
                >
                  Open Order Desk <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              {!summary?.incoming_feed.length ? (
                <div className="p-8 text-center text-xs text-[#525651]">
                  No inbound orders or messages recorded for {scope === "day" ? selectedDate : "this desk"}.{" "}
                  {scope === "day" && (
                    <button
                      type="button"
                      onClick={() => setScope("all")}
                      className="font-semibold text-[#005588] underline"
                    >
                      View All Activity
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Mobile cards (< md) */}
                  <div className="divide-y divide-[#E2DFD7] md:hidden">
                    {pagedFeed.map((item) => (
                      <div key={item.message_id} className="space-y-2 p-4 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-[#161816]">{item.business_name}</div>
                            <div className="text-[11px] text-[#525651]">
                              {item.buyer_name}
                              {item.city ? ` · ${item.city}` : ""} ·{" "}
                              {new Date(item.created_at).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </div>
                          </div>
                          {statusPill(item.order_status)}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {formatBadge(item.input_format)}
                          <span className="rounded border border-[#E2DFD7] bg-[#F7F6F2] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#525651]">
                            {item.detected_language}
                          </span>
                          {item.gatekeeper_decision && (
                            <span className="rounded border border-[#E2DFD7] bg-[#F7F6F2] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#161816]">
                              {item.gatekeeper_decision}
                            </span>
                          )}
                        </div>
                        <p className="text-[#161816]">{item.preview}</p>
                        <div className="flex items-center justify-between pt-1">
                          <span className="max-w-[65%] truncate font-mono text-[11px] text-[#525651]">
                            {item.items_summary}
                          </span>
                          <span className="font-mono font-bold tabular-nums text-[#161816]">
                            {formatCurrency(item.total_amount)}
                          </span>
                        </div>
                        <Link
                          href={`/desk?thread=${encodeURIComponent(item.thread_id)}`}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#005588] hover:underline"
                        >
                          Inspect in Desk <ArrowRight className="h-3 w-3" />
                        </Link>
                      </div>
                    ))}
                  </div>

                  {/* Desktop table (>= md) */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E2DFD7] bg-[#F7F6F2] font-mono text-[11px] uppercase tracking-wider text-[#525651]">
                        <tr>
                          <th className="px-3 py-2.5">Time</th>
                          <th className="px-3 py-2.5">Buyer</th>
                          <th className="px-3 py-2.5">Channel</th>
                          <th className="px-3 py-2.5">Message &amp; SKUs</th>
                          <th className="px-3 py-2.5">Gate / Guard</th>
                          <th className="px-3 py-2.5">Status</th>
                          <th className="px-3 py-2.5 text-right">Amount</th>
                          <th className="px-3 py-2.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2DFD7]">
                        {pagedFeed.map((item) => (
                          <tr key={item.message_id} className="hover-surface">
                            <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[#525651]">
                              {new Date(item.created_at).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </td>
                            <td className="max-w-[140px] px-3 py-2.5">
                              <div className="truncate font-semibold text-[#161816]">{item.business_name}</div>
                              <div className="truncate text-[11px] text-[#525651]">
                                {item.buyer_name}
                                {item.city ? ` · ${item.city}` : ""}
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex flex-wrap items-center gap-1">
                                {formatBadge(item.input_format)}
                                <span className="rounded border border-[#E2DFD7] bg-[#F7F6F2] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#525651]">
                                  {item.detected_language}
                                </span>
                              </div>
                            </td>
                            <td className="max-w-[180px] px-3 py-2.5">
                              <div className="line-clamp-1 font-medium text-[#161816]">
                                {item.preview}
                              </div>
                              <div className="mt-0.5 line-clamp-1 font-mono text-[11px] text-[#525651]">
                                {item.items_summary}
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex flex-col gap-1 font-mono text-[10px] font-semibold">
                                <span className="text-[#525651]">
                                  {item.gatekeeper_decision || "—"}
                                </span>
                                <span
                                  className={
                                    item.guard_status === "BLOCKED"
                                      ? "text-[#991B1B]"
                                      : "text-[#1B4D3E]"
                                  }
                                >
                                  Guard: {item.guard_status || "—"}
                                </span>
                              </div>
                            </td>
                            <td className="px-3 py-2.5">{statusPill(item.order_status)}</td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono font-bold tabular-nums text-[#161816]">
                              {formatCurrency(item.total_amount)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right">
                              <Link
                                href={`/desk?thread=${encodeURIComponent(item.thread_id)}`}
                                className="inline-flex items-center gap-1 font-semibold text-[#005588] hover:underline"
                              >
                                Open <ArrowRight className="h-3 w-3" />
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <PaginationBar
                    page={feedPage}
                    totalItems={incomingFeed.length}
                    pageSize={7}
                    onPageChange={setFeedPage}
                  />
                </>
              )}
            </section>

          {/* RIGHT 4 COLS: Pending Actions + Credit Risk Buyers */}
          <aside className="flex min-w-0 flex-col gap-4 lg:col-span-4">
            {/* Credit Holds & Pending Approvals */}
            <div className="min-w-0 overflow-hidden rounded-xl border border-[#E2DFD7] bg-white">
              <div className="space-y-2.5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-[#161816]">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-[#991B1B]" />
                    <span className="truncate">Pending Actions &amp; Holds</span>
                  </div>
                  <span className="rounded border border-[#E2DFD7] bg-[#F7F6F2] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#525651]">
                    {allPendingActions.length}
                  </span>
                </div>

                {allPendingActions.length > 0 && (
                  <div className="grid grid-cols-4 gap-1 rounded-md border border-[#E2DFD7] bg-[#F1EFE9] p-0.5 text-[10px] font-semibold">
                    {(
                      [
                        ["all", `All (${allPendingActions.length})`],
                        ["hold", `Holds (${creditHoldItems.length})`],
                        ["approve", `Approve (${pendingApprovalItems.length})`],
                        ["clarify", `Clarify (${clarificationItems.length})`],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          setActionFilter(key);
                          setActionPage(1);
                        }}
                        className={`truncate rounded px-1 py-1 transition ${
                          actionFilter === key
                            ? "border border-[#D4CFC4] bg-white text-[#161816]"
                            : "text-[#525651] hover:text-[#161816]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                {filteredActions.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-md border border-[#B9D6C9] bg-[#ECF5F0] px-3 py-2 text-xs text-[#1B4D3E]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {allPendingActions.length === 0
                      ? "All orders in this window are resolved."
                      : "No items in this category."}
                  </div>
                ) : (
                  <div className="space-y-2 text-xs">
                    {pagedActions.map((act) => {
                      const cardStyle =
                        act.kind === "hold"
                          ? "border-red-200 bg-[#FEF2F2]"
                          : act.kind === "approve"
                          ? "border-[#E6C999] bg-[#FAF3E6]"
                          : "border-[#D4CFC4] bg-[#F7F6F2]";
                      const badgeText =
                        act.kind === "hold"
                          ? "HOLD"
                          : act.kind === "approve"
                          ? "APPROVE"
                          : "CLARIFY";
                      const badgeStyle =
                        act.kind === "hold"
                          ? "bg-red-100 text-[#991B1B]"
                          : act.kind === "approve"
                          ? "bg-[#EFE2C8] text-[#9A5B13]"
                          : "bg-[#E6E2D8] text-[#525651]";
                      const linkStyle =
                        act.kind === "hold"
                          ? "text-[#991B1B]"
                          : act.kind === "approve"
                          ? "text-[#9A5B13]"
                          : "text-[#005588]";

                      return (
                        <div
                          key={`${act.kind}-${act.order_id}`}
                          className={`min-w-0 space-y-1 rounded-md border p-2.5 ${cardStyle}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${badgeStyle}`}
                              >
                                {badgeText}
                              </span>
                              <span className="truncate font-semibold text-[#161816]">
                                {act.business_name}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              {act.amount > 0 && (
                                <span className="font-mono text-[11px] font-bold tabular-nums text-[#161816]">
                                  {formatCurrency(act.amount)}
                                </span>
                              )}
                              <Link
                                href={`/desk?thread=${encodeURIComponent(act.thread_id)}`}
                                className={`font-semibold underline ${linkStyle}`}
                              >
                                {act.cta}
                              </Link>
                            </div>
                          </div>
                          {act.detail && (
                            <p className="line-clamp-2 break-words text-[11px] text-[#525651]">
                              {act.detail}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {filteredActions.length > 4 && (
                <PaginationBar
                  page={actionPage}
                  totalItems={filteredActions.length}
                  pageSize={4}
                  onPageChange={setActionPage}
                />
              )}
            </div>

            {/* Credit Risk Buyers */}
            <div className="min-w-0 space-y-2.5 overflow-hidden rounded-xl border border-[#E2DFD7] bg-white p-4">
              <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-[#161816]">
                <Users className="h-4 w-4 shrink-0 text-[#991B1B]" /> Credit Risk Buyers
              </div>
              {!alerts?.high_credit_buyers.length ? (
                <p className="text-xs text-[#525651]">No buyers near credit limit.</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {alerts.high_credit_buyers.map((c) => (
                    <div
                      key={c.id}
                      className="min-w-0 rounded-md border border-red-200 bg-[#FEF2F2] px-2.5 py-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-[#161816]">
                          {c.business_name}
                        </span>
                        <span className="shrink-0 font-mono font-bold text-[#991B1B]">
                          {c.utilization_pct}%
                        </span>
                      </div>
                      <div className="truncate font-mono text-[11px] text-[#525651]">
                        Avail: {formatCurrency(c.available_credit)} /{" "}
                        {formatCurrency(c.credit_limit)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>

        {/* BOTTOM BAND: Top Requested SKUs (6 cols) + Owner Stock & Demand (6 cols) */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          <section className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-[#E2DFD7] bg-white lg:col-span-6">
            <div className="flex items-center justify-between border-b border-[#E2DFD7] px-5 py-4">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-[#005588]" />
                <h2 className="font-display text-base font-semibold text-[#161816]">
                  Top Requested SKUs
                </h2>
              </div>
              <Link
                href="/ledger"
                className="text-xs font-semibold text-[#005588] hover:underline"
              >
                Full Catalog →
              </Link>
            </div>
            {!summary?.top_skus.length ? (
              <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-[#525651]">
                No matched SKU demand in this window yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E2DFD7] bg-[#F7F6F2] font-mono text-[11px] uppercase tracking-wider text-[#525651]">
                    <tr>
                      <th className="px-4 py-2.5">SKU</th>
                      <th className="px-4 py-2.5 text-right">Requested</th>
                      <th className="px-4 py-2.5 text-right">Filled</th>
                      <th className="px-4 py-2.5 text-right">Orders</th>
                      <th className="px-4 py-2.5 text-right">Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2DFD7]">
                    {pagedTopSkus.map((sku) => (
                      <tr key={sku.sku_code} className="hover-surface">
                        <td className="px-4 py-2.5">
                          <div className="font-mono font-bold text-[#005588]">{sku.sku_code}</div>
                          <div className="text-[11px] text-[#525651]">{sku.name}</div>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#525651]">
                          {sku.requested_qty} {sku.unit}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[#161816]">
                          {sku.filled_qty}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#525651]">
                          {sku.order_count}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-[#161816]">
                          {formatCurrency(sku.total_amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <PaginationBar
              page={skuPage}
              totalItems={topSkus.length}
              pageSize={7}
              onPageChange={setSkuPage}
            />
          </section>

          <section className="flex min-w-0 flex-col space-y-3 overflow-hidden rounded-xl border border-[#E2DFD7] bg-white p-5 lg:col-span-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-[#161816]">
                <Package className="h-4 w-4 shrink-0 text-[#005588]" /> Owner Stock &amp; Demand
              </div>
              <Link href="/ledger" className="shrink-0 text-xs font-semibold text-[#005588] hover:underline">
                Upload Bill →
              </Link>
            </div>
            {!(alerts?.demand_stock_alerts?.length || alerts?.low_stock_skus.length) ? (
              <p className="text-xs text-[#525651]">All SKUs well stocked.</p>
            ) : alerts?.demand_stock_alerts?.length ? (
              <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                {alerts.demand_stock_alerts.slice(0, 6).map((al) => (
                  <div
                    key={al.sku_code}
                    className={`min-w-0 space-y-0.5 rounded-md border px-3 py-2.5 ${
                      al.severity === "critical"
                        ? "border-red-200 bg-[#FEF2F2]"
                        : "border-[#E6C999] bg-[#FAF3E6]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-[11px] font-bold text-[#161816]">
                        {al.sku_code}
                      </span>
                      <span className="shrink-0 font-mono font-bold text-[#9A5B13]">
                        {al.stock_qty} {al.unit} left
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-[#525651]">
                      {al.recent_buyers_count > 0
                        ? `${al.recent_buyers_count} buyer(s) took ${al.recent_units_requested} ${al.unit} in last ${al.lookback_days}d`
                        : al.name}
                    </div>
                    <div className="truncate font-mono text-[11px] font-semibold text-[#1B4D3E]">
                      Suggest +{al.suggested_reorder_qty} {al.unit} (Est. {formatCurrency(al.estimated_reorder_cost)})
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                {alerts?.low_stock_skus.map((s) => (
                  <div
                    key={s.sku_code}
                    className="flex items-center justify-between gap-2 rounded-md border border-[#E6C999] bg-[#FAF3E6] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] font-bold text-[#161816]">
                        {s.sku_code}
                      </div>
                      <div className="truncate text-[11px] text-[#525651]">{s.name}</div>
                    </div>
                    <span className="shrink-0 font-mono font-bold text-[#9A5B13]">
                      {s.stock_qty} {s.unit}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
