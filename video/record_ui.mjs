import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";

const EXEC =
  "/home/appu/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome";
const ROOT = "/home/appu/hackathon/video";
const TIMELINE = JSON.parse(
  fs.readFileSync(path.join(ROOT, "studio/src/data/timeline.json"), "utf8")
);
const FFMPEG = path.join(
  ROOT,
  "studio/node_modules/@remotion/compositor-linux-x64-gnu/ffmpeg"
);
const CLIPS_DIR = path.join(ROOT, "studio/public/clips");
fs.mkdirSync(CLIPS_DIR, { recursive: true });

async function smoothScrollTo(page, targetY, durationMs = 1200) {
  await page.evaluate(
    ({ y, ms }) =>
      new Promise((resolve) => {
        const startY = window.scrollY;
        const delta = y - startY;
        const t0 = performance.now();
        const ease = (t) =>
          t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        function step(now) {
          const p = Math.min(1, (now - t0) / ms);
          window.scrollTo(0, startY + delta * ease(p));
          if (p < 1) requestAnimationFrame(step);
          else resolve();
        }
        requestAnimationFrame(step);
      }),
    { y: targetY, ms: durationMs }
  );
}

async function waitPageReady(page, url, selector) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  if (selector) {
    await page.locator(selector).first().waitFor({ state: "visible", timeout: 20000 });
  }
  await page.waitForTimeout(900);
}

async function recordScene(browser, sceneId, targetDurationMs, fn) {
  const tmpDir = path.join(ROOT, "_tmp_rec", sceneId);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.mkdirSync(tmpDir, { recursive: true });

  const ctxStart = Date.now();
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    recordVideo: { dir: tmpDir, size: { width: 1920, height: 1080 } },
  });
  const page = await context.newPage();

  const { trimStartMs } = await fn(page, ctxStart);
  const elapsedAfterTrim = Date.now() - (ctxStart + trimStartMs);
  const remaining = Math.max(800, targetDurationMs + 1200 - elapsedAfterTrim);
  await page.waitForTimeout(remaining);

  const video = page.video();
  await context.close();
  const rawPath = await video.path();

  const outMp4 = path.join(CLIPS_DIR, `${sceneId}.mp4`);
  const trimSec = Math.max(0, trimStartMs / 1000).toFixed(3);
  const durSec = ((targetDurationMs + 600) / 1000).toFixed(3);

  console.log(
    `Encoding ${sceneId}.mp4 (trim=${trimSec}s, dur=${durSec}s)...`
  );
  execFileSync(FFMPEG, [
    "-y",
    "-ss",
    trimSec,
    "-i",
    rawPath,
    "-t",
    durSec,
    "-r",
    "30",
    "-c:v",
    "libx264",
    "-preset",
    "fast",
    "-crf",
    "16",
    "-pix_fmt",
    "yuv420p",
    "-an",
    outMp4,
  ]);
  console.log(`Saved ${outMp4}`);
}

async function main() {
  const browser = await chromium.launch({
    executablePath: EXEC,
    headless: true,
    args: ["--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader"],
  });

  // Pre-warm all routes so Next.js dev server compiles them before recording
  const warmPage = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  for (const r of ["/", "/desk", "/ledger", "/summary", "/settings"]) {
    console.log("Warming", r);
    await warmPage.goto(`http://localhost:3000${r}`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await warmPage.waitForTimeout(1800);
  }
  await warmPage.close();

  const byId = Object.fromEntries(TIMELINE.scenes.map((s) => [s.id, s]));

  // Scene 1: Overview (/)
  await recordScene(browser, "01_overview", byId["01_overview"].sceneDurationMs, async (page, ctxStart) => {
    await waitPageReady(page, "http://localhost:3000/", "h1");
    // Wait until Active Threads stat finishes loading so no dash placeholder appears
    await page.waitForFunction(() => {
      const labels = Array.from(document.querySelectorAll("div"));
      const label = labels.find((el) => el.textContent?.trim() === "Active Threads");
      const val = label?.nextElementSibling?.textContent?.trim();
      return val && val !== "—";
    }, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(400);
    const trimStartMs = Date.now() - ctxStart;
    await page.waitForTimeout(3600);
    await smoothScrollTo(page, 920, 1400);
    await page.waitForTimeout(3800);
    await smoothScrollTo(page, 1850, 1400);
    await page.waitForTimeout(3800);
    await smoothScrollTo(page, 2750, 1400);
    await page.waitForTimeout(2500);
    return { trimStartMs };
  });

  // Scene 2: Order Desk — Hinglish SKU Match + Ambiguity Clarification (/desk)
  await recordScene(browser, "02_desk_orders", byId["02_desk_orders"].sceneDurationMs, async (page, ctxStart) => {
    await waitPageReady(page, "http://localhost:3000/desk", "button:has-text('Tanush Kirana & Supermart')");
    // Select Tanush Kirana & Supermart (Maggi 12 wala box + Tata Salt)
    await page.locator("button:has-text('Tanush Kirana & Supermart')").first().click();
    await page.waitForTimeout(900);
    const trimStartMs = Date.now() - ctxStart;

    await page.waitForTimeout(4200);
    // Toggle Raw JSON tab then back to Order Review
    const rawBtn = page.locator("button:has-text('Raw JSON')").first();
    if (await rawBtn.isVisible()) {
      await rawBtn.click();
      await page.waitForTimeout(2400);
      await page.locator("button:has-text('Order Review')").first().click();
      await page.waitForTimeout(1800);
    }
    // Expand Traces bar briefly
    const traceBtn = page.locator("button:has-text('Traces')").first();
    if (await traceBtn.isVisible()) {
      await traceBtn.click();
      await page.waitForTimeout(2800);
      await traceBtn.click();
      await page.waitForTimeout(500);
    }
    // Go to page 2 and select ambiguous "20 atta aur 5 cold drink" / "Ok make it 2 boxes only" thread (needs_clarification)
    const nextBtn = page.locator("button:has-text('Next')").first();
    if (await nextBtn.isVisible()) {
      await nextBtn.click();
      await page.waitForTimeout(500);
    }
    await page.locator("button:has-text('Ok make it 2 boxes only')").first().click();
    await page.waitForTimeout(6500);
    return { trimStartMs };
  });

  // Scene 3: Credit Hold + Ledger (/desk -> /ledger)
  await recordScene(browser, "03_credit_ledger", byId["03_credit_ledger"].sceneDurationMs, async (page, ctxStart) => {
    await waitPageReady(page, "http://localhost:3000/desk", "button:has-text('Ayushi S Store')");
    await page.locator("button:has-text('held credit')").first().click();
    await page.waitForTimeout(900);
    const trimStartMs = Date.now() - ctxStart;

    await page.waitForTimeout(6800);
    // Navigate to Ledger via header link
    await page.locator("a[href='/ledger']").first().click();
    await page.locator("h1:has-text('Buyer Ledger')").first().waitFor({ state: "visible", timeout: 15000 });
    await page.waitForTimeout(4500);

    // Scroll to show Buyer Credit Ledger & SKU Catalog
    await smoothScrollTo(page, 520, 1200);
    await page.waitForTimeout(5500);
    await smoothScrollTo(page, 1080, 1200);
    await page.waitForTimeout(4000);
    return { trimStartMs };
  });

  // Scene 4: Daily Summary + WhatsApp Settings (/summary -> /settings)
  await recordScene(browser, "04_summary_settings", byId["04_summary_settings"].sceneDurationMs, async (page, ctxStart) => {
    await waitPageReady(page, "http://localhost:3000/summary", "h1:has-text('Daily Summary')");
    await page.locator("text=Generating daily summary...").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(500);
    const emptyText = await page.locator("text=No inbound orders or messages recorded").isVisible().catch(() => false);
    if (emptyText) {
      await page.locator("button:has-text('All Activity')").first().click();
      await page.locator("text=Generating daily summary...").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(800);
    }
    const trimStartMs = Date.now() - ctxStart;

    await page.waitForTimeout(4500);
    await smoothScrollTo(page, 560, 1200);
    await page.waitForTimeout(4200);

    // Navigate to Settings via header link
    await page.locator("a[href='/settings']").first().click();
    await page.locator("h1:has-text('WhatsApp Session')").first().waitFor({ state: "visible", timeout: 15000 });
    await page.waitForTimeout(900);
    // Mask live personal phone JID in DOM for public demo video privacy
    await page.evaluate(() => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (node.nodeValue && /\d{10,15}(?::\d+)?@s\.whatsapp\.net/.test(node.nodeValue)) {
          node.nodeValue = node.nodeValue.replace(
            /\d{10,15}(?::\d+)?@s\.whatsapp\.net/g,
            "9198XXXXXX17@s.whatsapp.net"
          );
        }
      }
    });
    await page.waitForTimeout(2400);
    await smoothScrollTo(page, 250, 1000);
    await page.waitForTimeout(4200);
    return { trimStartMs };
  });

  await browser.close();
  console.log("All 4 UI clips recorded and encoded cleanly!");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
