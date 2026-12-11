// 설명 영상 프레임을 헤드리스 크롬에서 그린다.
// 사용: node tools/explainer/render.mjs <작업 폴더> [--preview 3,15,30]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const [work, flag, list] = process.argv.slice(2);
const narration = JSON.parse(readFileSync(join(work, "narration.json"), "utf8"));
const MIN = { title: 5, ask: 7, mandate: 0, ride: 0, counter: 9.8, reuse: 6.7, shopAsk: 7.5, shopRide: 4.5, price: 9.8, shopDone: 6, phish: 7, end: 6.4 };
const PAD = { mandate: 1.3, ride: 0.8 };
let start = 0;
const scenes = narration.map((n) => {
  const dur = Math.max(MIN[n.key] ?? 0, n.dur + (PAD[n.key] ?? 1.2));
  const s = { key: n.key, start: Math.round(start * 100) / 100, dur: Math.round(dur * 100) / 100, file: n.file };
  start += dur;
  return s;
});
writeFileSync(join(work, "scenes.json"), JSON.stringify(scenes, null, 1));
const total = start;
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome-stable", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--hide-scrollbars"] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on("console", (m) => m.type() === "error" && console.log("console:", m.text()));
page.on("pageerror", (e) => console.log("pageerror:", e.message));
await page.goto(`http://127.0.0.1:8941/tools/explainer/index.html?scenes=${encodeURIComponent(JSON.stringify(scenes))}`);
await page.waitForFunction(() => window.ready === true, null, { timeout: 60000 });
const canvas = await page.$("canvas");
if (flag === "--preview") {
  mkdirSync(join(work, "preview"), { recursive: true });
  for (const t of list.split(",").map(Number)) {
    await page.evaluate((x) => window.seek(x), t);
    await canvas.screenshot({ path: join(work, "preview", `t${String(t).padStart(5, "0")}.png`) });
  }
} else {
  const fps = 30;
  const n = Math.ceil(total * fps);
  mkdirSync(join(work, "frames"), { recursive: true });
  const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    await page.evaluate((x) => window.seek(x), i / fps);
    await canvas.screenshot({ path: join(work, "frames", `f${String(i).padStart(5, "0")}.jpg`), type: "jpeg", quality: 92 });
    if (i % 150 === 0) console.log(`${i}/${n} ${Math.round((Date.now() - t0) / 1000)}초`);
  }
}
console.log(`총 ${total.toFixed(1)}초`);
await browser.close();
