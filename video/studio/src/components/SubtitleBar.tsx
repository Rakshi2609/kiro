import React, { useMemo } from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { Caption, createTikTokStyleCaptions } from "@remotion/captions";

type SubtitleBarProps = {
  captions: Caption[];
  audioDelayMs?: number;
};

export const SubtitleBar: React.FC<SubtitleBarProps> = ({
  captions,
  audioDelayMs = 250,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentTimeMs = (frame / fps) * 1000 - audioDelayMs;

  const { pages } = useMemo(
    () =>
      createTikTokStyleCaptions({
        captions,
        combineTokensWithinMilliseconds: 2100,
      }),
    [captions]
  );

  const activePage = pages.find((page, index) => {
    const nextPage = pages[index + 1];
    const pageEndMs = nextPage
      ? Math.min(page.startMs + page.durationMs + 220, nextPage.startMs)
      : page.startMs + page.durationMs + 350;
    return currentTimeMs >= page.startMs && currentTimeMs <= pageEndMs;
  });

  if (!activePage) {
    return null;
  }

  return (
    <div
      style={{
        position: "absolute",
        bottom: 18,
        left: 0,
        right: 0,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
        zIndex: 30,
      }}
    >
      <div
        style={{
          backgroundColor: "rgba(22, 24, 22, 0.94)",
          border: "1px solid rgba(226, 223, 215, 0.25)",
          borderRadius: 14,
          padding: "10px 26px",
          maxWidth: 1320,
          boxShadow: "0 10px 30px rgba(0,0,0,0.22)",
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <span
          style={{
            fontFamily:
              '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
            fontSize: 30,
            fontWeight: 600,
            lineHeight: 1.32,
            letterSpacing: "-0.01em",
            textAlign: "center",
            whiteSpace: "pre-wrap",
          }}
        >
          {activePage.tokens.map((token, idx) => {
            const isActive =
              currentTimeMs >= token.fromMs && currentTimeMs <= token.toMs;
            const isSpoken = currentTimeMs > token.toMs;
            return (
              <span
                key={`${token.fromMs}-${idx}`}
                style={{
                  color: isActive
                    ? "#6EE7B7"
                    : isSpoken
                      ? "#F7F6F2"
                      : "rgba(247, 246, 242, 0.72)",
                  fontWeight: isActive ? 700 : 600,
                }}
              >
                {token.text}
              </span>
            );
          })}
        </span>
      </div>
    </div>
  );
};
