import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

export const OutroCard: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({ frame, fps, config: { damping: 20, stiffness: 130 } });
  const fadeIn = interpolate(frame, [0, 12], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const stack = [
    "Superlinked SIE (Whisper · Qwen3 · GLiNER2 · Qwen3Guard)",
    "Gemini Decision 1 & Vision",
    "FastAPI + SQLite / pgvector",
    "Next.js + NestJS Baileys Gateway",
  ];

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        backgroundColor: "#161816",
        color: "#F7F6F2",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "center",
        textAlign: "center",
        padding: "80px 120px",
        opacity: fadeIn,
        fontFamily:
          '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      }}
    >
      <div
        style={{
          padding: "10px 22px",
          borderRadius: 999,
          border: "1px solid rgba(110, 231, 183, 0.35)",
          backgroundColor: "rgba(27, 77, 62, 0.45)",
          color: "#6EE7B7",
          fontFamily: '"JetBrains Mono", monospace',
          fontSize: 20,
          fontWeight: 600,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
          transform: `translateY(${(1 - enter) * 16}px)`,
        }}
      >
        Kiro OrderDesk
      </div>

      <h2
        style={{
          marginTop: 32,
          marginBottom: 18,
          fontSize: 72,
          fontWeight: 800,
          letterSpacing: "-0.03em",
          lineHeight: 1.12,
          transform: `translateY(${(1 - enter) * 20}px)`,
        }}
      >
        Zero Missed Orders.
        <br />
        <span style={{ color: "#6EE7B7" }}>Zero Blind Guesses.</span>
      </h2>

      <div
        style={{
          marginTop: 36,
          display: "flex",
          flexWrap: "wrap",
          gap: 14,
          justifyContent: "center",
          maxWidth: 1200,
          opacity: enter,
        }}
      >
        {stack.map((item) => (
          <div
            key={item}
            style={{
              padding: "12px 22px",
              borderRadius: 10,
              border: "1px solid rgba(247, 246, 242, 0.16)",
              backgroundColor: "rgba(255, 255, 255, 0.06)",
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: 18,
              color: "#E2DFD7",
            }}
          >
            {item}
          </div>
        ))}
      </div>
    </div>
  );
};
