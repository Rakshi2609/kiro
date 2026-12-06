"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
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
import {
  DailySummary,
  fetchDailySummary,
  fetchHealth,
  getOrdersCsvUrl,
  HealthStatus,
  sendDailySummaryWhatsApp,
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
    <span className="inline-flex items-center gap-1 rounded border border-zinc-300 bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-zinc-700">
      {icon} {label}
    </span>
  );
}

function statusPill(status: string | null) {
  if (!status) return <span className="text-[11px] text-zinc-400">—</span>;
  const map: Record<string, string> = {
    pending_approval: "border-amber-300 bg-[#fef9ee] text-[#92400e]",
    approved: "border-[#b7d9c6] bg-[#eef6f1] text-[#14532d]",
    held_credit: "border-red-300 bg-[#fef2f2] text-[#991b1b]",
    needs_clarification: "border-stone-300 bg-stone-100 text-stone-800",
    clarification_sent: "border-zinc-300 bg-zinc-100 text-zinc-800",
    rejected: "border-zinc-300 bg-zinc-100 text-zinc-600",
    superseded: "border-zinc-200 bg-zinc-50 text-zinc-500",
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

  const m = summary?.metrics;
  const b = summary?.breakdowns;
  const alerts = summary?.alerts;

  return (
    <div className="min-h-dvh bg-[#f6f6f4] pb-24 text-zinc-900 md:pb-10">
      <AppHeader health={health} onRefresh={loadData} />

      <div className="mx-auto w-full max-w-[1680px] space-y-6 px-4 py-6 sm:px-6 lg:px-8 text-left">
        {/* Header & Date / Scope Controls */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-200 pb-4">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1f6f4a]">
              <BarChart3 className="h-4 w-4" /> Operations & EOD Report
            </div>
            <h1 className="mt-1 text-xl font-bold text-zinc-900 sm:text-2xl">
              Daily Summary — What Came In & Action Items
            </h1>
            <p className="mt-1 text-xs text-zinc-600">
              Complete breakdown of inbound WhatsApp orders, formats, languages, revenue,
              gatekeeper decisions, stock shortages, and credit alerts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-zinc-200 bg-zinc-100 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setScope("day")}
                className={`tap-target rounded px-3 py-1.5 transition ${
                  scope === "day"
                    ? "border border-zinc-200 bg-white text-zinc-900"
                    : "text-zinc-600 hover:text-zinc-900"
                }`}
              >
                By Date
              </button>
              <button
                type="button"
                onClick={() => setScope("all")}
                className={`tap-target rounded px-3 py-1.5 transition ${
                  scope === "all"
                    ? "border border-zinc-200 bg-white text-zinc-900"
                    : "text-zinc-600 hover:text-zinc-900"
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
                className="tap-target rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 focus:border-zinc-600 focus:outline-none"
              />
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-300 bg-[#fef2f2] px-4 py-3 text-xs font-medium text-[#991b1b]">
            {error}
          </div>
        )}

        {/* Executive EOD Owner Digest */}
        <section className="rounded-lg border border-zinc-200 bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-800">
                Owner WhatsApp Digest
              </span>
              {summary?.digest_provider && (
                <code className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10px] text-zinc-600">
                  {summary.digest_provider}
                </code>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={getOrdersCsvUrl()}
                download
                className="tap-target inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-100"
              >
                <Download className="h-3.5 w-3.5" /> Export Orders CSV
              </a>
              <button
                type="button"
                onClick={handleSendDigestWhatsApp}
                disabled={sendingDigest || !summary?.eod_digest}
                className="tap-target inline-flex items-center gap-1.5 rounded-md bg-[#1f6f4a] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#195a3c] disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                {sendingDigest ? "Sending..." : "Send to Owner WA"}
              </button>
              <button
                type="button"
                onClick={copyDigest}
                disabled={!summary?.eod_digest}
                className="tap-target inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 disabled:opacity-40"
              >
                {copiedDigest ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#1f6f4a]" /> Copied Digest
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" /> Copy EOD Digest
                  </>
                )}
              </button>
            </div>
          </div>
          {digestStatus && (
            <div className="rounded border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-700">
              {digestStatus}
            </div>
          )}
          <pre className="whitespace-pre-wrap rounded-md border border-zinc-200 bg-zinc-50 p-3.5 font-sans text-xs leading-relaxed text-zinc-800 sm:text-sm">
            {loading && !summary ? "Generating daily summary..." : summary?.eod_digest || "No summary available."}
          </pre>
        </section>

        {/* Top KPI Strip */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-lg border border-zinc-200 bg-white p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Inbound Messages
            </div>
            <div className="mt-1.5 text-2xl font-extrabold text-zinc-900">
              {m ? m.inbound_messages : "—"}
            </div>
            <div className="mt-1 text-xs text-zinc-600">
              {m ? `${m.unique_buyers} of ${m.total_buyers} buyers active · ${m.outbound_messages} replies sent` : "Loading..."}
            </div>
          </div>

          <div className="rounded-lg border border-zinc-200 bg-white p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Active Order Value
            </div>
            <div className="mt-1.5 text-2xl font-extrabold text-zinc-900">
              {m ? formatCurrency(m.total_order_value) : "—"}
            </div>
            <div className="mt-1 text-xs text-zinc-600">
              {m ? `${m.total_orders} active orders (${m.superseded_orders} superseded)` : "Loading..."}
            </div>
          </div>

          <div className="rounded-lg border border-[#b7d9c6] bg-[#eef6f1] p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#14532d]">
              Approved Revenue
            </div>
            <div className="mt-1.5 text-2xl font-extrabold text-[#14532d]">
              {m ? formatCurrency(m.approved_value) : "—"}
            </div>
            <div className="mt-1 text-xs text-[#14532d]">
              {m ? `${m.approved_count} committed to ledger` : "Loading..."}
            </div>
          </div>

          <div className="rounded-lg border border-amber-300 bg-[#fef9ee] p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#92400e]">
              Pending Approval
            </div>
            <div className="mt-1.5 text-2xl font-extrabold text-[#92400e]">
              {m ? formatCurrency(m.pending_approval_value) : "—"}
            </div>
            <div className="mt-1 text-xs text-[#92400e]">
              {m ? `${m.pending_approval_count} orders awaiting ops` : "Loading..."}
            </div>
          </div>

          <div className="rounded-lg border border-red-300 bg-[#fef2f2] p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#991b1b]">
              Holds & Clarifications
            </div>
            <div className="mt-1.5 text-2xl font-extrabold text-[#991b1b]">
              {m ? `${m.held_credit_count} / ${m.clarification_count}` : "—"}
            </div>
            <div className="mt-1 text-xs text-[#991b1b]">
              {m ? `${formatCurrency(m.held_credit_value)} credit held · ${m.rejected_count} rejected` : "Loading..."}
            </div>
          </div>
        </section>

        {/* Channel, Language & AI Pipeline Telemetry */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rounded-lg border border-zinc-200 bg-white p-4 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-zinc-700">
              Channels & Input Formats
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {(["text", "voice", "image", "pdf"] as const).map((fmt) => (
                <div
                  key={fmt}
                  className="flex items-center justify-between rounded border border-zinc-200 bg-zinc-50 px-3 py-2"
                >
                  {formatBadge(fmt)}
                  <span className="font-bold text-zinc-900">
                    {b?.by_format?.[fmt] ?? 0}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-zinc-200 bg-white p-4 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-zinc-700">
              Buyer Languages Detected
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {(["hinglish", "marathi", "hindi", "en"] as const).map((lang) => (
                <div
                  key={lang}
                  className="flex items-center justify-between rounded border border-zinc-200 bg-zinc-50 px-3 py-2"
                >
                  <span className="font-semibold uppercase text-zinc-700">{lang}</span>
                  <span className="font-bold text-zinc-900">
                    {b?.by_language?.[lang] ?? 0}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-zinc-200 bg-white p-4 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-zinc-700">
              AI Gatekeeper & SIE Guard
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between rounded border border-zinc-200 bg-zinc-50 px-3 py-2">
                <span className="inline-flex items-center gap-1.5 text-zinc-700">
                  <GitBranch className="h-3.5 w-3.5 text-[#1f6f4a]" />
                  Gatekeeper (Continue / New)
                </span>
                <span className="font-bold text-zinc-900">
                  {b?.gatekeeper.CONTINUE_THREAD ?? 0} / {b?.gatekeeper.NEW_CHAT ?? 0} (
                  {Math.round((b?.gatekeeper.avg_confidence ?? 0) * 100)}%)
                </span>
              </div>
              <div className="flex items-center justify-between rounded border border-zinc-200 bg-zinc-50 px-3 py-2">
                <span className="inline-flex items-center gap-1.5 text-zinc-700">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#1f6f4a]" />
                  SIE Guard (Pass / Blocked)
                </span>
                <span className="font-bold text-zinc-900">
                  {b?.guard.PASS ?? 0} / {b?.guard.BLOCKED ?? 0}
                </span>
              </div>
              <div className="flex items-center justify-between rounded border border-zinc-200 bg-zinc-50 px-3 py-2">
                <span className="inline-flex items-center gap-1.5 text-zinc-700">
                  <Clock className="h-3.5 w-3.5 text-zinc-600" />
                  Avg Pipeline Latency
                </span>
                <span className="font-bold text-zinc-900">
                  {m?.avg_pipeline_latency_ms ?? 0} ms
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* What Came In Today: Incoming Feed */}
        <section className="rounded-lg border border-zinc-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3.5 sm:px-5">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-900">
                What Came In ({summary?.incoming_feed.length ?? 0})
              </h2>
              <p className="text-xs text-zinc-500">
                Every inbound WhatsApp message, parsed items, gatekeeper decision, and order status.
              </p>
            </div>
            <Link
              href="/desk"
              className="tap-target inline-flex items-center gap-1 text-xs font-semibold text-[#1f6f4a] hover:underline"
            >
              Open Order Desk <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {!summary?.incoming_feed.length ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              No inbound orders or messages recorded for {scope === "day" ? selectedDate : "this desk"}.{" "}
              {scope === "day" && (
                <button
                  type="button"
                  onClick={() => setScope("all")}
                  className="font-semibold text-[#1f6f4a] underline"
                >
                  View All Activity
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Mobile cards (< md) */}
              <div className="divide-y divide-zinc-200 md:hidden">
                {summary.incoming_feed.map((item) => (
                  <div key={item.message_id} className="p-4 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-zinc-900">{item.business_name}</div>
                        <div className="text-[11px] text-zinc-500">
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
                      <span className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] uppercase text-zinc-600">
                        {item.detected_language}
                      </span>
                      {item.gatekeeper_decision && (
                        <span className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-700">
                          {item.gatekeeper_decision}
                        </span>
                      )}
                    </div>
                    <p className="text-zinc-700">{item.preview}</p>
                    <div className="flex items-center justify-between pt-1">
                      <span className="font-mono text-[11px] text-zinc-600 truncate max-w-[65%]">
                        {item.items_summary}
                      </span>
                      <span className="font-bold text-zinc-900">
                        {formatCurrency(item.total_amount)}
                      </span>
                    </div>
                    <Link
                      href={`/desk?thread=${encodeURIComponent(item.thread_id)}`}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1f6f4a] hover:underline"
                    >
                      Inspect in Desk <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                ))}
              </div>

              {/* Desktop table (>= md) */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500">
                    <tr>
                      <th className="px-4 py-3">Time</th>
                      <th className="px-4 py-3">Buyer</th>
                      <th className="px-4 py-3">Channel & Lang</th>
                      <th className="px-4 py-3">Message & Extracted SKUs</th>
                      <th className="px-4 py-3">Gate / Guard</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200">
                    {summary.incoming_feed.map((item) => (
                      <tr key={item.message_id} className="hover-surface">
                        <td className="whitespace-nowrap px-4 py-3 text-zinc-600">
                          {new Date(item.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-zinc-900">{item.business_name}</div>
                          <div className="text-[11px] text-zinc-500">
                            {item.buyer_name}
                            {item.city ? ` · ${item.city}` : ""}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1">
                            {formatBadge(item.input_format)}
                            <span className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] uppercase text-zinc-600">
                              {item.detected_language}
                            </span>
                          </div>
                        </td>
                        <td className="max-w-md px-4 py-3">
                          <div className="line-clamp-1 font-medium text-zinc-900">
                            {item.preview}
                          </div>
                          <div className="mt-0.5 line-clamp-1 font-mono text-[11px] text-zinc-500">
                            {item.items_summary}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col gap-1 text-[10px] font-semibold">
                            <span className="text-zinc-700">
                              {item.gatekeeper_decision || "—"}
                            </span>
                            <span
                              className={
                                item.guard_status === "BLOCKED"
                                  ? "text-[#991b1b]"
                                  : "text-[#1f6f4a]"
                              }
                            >
                              Guard: {item.guard_status || "—"}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3">{statusPill(item.order_status)}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-bold text-zinc-900">
                          {formatCurrency(item.total_amount)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <Link
                            href={`/desk?thread=${encodeURIComponent(item.thread_id)}`}
                            className="inline-flex items-center gap-1 font-semibold text-[#1f6f4a] hover:underline"
                          >
                            Open <ArrowRight className="h-3 w-3" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        {/* Top Requested SKUs + Operational Alerts */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Top SKUs */}
          <section className="rounded-lg border border-zinc-200 bg-white overflow-hidden lg:col-span-6">
            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3.5 sm:px-5">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-zinc-700" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-900">
                  Top Requested SKUs
                </h2>
              </div>
              <Link
                href="/ledger"
                className="text-xs font-semibold text-zinc-700 hover:underline"
              >
                Full Catalog →
              </Link>
            </div>
            {!summary?.top_skus.length ? (
              <div className="p-6 text-center text-xs text-zinc-500">
                No matched SKU demand in this window yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500">
                    <tr>
                      <th className="px-4 py-2.5">SKU</th>
                      <th className="px-4 py-2.5 text-right">Requested</th>
                      <th className="px-4 py-2.5 text-right">Filled</th>
                      <th className="px-4 py-2.5 text-right">Orders</th>
                      <th className="px-4 py-2.5 text-right">Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200">
                    {summary.top_skus.map((sku) => (
                      <tr key={sku.sku_code}>
                        <td className="px-4 py-2.5">
                          <div className="font-mono font-bold text-zinc-900">{sku.sku_code}</div>
                          <div className="text-[11px] text-zinc-500">{sku.name}</div>
                        </td>
                        <td className="px-4 py-2.5 text-right text-zinc-700">
                          {sku.requested_qty} {sku.unit}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-zinc-900">
                          {sku.filled_qty}
                        </td>
                        <td className="px-4 py-2.5 text-right text-zinc-600">
                          {sku.order_count}
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold text-zinc-900">
                          {formatCurrency(sku.total_amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Operational Alerts & Other Things */}
          <section className="space-y-4 lg:col-span-6">
            {/* Credit Holds & Pending Approvals */}
            <div className="rounded-lg border border-zinc-200 bg-white p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-800">
                <ShieldAlert className="h-4 w-4 text-[#991b1b]" /> Pending Actions & Credit Holds
              </div>

              {!alerts?.credit_holds.length &&
              !alerts?.pending_approvals.length &&
              !alerts?.clarifications_open.length ? (
                <div className="flex items-center gap-2 rounded border border-[#b7d9c6] bg-[#eef6f1] px-3 py-2 text-xs text-[#14532d]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  All orders in this window are resolved.
                </div>
              ) : (
                <div className="space-y-2 text-xs">
                  {alerts?.credit_holds.map((ch) => (
                    <div
                      key={ch.order_id}
                      className="rounded border border-red-200 bg-[#fef2f2] p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#991b1b]">
                          Credit Hold: {ch.business_name} ({formatCurrency(ch.total_amount)})
                        </span>
                        <Link
                          href={`/desk?thread=${encodeURIComponent(ch.thread_id)}`}
                          className="font-semibold text-[#991b1b] underline"
                        >
                          Review
                        </Link>
                      </div>
                      <p className="text-[11px] text-zinc-700">{ch.rule_explanation}</p>
                    </div>
                  ))}

                  {alerts?.pending_approvals.map((pa) => (
                    <div
                      key={pa.order_id}
                      className="flex items-center justify-between gap-2 rounded border border-amber-200 bg-[#fef9ee] px-3 py-2"
                    >
                      <span className="font-medium text-[#92400e]">
                        Pending Approval: <strong>{pa.business_name}</strong> ·{" "}
                        {formatCurrency(pa.total_amount)}
                      </span>
                      <Link
                        href={`/desk?thread=${encodeURIComponent(pa.thread_id)}`}
                        className="font-semibold text-[#92400e] underline"
                      >
                        Approve →
                      </Link>
                    </div>
                  ))}

                  {alerts?.clarifications_open.map((cl) => (
                    <div
                      key={cl.order_id}
                      className="rounded border border-stone-300 bg-stone-50 px-3 py-2 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 font-semibold text-stone-800">
                          <AlertTriangle className="h-3.5 w-3.5 text-[#92400e]" />
                          Clarification Needed: {cl.business_name}
                        </span>
                        <Link
                          href={`/desk?thread=${encodeURIComponent(cl.thread_id)}`}
                          className="font-semibold text-zinc-900 underline"
                        >
                          Open
                        </Link>
                      </div>
                      {cl.clarifications.length > 0 && (
                        <p className="text-[11px] text-zinc-600">{cl.clarifications.join(" / ")}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Demand-Driven Low Stock & High Credit Watchlist */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-zinc-200 bg-white p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-800">
                    <Package className="h-4 w-4 text-zinc-700" /> Owner Stock & Demand Alerts
                  </div>
                  <Link href="/ledger" className="text-[11px] font-semibold text-[#1f6f4a] hover:underline">
                    Upload Bill →
                  </Link>
                </div>
                {!(alerts?.demand_stock_alerts?.length || alerts?.low_stock_skus.length) ? (
                  <p className="text-xs text-zinc-500">All SKUs well stocked.</p>
                ) : alerts?.demand_stock_alerts?.length ? (
                  <div className="space-y-1.5 text-xs">
                    {alerts.demand_stock_alerts.slice(0, 5).map((al) => (
                      <div
                        key={al.sku_code}
                        className={`rounded border px-2.5 py-2 space-y-0.5 ${
                          al.severity === "critical"
                            ? "border-red-200 bg-[#fef2f2]"
                            : "border-amber-200 bg-[#fef9ee]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-bold text-zinc-900">
                            {al.sku_code}
                          </span>
                          <span className="shrink-0 font-bold text-[#92400e]">
                            {al.stock_qty} {al.unit} left
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-700">
                          {al.recent_buyers_count > 0
                            ? `${al.recent_buyers_count} buyer(s) took ${al.recent_units_requested} ${al.unit} in last ${al.lookback_days}d`
                            : al.name}
                        </div>
                        <div className="text-[11px] font-semibold text-[#1f6f4a]">
                          Suggest +{al.suggested_reorder_qty} {al.unit} (Est. {formatCurrency(al.estimated_reorder_cost)})
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-1.5 text-xs">
                    {alerts?.low_stock_skus.map((s) => (
                      <div
                        key={s.sku_code}
                        className="flex items-center justify-between gap-2 rounded border border-amber-200 bg-[#fef9ee] px-2.5 py-1.5"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] font-bold text-zinc-900">
                            {s.sku_code}
                          </div>
                          <div className="truncate text-[11px] text-zinc-600">{s.name}</div>
                        </div>
                        <span className="shrink-0 font-bold text-[#92400e]">
                          {s.stock_qty} {s.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-zinc-200 bg-white p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-800">
                  <Users className="h-4 w-4 text-zinc-700" /> Credit Risk Buyers
                </div>
                {!alerts?.high_credit_buyers.length ? (
                  <p className="text-xs text-zinc-500">No buyers near credit limit.</p>
                ) : (
                  <div className="space-y-1.5 text-xs">
                    {alerts.high_credit_buyers.map((c) => (
                      <div
                        key={c.id}
                        className="rounded border border-red-200 bg-[#fef2f2] px-2.5 py-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-zinc-900">{c.business_name}</span>
                          <span className="font-bold text-[#991b1b]">{c.utilization_pct}%</span>
                        </div>
                        <div className="text-[11px] text-zinc-600">
                          Avail: {formatCurrency(c.available_credit)} /{" "}
                          {formatCurrency(c.credit_limit)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
