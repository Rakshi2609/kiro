"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  KeyRound,
  LogOut,
  QrCode,
  Shield,
  Smartphone,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import {
  BACKEND_URL,
  fetchHealth,
  fetchOwnerSettings,
  getStoredUser,
  HealthStatus,
  updateOwnerSettings,
  WA_GATEWAY_URL,
} from "@/lib/api";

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
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [waStatus, setWaStatus] = useState<WaStatus | null>(null);
  const [dbAuth, setDbAuth] = useState<DbAuthInfo | null>(null);
  const [phoneInput, setPhoneInput] = useState("");
  const [allowlistInput, setAllowlistInput] = useState("");
  const [safeMode, setSafeMode] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [ownerJid, setOwnerJid] = useState("");
  const [autoNotifyOwner, setAutoNotifyOwner] = useState(false);
  const [autoReplyWa, setAutoReplyWa] = useState(true);
  const configInitializedRef = useRef(false);
  const ownerInitializedRef = useRef(false);

  const loadStatus = useCallback(async () => {
    try {
      fetchHealth().then(setHealth).catch(() => {});
      if (!ownerInitializedRef.current) {
        fetchOwnerSettings()
          .then((os) => {
            setOwnerJid(os.owner_whatsapp_jid || "");
            setAutoNotifyOwner(Boolean(os.auto_notify_owner_alerts));
            setAutoReplyWa(os.auto_reply_whatsapp !== false);
            ownerInitializedRef.current = true;
          })
          .catch(() => {});
      }
      const r = await fetch(`${WA_GATEWAY_URL}/wa/status`, { cache: "no-store" });
      if (r.ok) {
        const data: WaStatus = await r.json();
        setWaStatus(data);
        if (!configInitializedRef.current) {
          setSafeMode(data.safeMode);
          if (data.allowedJids.length > 0) {
            setAllowlistInput(data.allowedJids.join(", "));
          }
          configInitializedRef.current = true;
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
      setMessage("WhatsApp Gateway (:3001) is offline. Start `./start-dev.sh` or `whatsapp-gateway` first.");
    }
  }, []);

  useEffect(() => {
    loadStatus();
    const timer = setInterval(loadStatus, 3500);
    return () => clearInterval(timer);
  }, [loadStatus]);

  const requestQr = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const userSessionId = getStoredUser()?.wa_session_id;
      const r = await fetch(`${WA_GATEWAY_URL}/wa/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(userSessionId ? { sessionId: userSessionId } : {}),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({ message: "Failed to start QR connection" }));
        setMessage(err.message || "Failed to start QR connection.");
      }
      await loadStatus();
    } catch {
      setMessage("WhatsApp Gateway (:3001) is unreachable.");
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
      const userSessionId = getStoredUser()?.wa_session_id;
      const r = await fetch(`${WA_GATEWAY_URL}/wa/pairing-code`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phoneNumber: phoneInput.trim(),
          ...(userSessionId ? { sessionId: userSessionId } : {}),
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        setMessage(data.message || "Failed to request pairing code from WhatsApp.");
        return;
      }
      setWaStatus(data);
      setMessage(
        data.pairingCode
          ? `Enter code ${data.pairingCode} in WhatsApp → Linked Devices → Link with phone number.`
          : "Requested pairing code — check status below."
      );
    } catch {
      setMessage("Failed to request pairing code.");
    } finally {
      setBusy(false);
    }
  };

  const copyPairingCode = async () => {
    if (!waStatus?.pairingCode) return;
    await navigator.clipboard.writeText(waStatus.pairingCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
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
        const updated: WaStatus = await r.json();
        setWaStatus(updated);
        setSafeMode(updated.safeMode);
        setMessage("Updated WhatsApp Safe Mode & Allowlist.");
      } else {
        setMessage("Failed to save allowlist configuration.");
      }
    } catch {
      setMessage("WhatsApp Gateway (:3001) is unreachable.");
    } finally {
      setBusy(false);
    }
  };

  const logoutWa = async () => {
    setBusy(true);
    try {
      const r = await fetch(`${WA_GATEWAY_URL}/wa/logout`, { method: "POST" });
      if (!r.ok) {
        setMessage("Failed to logout WhatsApp session.");
      } else {
        await loadStatus();
        setMessage("Cleared WhatsApp session from DB and logged out.");
      }
    } catch {
      setMessage("WhatsApp Gateway (:3001) is unreachable.");
    } finally {
      setBusy(false);
    }
  };

  const saveOwnerAlertConfig = async () => {
    setBusy(true);
    try {
      const updated = await updateOwnerSettings({
        owner_whatsapp_jid: ownerJid,
        auto_notify_owner_alerts: autoNotifyOwner,
        auto_reply_whatsapp: autoReplyWa,
      });
      setOwnerJid(updated.owner_whatsapp_jid);
      setAutoNotifyOwner(updated.auto_notify_owner_alerts);
      setAutoReplyWa(updated.auto_reply_whatsapp);
      setMessage("Saved Owner WhatsApp Alert settings.");
    } catch {
      setMessage("Failed to save Owner WhatsApp settings.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#f6f6f4] pb-24 text-zinc-900 md:pb-8">
      <AppHeader health={health} onRefresh={loadStatus} />

      <div className="mx-auto w-full max-w-[1680px] space-y-6 px-4 py-6 sm:px-6 lg:px-8 text-left">
        <div>
          <h1 className="text-xl font-bold text-zinc-900">
            WhatsApp Session Connection & Database Vault
          </h1>
          <p className="mt-1 text-xs text-zinc-600">
            Link via QR code or 8-digit pairing code. Credentials and Signal keys are persisted directly in{" "}
            <code className="rounded border border-zinc-200 bg-white px-1 py-0.5 text-zinc-800">
              whatsapp_auth_sessions
            </code>{" "}
            in your database.
          </p>
        </div>

        {message && (
          <div className="rounded-lg border border-zinc-300 bg-white px-4 py-3 text-xs text-zinc-800">
            {message}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-zinc-200 bg-white p-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-800">
              <Smartphone className="h-6 w-6" />
            </div>
            <div>
              <div className="text-sm font-semibold text-zinc-900">
                Gateway Status:{" "}
                <span className="uppercase text-[#1f6f4a]">
                  {waStatus?.status || "offline"}
                </span>
              </div>
              <div className="text-xs text-zinc-500">
                {waStatus?.connectedUser?.id
                  ? `Connected as ${waStatus.connectedUser.name || "Distributor"} (${waStatus.connectedUser.id})`
                  : `Session ID in DB: ${waStatus?.sessionId || "default_distributor_session"}`}
              </div>
            </div>
          </div>
          <button
            onClick={logoutWa}
            disabled={busy}
            className="touch-target inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-[#fef2f2] px-3.5 py-2 text-xs font-semibold text-[#991b1b] hover:bg-red-100"
          >
            <LogOut className="h-4 w-4" /> Reset / Logout Session
          </button>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="rounded-lg border border-zinc-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-sm font-bold text-zinc-900">
                <QrCode className="h-4 w-4 text-zinc-700" /> Option 1: Scan QR Code
              </span>
              <button
                onClick={requestQr}
                disabled={busy}
                className="touch-target rounded-md bg-[#1f6f4a] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#195a3c]"
              >
                Generate QR
              </button>
            </div>
            <p className="text-xs text-zinc-600">
              Open WhatsApp → Linked Devices → Link a Device → Scan the QR code below.
            </p>
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-zinc-50">
              {waStatus?.status === "connected" ? (
                <div className="flex flex-col items-center gap-2 text-[#1f6f4a]">
                  <CheckCircle2 className="h-10 w-10" />
                  <span className="text-sm font-semibold">WhatsApp Linked & Saved in DB</span>
                </div>
              ) : waStatus?.qrDataUrl ? (
                <img
                  src={waStatus.qrDataUrl}
                  alt="WhatsApp Link QR Code"
                  className="h-56 w-56 rounded border border-zinc-200 bg-white p-2"
                />
              ) : (
                <span className="text-xs text-zinc-500">
                  Click &ldquo;Generate QR&rdquo; to display live QR code
                </span>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-zinc-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <KeyRound className="h-4 w-4 text-zinc-700" /> Option 2: 8-Digit Pairing Code
            </div>
            <p className="text-xs text-zinc-600">
              Enter your WhatsApp number with country code (no + or spaces, e.g.{" "}
              <code>91XXXXXXXXXX</code>), then type the code into WhatsApp → Linked Devices → Link
              with phone number.
            </p>

            <form onSubmit={requestPairing} className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="9198XXXXXXXX"
                className="touch-target flex-1 rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy}
                className="touch-target rounded-md bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
              >
                Get Code
              </button>
            </form>

            <div className="flex h-44 flex-col items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-4">
              {waStatus?.pairingCode ? (
                <>
                  <span className="text-[11px] uppercase tracking-wider text-zinc-500">
                    Your Pairing Code
                  </span>
                  <span className="mt-2 font-mono text-2xl font-extrabold tracking-widest text-zinc-900 sm:text-3xl">
                    {waStatus.pairingCode}
                  </span>
                  <button
                    onClick={copyPairingCode}
                    className="touch-target mt-3 inline-flex items-center gap-1 rounded border border-zinc-300 bg-white px-2.5 py-1 text-xs text-zinc-700 hover:bg-zinc-100"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="h-3 w-3 text-[#1f6f4a]" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy Code
                      </>
                    )}
                  </button>
                </>
              ) : (
                <span className="text-xs text-zinc-500">
                  Pairing code will appear here
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="rounded-lg border border-zinc-200 bg-white p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <Database className="h-4 w-4 text-zinc-700" /> DB Session Vault
            </div>
            <div className="text-xs text-zinc-700 space-y-1.5">
              <div>
                Session ID:{" "}
                <code className="rounded bg-zinc-100 px-1 py-0.5 text-zinc-900">
                  {dbAuth?.session_id || waStatus?.sessionId}
                </code>
              </div>
              <div>
                Stored Crypto Keys: <span className="font-bold">{dbAuth?.key_count ?? 0}</span>
              </div>
              <div>
                Credentials Saved:{" "}
                <span className="font-bold">
                  {dbAuth?.has_creds ? "Yes (Persisted in DB)" : "Not yet"}
                </span>
              </div>
            </div>
            {dbAuth?.creds_preview && (
              <pre className="overflow-x-auto rounded border border-zinc-200 bg-zinc-50 p-2.5 text-[11px] text-zinc-600">
                {dbAuth.creds_preview}
              </pre>
            )}
          </div>

          <div className="rounded-lg border border-zinc-200 bg-white p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <Shield className="h-4 w-4 text-zinc-700" /> Safe Mode Allowlist
            </div>
            <label className="touch-target flex items-center gap-2 text-xs text-zinc-700">
              <input
                type="checkbox"
                checked={safeMode}
                onChange={(e) => setSafeMode(e.target.checked)}
              />
              Only ingest/reply to allowlisted numbers while testing
            </label>
            <input
              type="text"
              value={allowlistInput}
              onChange={(e) => setAllowlistInput(e.target.value)}
              placeholder="91XXXXXXXXXX, 91YYYYYYYYYY (empty allows all 1:1 chats)"
              className="touch-target w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900"
            />
            <button
              onClick={saveAllowlist}
              disabled={busy}
              className="touch-target rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
            >
              Save Allowlist Config
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-zinc-900">
            <Smartphone className="h-4 w-4 text-[#1f6f4a]" /> Owner WhatsApp Alerts & EOD Digest Recipient
          </div>
          <p className="text-xs text-zinc-600">
            Receive internal low-stock demand alerts (never shared with buyers) and one-click Daily Summary reports on the owner&apos;s WhatsApp.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={ownerJid}
              onChange={(e) => setOwnerJid(e.target.value)}
              placeholder="Owner WhatsApp number, e.g. 91XXXXXXXXXX"
              className="touch-target flex-1 rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900"
            />
            <button
              type="button"
              onClick={saveOwnerAlertConfig}
              disabled={busy}
              className="touch-target rounded-md bg-[#1f6f4a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#195a3c]"
            >
              Save Owner Config
            </button>
          </div>
          <label className="touch-target flex items-center gap-2 text-xs text-zinc-700">
            <input
              type="checkbox"
              checked={autoNotifyOwner}
              onChange={(e) => setAutoNotifyOwner(e.target.checked)}
            />
            Automatically alert owner on WhatsApp whenever an incoming order hits low/out-of-stock
          </label>
          <label className="touch-target flex items-center gap-2 text-xs text-zinc-700">
            <input
              type="checkbox"
              checked={autoReplyWa}
              onChange={(e) => setAutoReplyWa(e.target.checked)}
            />
            Auto-reply on WhatsApp with itemized price quote &amp; guard check (stock/credit still wait for human approval)
          </label>
        </div>
      </div>
    </div>
  );
}
