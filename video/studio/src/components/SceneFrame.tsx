import React from "react";
import {
  Easing,
  interpolate,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Audio, Video } from "@remotion/media";
import type { Caption } from "@remotion/captions";
import { SubtitleBar } from "./SubtitleBar";

export type SceneSpec = {
  id: string;
  title: string;
  kicker: string;
  narration: string;
  audioSrc: string;
  audioDurationMs: number;
  sceneDurationMs: number;
  startMs: number;
  captions: Caption[];
};

type SceneFrameProps = {
  scene: SceneSpec;
  sceneIndex: number;
  totalScenes: number;
  totalDurationMs: number;
};

export const SceneFrame: React.FC<SceneFrameProps> = ({
  scene,
  sceneIndex,
  totalScenes,
  totalDurationMs,
}) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  const enterOpacity = interpolate(frame, [0, 10], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.ease,
  });

  const exitOpacity = interpolate(
    frame,
    [durationInFrames - 10, durationInFrames],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.ease }
  );

  const frameSpring = spring({
    frame,
    fps,
    config: { damping: 24, stiffness: 120 },
  });

  const frameScale = interpolate(frameSpring, [0, 1], [0.985, 1]);
  const audioDelayFrames = Math.round(0.25 * fps);
  const globalCurrentMs = scene.startMs + (frame / fps) * 1000;
  const globalPct = Math.min(
    100,
    Math.max(0, (globalCurrentMs / totalDurationMs) * 100)
  );

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        backgroundColor: "#F7F6F2",
        position: "relative",
        overflow: "hidden",
        opacity: Math.min(enterOpacity, exitOpacity),
        fontFamily:
          '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      }}
    >
      {/* Top global progress line */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: 4,
          backgroundColor: "#E2DFD7",
          zIndex: 40,
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${globalPct}%`,
            backgroundColor: "#1B4D3E",
          }}
        />
      </div>

      {/* Top scene header bar */}
      <div
        style={{
          position: "absolute",
          top: 12,
          left: 64,
          right: 64,
          height: 40,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          zIndex: 25,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span
            style={{
              fontWeight: 800,
              fontSize: 20,
              letterSpacing: "-0.02em",
              color: "#161816",
            }}
          >
            Kiro <span style={{ color: "#1B4D3E" }}>OrderDesk</span>
          </span>
          <span
            style={{
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: 13,
              fontWeight: 600,
              color: "#1B4D3E",
              backgroundColor: "#ECF5F0",
              border: "1px solid #B9D6C9",
              borderRadius: 999,
              padding: "3px 12px",
              letterSpacing: "0.04em",
            }}
          >
            {String(sceneIndex + 1).padStart(2, "0")} /{" "}
            {String(totalScenes).padStart(2, "0")} · {scene.kicker}
          </span>
        </div>

        <div
          style={{
            fontSize: 16,
            fontWeight: 600,
            color: "#525651",
          }}
        >
          {scene.title}
        </div>
      </div>

      {/* Centered crisp UI capture frame */}
      <div
        style={{
          position: "absolute",
          top: 60,
          left: "50%",
          width: 1664,
          height: 936,
          transform: `translateX(-50%) scale(${frameScale})`,
          transformOrigin: "center top",
          borderRadius: 16,
          overflow: "hidden",
          border: "1.5px solid #D4CFC4",
          boxShadow: "0 18px 48px rgba(22, 24, 22, 0.12)",
          backgroundColor: "#FFFFFF",
        }}
      >
        <Video
          src={staticFile(`clips/${scene.id}.mp4`)}
          muted
          objectFit="cover"
          style={{
            width: "100%",
            height: "100%",
          }}
        />
      </div>

      {/* Narration audio offset slightly so scene transition settles first */}
      <AudioWithDelay
        src={staticFile(scene.audioSrc)}
        delayFrames={audioDelayFrames}
      />

      {/* High-contrast active-word subtitle bar */}
      <SubtitleBar captions={scene.captions} audioDelayMs={250} />
    </div>
  );
};

const AudioWithDelay: React.FC<{ src: string; delayFrames: number }> = ({
  src,
  delayFrames,
}) => {
  return (
    <Sequence from={delayFrames}>
      <Audio src={src} volume={1} />
    </Sequence>
  );
};
