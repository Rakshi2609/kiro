import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";

const ROOT = "/home/appu/hackathon/video";
const SCENES_PATH = path.join(ROOT, "scenes.json");
const OUT_AUDIO_DIR = path.join(ROOT, "studio", "public", "audio");
const OUT_DATA_DIR = path.join(ROOT, "studio", "src", "data");
const FFPROBE = path.join(
  ROOT,
  "studio/node_modules/@remotion/compositor-linux-x64-gnu/ffprobe"
);

fs.mkdirSync(OUT_AUDIO_DIR, { recursive: true });
fs.mkdirSync(OUT_DATA_DIR, { recursive: true });

const scenes = JSON.parse(fs.readFileSync(SCENES_PATH, "utf8"));
const VOICE = process.env.TTS_VOICE || "en-IN-PrabhatNeural";

function probeDurationMs(filePath) {
  const out = execFileSync(FFPROBE, [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    filePath,
  ])
    .toString()
    .trim();
  return Math.round(parseFloat(out) * 1000);
}

function formatSrtTime(ms) {
  const clamped = Math.max(0, Math.round(ms));
  const h = Math.floor(clamped / 3600000);
  const m = Math.floor((clamped % 3600000) / 60000);
  const s = Math.floor((clamped % 60000) / 1000);
  const rem = clamped % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(rem).padStart(3, "0")}`;
}

function buildCaptionsFromMetadata(metaItems, originalText) {
  const words = metaItems.filter((m) => m.Type === "WordBoundary");
  if (!words.length) {
    throw new Error("No WordBoundary events returned from Edge TTS");
  }
  const captions = [];
  let cursor = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i].Data;
    const startMs = Math.round(w.Offset / 10000);
    const durMs = Math.max(80, Math.round(w.Duration / 10000));
    const nextStart =
      i + 1 < words.length ? Math.round(words[i + 1].Data.Offset / 10000) : startMs + durMs;
    const endMs = Math.min(nextStart, startMs + durMs + 60);
    const token = w.text.Text;

    // Preserve punctuation attached to the word in originalText if present
    const foundAt = originalText.indexOf(token, cursor);
    let displayText = token;
    if (foundAt !== -1) {
      let endIdx = foundAt + token.length;
      while (
        endIdx < originalText.length &&
        /[.,!?;:—\-'"’”)]/.test(originalText[endIdx])
      ) {
        endIdx++;
      }
      displayText = originalText.slice(foundAt, endIdx);
      cursor = endIdx;
    }

    const cleanPiece = displayText.trim();
    captions.push({
      text: i === 0 ? cleanPiece : ` ${cleanPiece}`,
      startMs,
      endMs: Math.max(startMs + 60, endMs),
      timestampMs: Math.round((startMs + endMs) / 2),
      confidence: 1,
    });
  }
  return captions;
}

function captionsToSrtChunks(captions, offsetMs = 0, maxChars = 48, maxWords = 8) {
  const chunks = [];
  let cur = [];
  let curLen = 0;
  for (const cap of captions) {
    const t = cap.text.trim();
    const shouldSplit =
      cur.length >= maxWords ||
      (curLen > 0 && curLen + t.length + 1 > maxChars);
    if (shouldSplit) {
      chunks.push({
        startMs: cur[0].startMs + offsetMs,
        endMs: cur[cur.length - 1].endMs + offsetMs,
        text: cur.map((c) => c.text).join("").replace(/\s+/g, " ").trim(),
      });
      cur = [];
      curLen = 0;
    }
    cur.push(cap);
    curLen += t.length + 1;
  }
  if (cur.length) {
    chunks.push({
      startMs: cur[0].startMs + offsetMs,
      endMs: cur[cur.length - 1].endMs + offsetMs,
      text: cur.map((c) => c.text).join("").replace(/\s+/g, " ").trim(),
    });
  }
  return chunks;
}

async function main() {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(
    VOICE,
    OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
    {
      wordBoundaryEnabled: true,
      sentenceBoundaryEnabled: true,
    }
  );

  const manifest = [];
  const allSrtChunks = [];
  // Intro card duration in ms
  const INTRO_MS = 3200;
  const OUTRO_MS = 3500;
  const SCENE_PAD_MS = 700;
  let timelineCursorMs = INTRO_MS;

  for (const scene of scenes) {
    const tmpDir = path.join(ROOT, "_tmp_tts", scene.id);
    fs.mkdirSync(tmpDir, { recursive: true });
    console.log(`Synthesizing ${scene.id} with ${VOICE}...`);
    const { audioFilePath, metadataFilePath } = await tts.toFile(
      tmpDir,
      scene.narration,
      { rate: 1.04 }
    );
    const destAudio = path.join(OUT_AUDIO_DIR, `${scene.id}.mp3`);
    fs.copyFileSync(audioFilePath, destAudio);

    const rawMeta = JSON.parse(fs.readFileSync(metadataFilePath, "utf8"));
    const durationMs = probeDurationMs(destAudio);
    const captions = buildCaptionsFromMetadata(
      rawMeta.Metadata || [],
      scene.narration
    );

    const sceneDurationMs = durationMs + SCENE_PAD_MS;
    const srtChunks = captionsToSrtChunks(captions, timelineCursorMs + 250);
    allSrtChunks.push(...srtChunks);

    manifest.push({
      id: scene.id,
      title: scene.title,
      kicker: scene.kicker,
      narration: scene.narration,
      audioSrc: `audio/${scene.id}.mp3`,
      audioDurationMs: durationMs,
      sceneDurationMs,
      startMs: timelineCursorMs,
      captions,
    });

    timelineCursorMs += sceneDurationMs;
  }

  tts.close();

  const finalManifest = {
    voice: VOICE,
    fps: 30,
    introMs: INTRO_MS,
    outroMs: OUTRO_MS,
    totalDurationMs: timelineCursorMs + OUTRO_MS,
    scenes: manifest,
  };

  fs.writeFileSync(
    path.join(OUT_DATA_DIR, "timeline.json"),
    JSON.stringify(finalManifest, null, 2)
  );

  const srtText = allSrtChunks
    .map(
      (c, idx) =>
        `${idx + 1}\n${formatSrtTime(c.startMs)} --> ${formatSrtTime(c.endMs)}\n${c.text}\n`
    )
    .join("\n");
  fs.writeFileSync(path.join(ROOT, "subtitles.srt"), srtText);
  fs.writeFileSync(
    path.join(ROOT, "studio", "public", "subtitles.srt"),
    srtText
  );

  console.log(
    `Done! Total duration: ${(finalManifest.totalDurationMs / 1000).toFixed(2)}s`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
