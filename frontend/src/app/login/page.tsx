"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  KeyRound,
  MessageCircle,
  ShieldCheck,
  Store,
  UserCheck,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import {
  clearStoredAuth,
  loginAccount,
  registerAccount,
  requestOtp,
  setStoredAuth,
  verifyOtp,
} from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [tab, setTab] = useState<"login" | "register">("login");
  const [step, setStep] = useState<"form" | "otp">("form");

  // Form fields
  const [name, setName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleContinueGuest = () => {
    clearStoredAuth();
    router.push("/desk");
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await loginAccount({ phone_number: phone, password });
      if (res.requires_otp) {
        setStep("otp");
        setInfo(
          res.otp_sent
            ? `We sent a 6-digit OTP to your WhatsApp (${res.phone_number}). Please enter it below.`
            : "Account not verified yet. Enter the OTP sent to your WhatsApp."
        );
        return;
      }
      setStoredAuth(res.token, res.user);
      router.push("/desk");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Sign in failed");
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await registerAccount({
        name,
        business_name: businessName,
        phone_number: phone,
        password,
      });
      setStep("otp");
      setInfo(
        res.otp_sent
          ? `6-digit OTP sent on WhatsApp to +${res.phone_number} from our connected WhatsApp number!`
          : `Could not deliver WhatsApp OTP automatically (${res.delivery?.reason || "WhatsApp gateway offline"}). Please ensure WhatsApp is connected in Settings.`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not create account");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await verifyOtp({ phone_number: phone, code: otpCode });
      setStoredAuth(res.token, res.user);
      router.push("/settings?welcome=1");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Invalid OTP code");
    } finally {
      setBusy(false);
    }
  };

  const handleResendOtp = async () => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await requestOtp(phone);
      setInfo(
        res.otp_sent
          ? `New 6-digit OTP sent on WhatsApp to +${res.phone_number}.`
          : `OTP resend failed (${res.delivery?.reason || "WhatsApp offline"}).`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to resend OTP");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[#F7F6F2] text-[#161816]">
      <AppHeader health={null} />

      <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
          {/* Left: Account Form */}
          <section className="rounded-2xl border border-[#E2DFD7] bg-white p-6 shadow-sm md:col-span-7 sm:p-8">
            {step === "form" ? (
              <>
                <div className="flex gap-2 rounded-lg bg-[#F7F6F2] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setTab("login");
                      setError(null);
                      setInfo(null);
                    }}
                    className={`flex-1 rounded-md py-2 text-xs font-semibold transition sm:text-sm ${
                      tab === "login"
                        ? "bg-white text-[#161816] shadow-sm"
                        : "text-[#525651] hover:text-[#161816]"
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab("register");
                      setError(null);
                      setInfo(null);
                    }}
                    className={`flex-1 rounded-md py-2 text-xs font-semibold transition sm:text-sm ${
                      tab === "register"
                        ? "bg-white text-[#161816] shadow-sm"
                        : "text-[#525651] hover:text-[#161816]"
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                <div className="mt-5 space-y-1">
                  <h1 className="font-display text-xl font-semibold text-[#161816] sm:text-2xl">
                    {tab === "login"
                      ? "Welcome back to your OrderDesk"
                      : "Create your distributor account"}
                  </h1>
                  <p className="text-xs text-[#525651] sm:text-sm">
                    {tab === "login"
                      ? "Sign in with your verified WhatsApp number to manage your own catalog and orders."
                      : "We will send a 6-digit OTP to your WhatsApp number to verify your account."}
                  </p>
                </div>

                {error && (
                  <div className="mt-4 rounded-lg border border-[#E6C999] bg-[#FAF3E6] px-3.5 py-2.5 text-xs text-[#9A5B13]">
                    {error}
                  </div>
                )}
                {info && (
                  <div className="mt-4 rounded-lg border border-[#B9D6C9] bg-[#ECF5F0] px-3.5 py-2.5 text-xs text-[#1B4D3E]">
                    {info}
                  </div>
                )}

                {tab === "login" ? (
                  <form onSubmit={handleLogin} className="mt-5 space-y-4">
                    <label className="block space-y-1 text-xs">
                      <span className="font-semibold text-[#161816]">WhatsApp Mobile Number</span>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="e.g. 9876543210 or 919876543210"
                        className="touch-target w-full rounded-lg border border-[#D4CFC4] bg-[#F7F6F2] px-3 py-2.5 text-sm text-[#161816] focus:border-[#005588] focus:bg-white focus:outline-none"
                      />
                    </label>
                    <label className="block space-y-1 text-xs">
                      <span className="font-semibold text-[#161816]">Password</span>
                      <input
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="touch-target w-full rounded-lg border border-[#D4CFC4] bg-[#F7F6F2] px-3 py-2.5 text-sm text-[#161816] focus:border-[#005588] focus:bg-white focus:outline-none"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={busy}
                      className="tap-target flex w-full items-center justify-center gap-2 rounded-lg bg-[#1B4D3E] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#153E32] disabled:opacity-50"
                    >
                      {busy ? "Signing in..." : "Sign In"} <ArrowRight className="h-4 w-4" />
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleRegister} className="mt-5 space-y-3.5">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="block space-y-1 text-xs">
                        <span className="font-semibold text-[#161816]">Your Name</span>
                        <input
                          type="text"
                          required
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="e.g. Rajesh Gupta"
                          className="touch-target w-full rounded-lg border border-[#D4CFC4] bg-[#F7F6F2] px-3 py-2 text-sm text-[#161816] focus:border-[#005588] focus:bg-white focus:outline-none"
                        />
                      </label>
                      <label className="block space-y-1 text-xs">
                        <span className="font-semibold text-[#161816]">Shop / Business Name</span>
                        <input
                          type="text"
                          required
                          value={businessName}
                          onChange={(e) => setBusinessName(e.target.value)}
                          placeholder="e.g. Gupta Agencies"
                          className="touch-target w-full rounded-lg border border-[#D4CFC4] bg-[#F7F6F2] px-3 py-2 text-sm text-[#161816] focus:border-[#005588] focus:bg-white focus:outline-none"
                        />
                      </label>
                    </div>
                    <label className="block space-y-1 text-xs">
                      <span className="font-semibold text-[#161816]">
                        WhatsApp Number (OTP will be sent here)
                      </span>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="e.g. 9876543210"
                        className="touch-target w-full rounded-lg border border-[#D4CFC4] bg-[#F7F6F2] px-3 py-2 text-sm text-[#161816] focus:border-[#005588] focus:bg-white focus:outline-none"
                      />
                    </label>
                    <label className="block space-y-1 text-xs">
                      <span className="font-semibold text-[#161816]">Create Password</span>
                      <input
                        type="password"
                        required
                        minLength={4}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="At least 4 characters"
                        className="touch-target w-full rounded-lg border border-[#D4CFC4] bg-[#F7F6F2] px-3 py-2 text-sm text-[#161816] focus:border-[#005588] focus:bg-white focus:outline-none"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={busy}
                      className="tap-target flex w-full items-center justify-center gap-2 rounded-lg bg-[#1B4D3E] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#153E32] disabled:opacity-50"
                    >
                      <MessageCircle className="h-4 w-4" />
                      {busy ? "Sending WhatsApp OTP..." : "Create Account & Send WhatsApp OTP"}
                    </button>
                  </form>
                )}
              </>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <div className="flex items-center gap-2 text-[#1B4D3E]">
                  <KeyRound className="h-5 w-5" />
                  <h1 className="font-display text-xl font-semibold text-[#161816]">
                    Verify your WhatsApp OTP
                  </h1>
                </div>
                <p className="text-xs text-[#525651] sm:text-sm">
                  Enter the 6-digit code sent on WhatsApp to <span className="font-mono font-semibold">{phone}</span>.
                </p>

                {error && (
                  <div className="rounded-lg border border-[#E6C999] bg-[#FAF3E6] px-3.5 py-2.5 text-xs text-[#9A5B13]">
                    {error}
                  </div>
                )}
                {info && (
                  <div className="rounded-lg border border-[#B9D6C9] bg-[#ECF5F0] px-3.5 py-2.5 text-xs text-[#1B4D3E]">
                    {info}
                  </div>
                )}

                <label className="block space-y-1 text-xs">
                  <span className="font-semibold text-[#161816]">6-Digit OTP</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="123456"
                    className="touch-target w-full rounded-lg border border-[#005588] bg-[#F7F6F2] px-4 py-3 text-center font-mono text-lg tracking-[0.35em] text-[#161816] focus:bg-white focus:outline-none"
                    autoFocus
                  />
                </label>

                <button
                  type="submit"
                  disabled={busy}
                  className="tap-target flex w-full items-center justify-center gap-2 rounded-lg bg-[#1B4D3E] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#153E32] disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {busy ? "Verifying..." : "Verify & Open My Workspace"}
                </button>

                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => setStep("form")}
                    className="text-[#525651] hover:underline"
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleResendOtp}
                    className="font-semibold text-[#005588] hover:underline"
                  >
                    Resend OTP on WhatsApp
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* Right: Guest Demo + What You Get */}
          <aside className="flex flex-col justify-between gap-5 rounded-2xl border border-[#E2DFD7] bg-white p-6 md:col-span-5">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full bg-[#ECF5F0] px-3 py-1 text-xs font-semibold text-[#1B4D3E]">
                <Store className="h-3.5 w-3.5" /> Your Own Private Desk
              </div>
              <h2 className="font-display text-lg font-semibold text-[#161816]">
                Or try the pre-loaded Guest Demo
              </h2>
              <p className="text-xs leading-relaxed text-[#525651]">
                Guest mode keeps the existing sample catalog, buyers, and demo orders untouched so
                you can explore everything right away.
              </p>

              <ul className="space-y-2.5 text-xs text-[#525651]">
                <li className="flex items-start gap-2">
                  <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4D3E]" />
                  <span>
                    <strong className="text-[#161816]">Own Account:</strong> Verified via WhatsApp
                    OTP from our connected number.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4D3E]" />
                  <span>
                    <strong className="text-[#161816]">Own WhatsApp Link:</strong> Connect your own
                    WhatsApp number to receive customer orders.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4D3E]" />
                  <span>
                    <strong className="text-[#161816]">Own Catalog &amp; Reports:</strong> Add your
                    products, set sell prices, and export profit reports.
                  </span>
                </li>
              </ul>
            </div>

            <div className="space-y-2 border-t border-[#E2DFD7] pt-4">
              <button
                type="button"
                onClick={handleContinueGuest}
                className="tap-target flex w-full items-center justify-center gap-2 rounded-lg border border-[#D4CFC4] bg-[#F7F6F2] px-4 py-2.5 text-sm font-semibold text-[#161816] transition hover:border-[#005588] hover:bg-white"
              >
                Continue as Guest (Demo) <ArrowRight className="h-4 w-4" />
              </button>
              <div className="text-center text-[11px] text-[#525651]">
                <Link href="/" className="hover:underline">
                  Back to Home
                </Link>
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
