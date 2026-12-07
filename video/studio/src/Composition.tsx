import React from "react";
import { Composition, Sequence } from "remotion";
import timelineData from "./data/timeline.json";
import { IntroCard } from "./components/IntroCard";
import { OutroCard } from "./components/OutroCard";
import { SceneFrame, SceneSpec } from "./components/SceneFrame";

const FPS = timelineData.fps || 30;
const msToFrames = (ms: number) => Math.max(1, Math.round((ms / 1000) * FPS));

const INTRO_FRAMES = msToFrames(timelineData.introMs);
const OUTRO_FRAMES = msToFrames(timelineData.outroMs);
const SCENE_FRAMES = (timelineData.scenes as SceneSpec[]).map((s) =>
  msToFrames(s.sceneDurationMs)
);
const TOTAL_FRAMES =
  INTRO_FRAMES +
  SCENE_FRAMES.reduce((acc, v) => acc + v, 0) +
  OUTRO_FRAMES;

export const KiroDemoVideo: React.FC = () => {
  const scenes = timelineData.scenes as SceneSpec[];
  let cursor = INTRO_FRAMES;

  return (
    <div style={{ width: "100%", height: "100%", backgroundColor: "#F7F6F2" }}>
      <Sequence durationInFrames={INTRO_FRAMES} name="Intro">
        <IntroCard />
      </Sequence>

      {scenes.map((scene, idx) => {
        const from = cursor;
        const dur = SCENE_FRAMES[idx];
        cursor += dur;
        return (
          <Sequence
            key={scene.id}
            from={from}
            durationInFrames={dur}
            name={scene.id}
          >
            <SceneFrame
              scene={scene}
              sceneIndex={idx}
              totalScenes={scenes.length}
              totalDurationMs={timelineData.totalDurationMs}
            />
          </Sequence>
        );
      })}

      <Sequence from={cursor} durationInFrames={OUTRO_FRAMES} name="Outro">
        <OutroCard />
      </Sequence>
    </div>
  );
};

export const MyComposition: React.FC = () => {
  return (
    <Composition
      id="KiroOrderDeskDemo"
      component={KiroDemoVideo}
      durationInFrames={TOTAL_FRAMES}
      fps={FPS}
      width={1920}
      height={1080}
    />
  );
};
