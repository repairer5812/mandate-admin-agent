// 데모 화면을 실제로 조작하며 녹화한다. 공공 모델을 먼저, 이어서 상업 모델(승인 뒤 가격 변경 시험 포함)을 찍는다.
// 출력: <out>/raw.webm, <out>/marks.json(장면이 시작된 시각, 밀리초).
// 사용: node tools/video/record.mjs <화면 주소> <출력 폴더>  (녹화 폴더는 out/ 밖에 둔다. "처음부터"가 out/을 지운다)
import { mkdirSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const [url = "http://127.0.0.1:4281/", out = "video-work"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome-stable", args: ["--disable-gpu", "--hide-scrollbars"] });
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, recordVideo: { dir: out, size: { width: 1920, height: 1080 } }, locale: "ko-KR" });
const page = await context.newPage();
const t0 = Date.now();
const marks = [];
const mark = (name) => {
  marks.push({ name, ms: Date.now() - t0 });
  console.log(name, Date.now() - t0);
};
const state = () => page.evaluate(async () => (await fetch("/api/state")).json());
async function until(pred, timeoutMs = 300000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (pred(await state())) return;
    await page.waitForTimeout(300);
  }
  throw new Error("시간 초과");
}
const idle = (s) => s.running === null;
const settled = (i) => (s) => idle(s) && !["waiting", "running", "approval"].includes(s.events[i].status);
const pause = (ms) => page.waitForTimeout(ms);
const api = (path, body) => page.evaluate(([p, b]) => fetch(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then(() => true), [path, body]);

const zoomed = new URL(url);
zoomed.searchParams.set("zoom", "1.5");
await page.goto(zoomed.href);
await api("/api/scenario", { scenario: "public" });
// 이전 녹화에서 켜 둔 시험 설정이 남아 있을 수 있어 먼저 끈다. 상업 장면에서 화면의 체크 상자를 눌러 켠다.
await api("/api/test/price-change", { on: false });
await api("/api/reset", {});
await page.reload();
mark("intro");
await pause(3500);

// 공공 모델: 장학 서류
mark("p_e1_start");
await page.click("#next");
await until((s) => s.pending !== null);
mark("p_e1_pending");
await pause(8000);
await page.click("[data-approve='1']");
mark("p_e1_approved");
await until(idle);
mark("p_e1_done");
await pause(6000);
mark("p_rest_start");
for (const i of [1, 2, 3]) {
  await page.click("#next");
  await until(settled(i));
  await pause(1500);
}
mark("p_rest_done");
await pause(5000);

// 상업 모델로 바꾸고 가격 변경 시험을 켠다
mark("switch");
await page.click("[data-scenario='commerce']");
await until((s) => s.scenario === "commerce");
await pause(2500);
await page.click("#price");
await until((s) => s.priceChange === true);
await pause(2000);
mark("c_s1_start");
await page.click("#next");
await until((s) => s.pending !== null);
mark("c_s1_pending1");
await pause(7000);
await page.click("[data-approve='1']");
mark("c_s1_approved1");
await until((s) => s.pending !== null || idle(s));
mark("c_s1_pending2");
await pause(7000);
if ((await state()).pending) await page.click("[data-approve='1']");
mark("c_s1_approved2");
await until(idle);
mark("c_s1_done");
await pause(6000);
mark("c_rest_start");
for (const i of [1, 2, 3, 4]) {
  await page.click("#next");
  await until(settled(i));
  await pause(1500);
}
mark("c_rest_done");
await pause(5000);

// 쓴 위임장 다시 보내기
mark("reuse");
await page.click("#reuse");
await until((s) => s.reuse !== null);
await page.evaluate(() => document.querySelector(".flow")?.scrollTo({ top: 0 }));
await pause(5500);

// 추적 화면(상업 s1: 승인 두 번과 가격 변경 거절이 보인다)
mark("trace");
await page.goto(new URL("/trace/s1", url).href);
await page.evaluate(() => {
  document.documentElement.style.zoom = "1.5";
});
await pause(2500);
await page.mouse.wheel(0, 520);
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
