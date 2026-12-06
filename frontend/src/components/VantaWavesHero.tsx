"use client";

import React, { useEffect, useRef } from "react";

declare global {
  interface Window {
    THREE?: unknown;
    VANTA?: {
      WAVES?: (opts: Record<string, unknown>) => { destroy: () => void };
    };
  }
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`) as HTMLScriptElement | null;
    if (existing) {
      if (existing.dataset.loaded === "true") {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error(`Failed to load ${src}`)), {
        once: true,
      });
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.addEventListener(
      "load",
      () => {
        script.dataset.loaded = "true";
        resolve();
      },
      { once: true },
    );
    script.addEventListener("error", () => reject(new Error(`Failed to load ${src}`)), {
      once: true,
    });
    document.head.appendChild(script);
  });
}

interface VantaWavesHeroProps {
  children: React.ReactNode;
}

export function VantaWavesHero({ children }: VantaWavesHeroProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let effect: { destroy: () => void } | null = null;
    let cancelled = false;

    async function initVanta() {
      try {
        await loadScript(
          "https://cdnjs.cloudflare.com/ajax/libs/three.js/r134/three.min.js",
        );
        await loadScript(
          "https://cdn.jsdelivr.net/npm/vanta@0.5.24/dist/vanta.waves.min.js",
        );

        if (cancelled || !containerRef.current || !window.VANTA?.WAVES) return;

        effect = window.VANTA.WAVES({
          el: containerRef.current,
          mouseControls: true,
          touchControls: true,
          gyroControls: false,
          minHeight: 200.0,
          minWidth: 200.0,
          scale: 1.0,
          scaleMobile: 1.0,
          color: 0x005588,
          shininess: 30,
          waveHeight: 15,
          waveSpeed: 1,
          zoom: 1,
        });
      } catch {
        // Fallback solid #005588 background remains active if CDN scripts fail
      }
    }

    initVanta();

    return () => {
      cancelled = true;
      if (effect) {
        effect.destroy();
      }
    };
  }, []);

  return (
    <section className="relative w-full overflow-hidden bg-[#003E63] text-white">
      <div
        ref={containerRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />
      {/* Subtle scrim so white typography stays crisp over wave highlights */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[#002840]/35"
      />
      <div className="relative z-10 w-full">{children}</div>
    </section>
  );
}
