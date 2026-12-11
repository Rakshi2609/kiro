"use client";

import React, { useEffect, useState } from "react";
import { Download, Smartphone, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface InstallAppButtonProps {
  variant?: "header" | "hero";
}

export function InstallAppButton({ variant = "header" }: InstallAppButtonProps) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((window.navigator as { standalone?: boolean }).standalone);
    setIsStandalone(standalone);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsStandalone(true);
      setDeferredPrompt(null);
      setShowHelp(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  if (isStandalone) return null;

  const handleClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setDeferredPrompt(null);
      }
      return;
    }
    setShowHelp(true);
  };

  const btnClass =
    variant === "hero"
      ? "tap-target tap-press inline-flex items-center gap-2 rounded-md border border-white/35 bg-white/10 px-5 py-3 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/20"
      : "tap-target inline-flex items-center gap-1.5 rounded-md border border-[#1B4D3E]/30 bg-[#ECF5F0] px-2.5 py-1.5 text-xs font-semibold text-[#1B4D3E] transition hover:bg-[#1B4D3E] hover:text-white";

  return (
    <>
      <button type="button" onClick={() => void handleClick()} className={btnClass}>
        <Download className="h-3.5 w-3.5" />
        <span>Install App</span>
      </button>

      {showHelp && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setShowHelp(false)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-[#E2DFD7] bg-white p-5 text-[#161816] shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#ECF5F0] text-[#1B4D3E]">
                  <Smartphone className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-semibold">Install Kiro OrderDesk</h3>
                  <p className="text-[11px] text-[#525651]">Use it like a native app on phone or desktop</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHelp(false)}
                className="rounded p-1 text-[#525651] hover:bg-[#F7F6F2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 text-xs text-[#525651]">
              <div className="rounded-lg bg-[#F7F6F2] p-3">
                <span className="font-semibold text-[#161816]">Chrome / Edge / Android:</span>{" "}
                Tap the browser menu (<span className="font-mono">⋮</span>) or the install icon in the address bar and choose{" "}
                <span className="font-semibold text-[#161816]">Install app / Add to Home screen</span>.
              </div>
              <div className="rounded-lg bg-[#F7F6F2] p-3">
                <span className="font-semibold text-[#161816]">iPhone / iPad (Safari):</span>{" "}
                Tap the <span className="font-semibold text-[#161816]">Share</span> button and choose{" "}
                <span className="font-semibold text-[#161816]">Add to Home Screen</span>.
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
