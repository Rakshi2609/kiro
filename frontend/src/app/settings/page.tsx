"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Database,
  KeyRound,
  LogOut,
  QrCode,
  RefreshCw,
  Shield,
  Smartphone,
} from "lucide-react";
import { BACKEND_URL, WA_GATEWAY_URL } from "@/lib/api";

interface WaStatus {
  status: string;
  sessionId: string;
  connectedUser: { id?: string; name?: string } | null;
  qrDataUrl: string | null;
  pairingCode: string | null;
  safeMode: boolean;
  allowedJids: string[];
  lastError: string | null;
}

interface DbAuthInfo {
  session_id: string;
  key_count: number;
  has_creds: boolean;
  creds_preview: string | null;
  keys: string[];
}

export default function SettingsPage() {
  const [waStatus, setWaStatus] = useState<WaStatus | null>(null);
  const [dbAuth, setDbAuth] = useState<DbAuthInfo | null>(null);
  const [phoneInput, setPhoneInput] = useState("");
  const [allowlistInput, setAllowlistInput] = useState("");
  const [safeMode, setSafeMode] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const r = await fetch(`${WA_GATEWAY_URL}/wa/status`, { cache: "no-store" });
      if (r.ok) {
        const data: WaStatus = await r.json();
        setWaStatus(data);
        setSafeMode(data.safeMode);
        if (data.allowedJids.length > 0 && !allowlistInput) {
          setAllowlistInput(data.allowedJids.join(", "));
        }
        const authRes = await fetch(
          `${BACKEND_URL}/api/v1/wa-auth/${encodeURIComponent(data.sessionId)}`,
          { cache: "no-store" }
        );
        if (authRes.ok) {
          setDbAuth(await authRes.json());
        }
      }
    } catch {
      setMessage("WhatsApp Gateway (:3001) is offline. Start `whatsapp-gateway` first.");
    }
  }, [allowlistInput]);

  useEffect(() => {
    loadStatus();
    const timer = setInterval(loadStatus, 3500);
    return () => clearInterval(timer);
  }, [loadStatus]);

  const requestQr = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await fetch(`${WA_GATEWAY_URL}/wa/connect`, { method: "POST" });
      await loadStatus();
    } finally {
      setBusy(false);
    }
  };

  const requestPairing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneInput.trim()) return;
    setBusy(true);
    setMessage(null);
    try {
      const r = await fetch(`${WA_GATEWAY_URL}/wa/pairing-code`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phoneNumber: phoneInput.trim() }),
      });
      const data = await r.json();
      setWaStatus(data);
      setMessage(
        data.pairingCode
          ? `Enter code ${data.pairingCode} in WhatsApp -> Linked Devices -> Link with phone number`
          : "Requested pairing code — check status below."
      );
    } catch {
      setMessage("Failed to request pairing code.");
    } finally {
      setBusy(false);
    }
  };

  const saveAllowlist = async () => {
    setBusy(true);
    try {
      const jids = allowlistInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const r = await fetch(`${WA_GATEWAY_URL}/wa/config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ safeMode, allowedJids: jids }),
      });
      if (r.ok) {
        setWaStatus(await r.json());
        setMessage("Updated WhatsApp Safe Mode & Allowlist.");
      }
    } finally {
      setBusy(false);
    }
  };

  const logoutWa = async () => {
    setBusy(true);
    try {
      await fetch(`${WA_GATEWAY_URL}/wa/logout`, { method: "POST" });
      await loadStatus();
      setMessage("Cleared WhatsApp session from DB and logged out.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090d16] p-6 text-slate-100">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
            >
              <ArrowLeft className="h-4 w-4" /> Back to OrderDesk
            </Link>
            <h1 className="text-xl font-bold text-white">
              WhatsApp Session Connection & Database Vault
            </h1>
          </div>
          <button
            onClick={loadStatus}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>

        {message && (
          <div className="rounded-lg border border-sky-700/60 bg-sky-950/50 px-4 py-2.5 text-xs text-sky-200">
            {message}
          </div>
        )}

        {/* Connection Banner */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#0d1322] p-5">
          <div className="flex items-center gap-3">
            <Smartphone className="h-8 w-8 text-emerald-400" />
            <div>
              <div className="text-sm font-semibold text-white">
                Gateway Status:{" "}
                <span className="uppercase text-emerald-400">
                  {waStatus?.status || "offline"}
                </span>
              </div>
              <div className="text-xs text-slate-400">
                {waStatus?.connectedUser?.id
                  ? `Connected as ${waStatus.connectedUser.name || ""} (${waStatus.connectedUser.id})`
                  : `Session ID in DB: ${waStatus?.sessionId || "default_distributor_session"}`}
              </div>
            </div>
          </div>
          <button
            onClick={logoutWa}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-700/60 bg-rose-950/50 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-900/50"
          >
            <LogOut className="h-4 w-4" /> Reset / Logout Session
          </button>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Option 1: QR Code */}
          <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-sm font-bold text-white">
                <QrCode className="h-4 w-4 text-emerald-400" /> Option 1: Scan QR Code
              </span>
              <button
                onClick={requestQr}
                disabled={busy}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Generate QR
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Open WhatsApp on your phone → Linked Devices → Link a Device → Scan QR below.
            </p>
            <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-slate-700 bg-[#090d16]">
              {waStatus?.status === "connected" ? (
                <div className="flex flex-col items-center gap-2 text-emerald-400">
                  <CheckCircle2 className="h-10 w-10" />
                  <span className="text-sm font-semibold">WhatsApp Linked & Saved in DB</span>
                </div>
              ) : waStatus?.qrDataUrl ? (
                <img
                  src={waStatus.qrDataUrl}
                  alt="WhatsApp Link QR Code"
                  className="h-56 w-56 rounded-lg bg-white p-2"
                />
              ) : (
                <span className="text-xs text-slate-500">
                  Click &ldquo;Generate QR&rdquo; to display live QR code
                </span>
              )}
            </div>
          </div>

          {/* Option 2: 8-Digit Pairing Code */}
          <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <KeyRound className="h-4 w-4 text-sky-400" /> Option 2: Link With 8-Digit Pairing Code
            </div>
            <p className="text-xs text-slate-400">
              Enter your WhatsApp number with country code (no + or spaces, e.g. <code>919820112233</code>).
              Then type the generated code into WhatsApp → Linked Devices → Link with phone number.
            </p>

            <form onSubmit={requestPairing} className="flex gap-2">
              <input
                type="text"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="9198XXXXXXXX"
                className="flex-1 rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-sm text-white"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
              >
                Get Code
              </button>
            </form>

            <div className="flex h-36 flex-col items-center justify-center rounded-xl border border-dashed border-slate-700 bg-[#090d16]">
              {waStatus?.pairingCode ? (
                <>
                  <span className="text-xs uppercase tracking-wider text-slate-400">
                    Your Pairing Code
                  </span>
                  <span className="mt-2 font-mono text-3xl font-extrabold tracking-widest text-sky-300">
                    {waStatus.pairingCode}
                  </span>
                </>
              ) : (
                <span className="text-xs text-slate-500">
                  Pairing code will appear here
                </span>
              )}
            </div>
          </div>
        </div>

        {/* DB Session Persistence & Safe Mode */}
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Database className="h-4 w-4 text-amber-400" /> DB Session Vault (`whatsapp_auth_sessions`)
            </div>
            <div className="text-xs text-slate-300 space-y-1">
              <div>Session ID: <code className="text-amber-300">{dbAuth?.session_id || waStatus?.sessionId}</code></div>
              <div>Stored Crypto Keys: <span className="font-bold">{dbAuth?.key_count ?? 0}</span></div>
              <div>Credentials Saved: <span className="font-bold">{dbAuth?.has_creds ? "Yes (Persisted in DB)" : "Not yet"}</span></div>
            </div>
            {dbAuth?.creds_preview && (
              <pre className="overflow-x-auto rounded bg-[#090d16] p-2.5 text-[11px] text-slate-400">
                {dbAuth.creds_preview}
              </pre>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0d1322] p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Shield className="h-4 w-4 text-emerald-400" /> Safe Mode Allowlist
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={safeMode}
                onChange={(e) => setSafeMode(e.target.checked)}
              />
              Only ingest/reply to allowlisted numbers (recommended while testing)
            </label>
            <input
              type="text"
              value={allowlistInput}
              onChange={(e) => setAllowlistInput(e.target.value)}
              placeholder="919820112233, 919765443322 (leave empty to allow all)"
              className="w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 py-2 text-xs text-white"
            />
            <button
              onClick={saveAllowlist}
              disabled={busy}
              className="rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-600"
            >
              Save Allowlist Config
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
