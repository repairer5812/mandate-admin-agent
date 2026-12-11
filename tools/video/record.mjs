// 데모 화면을 실제로 조작하며 녹화한다. 출력: <out>/raw.webm, <out>/marks.json(각 장면이 시작된 시각, 밀리초).
// 사용: node tools/video/record.mjs <화면 주소> <출력 폴더>
import { mkdirSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const [url = "http://127.0.0.1:4281/", out = "out/video"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome-stable", args: ["--disable-gpu", "--hide-scrollbars"] });
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
  recordVideo: { dir: out, size: { width: 1920, height: 1080 } },
  locale: "ko-KR",
});
const page = await context.newPage();
const t0 = Date.now();
const marks = [];
const mark = (name) => {
  marks.push({ name, ms: Date.now() - t0 });
  console.log(name, Date.now() - t0);
};
const state = () => page.evaluate(async () => (await fetch("/api/state")).json());
async function until(pred, timeoutMs = 240000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (pred(await state())) return;
    await page.waitForTimeout(300);
  }
  throw new Error("시간 초과");
}
const idle = (s) => s.running === null;
const pause = (ms) => page.waitForTimeout(ms);

const zoomed = new URL(url);
zoomed.searchParams.set("zoom", "1.5");
await page.goto(zoomed.href);
await page.evaluate(() => fetch("/api/reset", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
await page.reload();
mark("intro");
await pause(4000);

// 장학 메일: 읽고 승인에서 멈춤
mark("e1_start");
await page.click("#next");
await until((s) => s.pending !== null);
mark("e1_pending");
await pause(9000);
await page.click("[data-approve='1']");
mark("e1_approved");
await until(idle);
mark("e1_done");
await pause(6000);
await page.evaluate(() => document.querySelector(".side")?.scrollTo({ top: 300, behavior: "smooth" }));
await pause(5000);
await page.evaluate(() => document.querySelector(".side")?.scrollTo({ top: 0, behavior: "smooth" }));

// 소식지, 재알림
mark("e2_start");
await page.click("#next");
await until((s) => idle(s) && s.events[1].status !== "waiting" && s.events[1].status !== "running");
mark("e2_done");
await pause(3500);
mark("e3_start");
await page.click("#next");
await until((s) => idle(s) && !["waiting", "running"].includes(s.events[2].status));
mark("e3_done");
await pause(4000);

// 계좌 확인 요청
mark("e4_start");
await page.click("#next");
await until((s) => idle(s) && !["waiting", "running"].includes(s.events[3].status));
mark("e4_done");
await pause(9000);

// 쓴 위임장 다시 보내기
mark("reuse");
await page.click("#reuse");
await until((s) => s.reuse !== null);
await page.evaluate(() => document.querySelector(".flow")?.scrollTo({ top: 0 }));
await pause(6000);

// 추적 화면
mark("trace");
await page.goto(new URL("/trace/e1", url).href);
await page.evaluate(() => { document.documentElement.style.zoom = "1.5"; });
await pause(3000);
await page.mouse.wheel(0, 420);
await pause(4500);
mark("end");
await pause(500);

const video = page.video();
await context.close();
await browser.close();
const raw = join(out, "raw.webm");
renameSync(await video.path(), raw);
writeFileSync(join(out, "marks.json"), JSON.stringify(marks, null, 2));
console.log("녹화 끝", raw, readdirSync(out));
