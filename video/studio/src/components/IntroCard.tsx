import React from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

export const IntroCard: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  const badgeProgress = spring({ frame, fps, config: { damping: 18, stiffness: 140 } });
  const titleProgress = spring({
    frame: Math.max(0, frame - 6),
    fps,
    config: { damping: 20, stiffness: 130 },
  });
  const pillsProgress = spring({
    frame: Math.max(0, frame - 14),
    fps,
    config: { damping: 20, stiffness: 120 },
  });

  const fadeOut = interpolate(
    frame,
    [durationInFrames - 12, durationInFrames],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.ease }
  );

  const formats = [
    "Hinglish WhatsApp Text",
    "Marathi & Hindi Voice Notes",
    "Handwritten Chit OCR",
    "PDF Purchase Orders",
  ];

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        backgroundColor: "#F7F6F2",
        color: "#161816",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "center",
        padding: "80px 120px",
        position: "relative",
        opacity: fadeOut,
        fontFamily:
          '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      }}
    >
      {/* Subtle architectural grid */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage:
            "radial-gradient(#D4CFC4 1.2px, transparent 1.2px)",
          backgroundSize: "32px 32px",
          opacity: 0.55,
        }}
      />

      <div
        style={{
          position: "relative",
          zIndex: 2,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
          maxWidth: 1360,
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 12,
            padding: "10px 22px",
            borderRadius: 999,
            border: "1.5px solid #B9D6C9",
            backgroundColor: "#ECF5F0",
            color: "#1B4D3E",
            fontFamily: '"JetBrains Mono", monospace',
            fontSize: 20,
            fontWeight: 600,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
            opacity: badgeProgress,
            transform: `translateY(${(1 - badgeProgress) * 18}px)`,
          }}
        >
          <span
            style={{
              width: 10,
              height: 10,
              borderRadius: 999,
              backgroundColor: "#1B4D3E",
            }}
          />
          Kiro OrderDesk · Agentic B2B Distributor Copilot
        </div>

        <h1
          style={{
            marginTop: 34,
            marginBottom: 22,
            fontSize: 78,
            fontWeight: 800,
            lineHeight: 1.08,
            letterSpacing: "-0.03em",
            color: "#161816",
            opacity: titleProgress,
            transform: `translateY(${(1 - titleProgress) * 24}px)`,
          }}
        >
          Autonomous WhatsApp Order Desk
          <br />
          <span style={{ color: "#1B4D3E" }}>for Indian B2B Distributors</span>
        </h1>

        <p
          style={{
            fontSize: 30,
            color: "#525651",
            maxWidth: 1040,
            lineHeight: 1.45,
            margin: 0,
            opacity: titleProgress,
          }}
        >
          Unstructured WhatsApp orders into verified, credit-checked ERP drafts—with
          human-in-the-loop approval.
        </p>

        <div
          style={{
            marginTop: 44,
            display: "flex",
            flexWrap: "wrap",
            gap: 16,
            justifyContent: "center",
            opacity: pillsProgress,
            transform: `translateY(${(1 - pillsProgress) * 20}px)`,
          }}
        >
          {formats.map((item) => (
            <div
              key={item}
              style={{
                padding: "14px 24px",
                borderRadius: 12,
                backgroundColor: "#FFFFFF",
                border: "1.5px solid #E2DFD7",
                fontSize: 22,
                fontWeight: 600,
                color: "#161816",
                boxShadow: "0 4px 16px rgba(22, 24, 22, 0.05)",
              }}
            >
              {item}
            </div>
          ))}
        </div>

        <div
          style={{
            marginTop: 42,
            fontFamily: '"JetBrains Mono", monospace',
            fontSize: 18,
            color: "#005588",
            fontWeight: 600,
            letterSpacing: "0.03em",
            opacity: pillsProgress,
          }}
        >
          POWERED BY SUPERLINKED INFERENCE ENGINE · GEMINI DECISION 1 · BAILEYS
        </div>
      </div>
    </div>
  );
};
