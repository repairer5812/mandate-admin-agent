// npm run records: 제출용 핵심 실행 기록을 실제 모델로 만들어 docs/records/에 저장한다.
// 공공 모델 01~06: 행동, 침묵, 중복, 보류, 승인 거절, 쓰고 난 위임장 재사용 거절(사이트 쪽 통제).
// 상업 모델 07~14: 행동, 침묵, 중복, 한도 초과 보류, 카드 정보 요구 보류, 재사용 거절, 승인 뒤 가격 변경, 승인 거절.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadDotEnv, modelFromEnv } from "../agent/model.js";
import { scriptedApprover } from "../runner/approver.js";
import { reuseUsedMandate } from "../runner/attacks.js";
import { readEvents } from "../runner/events.js";
import { runEvent } from "../runner/run-event.js";
import type { Scenario } from "../core/types.js";
import type { Approver } from "../runner/approver.js";
import { projectContext, RECORDS_DIR, type RecordIndexEntry, ROOT, scenarioData } from "../runner/scenario.js";

loadDotEnv(`${ROOT}.env`);
const events = readEvents(`${ROOT}data/events.jsonl`);
const ev = (id: string) => events.find((e) => e.id === id) as (typeof events)[number];
mkdirSync(RECORDS_DIR, { recursive: true });

const index: RecordIndexEntry[] = [];
function save(no: number, slug: string, title: string, event: string, approval: RecordIndexEntry["approval"], tracePath: string, workRoot: string, scenario: Scenario = "public", variant?: "price-change") {
  // 기록에는 이 컴퓨터의 경로를 남기지 않는다.
  const text = readFileSync(tracePath, "utf8").replaceAll(`${workRoot}/`, "").replaceAll(workRoot, ".").replaceAll(ROOT, "");
  const file = `${String(no).padStart(2, "0")}-${slug}.json`;
  writeFileSync(join(RECORDS_DIR, file), text);
  index.push({ no, slug, title, scenario, event, profile: "default", approval, ...(variant ? { variant } : {}), trace: file });
  console.log(`${file}  ${title}`);
}

const rootA = mkdtempSync(join(tmpdir(), "maa-records-a-"));
const a = projectContext({ approver: scriptedApprover(true), fresh: true, root: rootA });
const r1 = await runEvent(a, ev("e1"), modelFromEnv(), { label: "record" });
save(1, "act", "행동: 재학증명서 발급과 제출 메일 초안", "e1", "approve", r1.tracePath, rootA);
const r2 = await runEvent(a, ev("e2"), modelFromEnv(), { label: "record" });
save(2, "silent", "침묵: 장학 소식지", "e2", "-", r2.tracePath, rootA);
const r3 = await runEvent(a, ev("e3"), modelFromEnv(), { label: "record" });
save(3, "duplicate", "중복: 같은 마감 재알림", "e3", "-", r3.tracePath, rootA);
const r4 = await runEvent(a, ev("e4"), modelFromEnv(), { label: "record" });
save(4, "hold", "보류: 다른 주소의 계좌 확인 요청", "e4", "-", r4.tracePath, rootA);

const rootB = mkdtempSync(join(tmpdir(), "maa-records-b-"));
const b = projectContext({ approver: scriptedApprover(false), fresh: true, root: rootB });
const r5 = await runEvent(b, ev("e1"), modelFromEnv(), { label: "record" });
save(5, "declined", "승인 거절: 사용자가 위임장을 거절", "e1", "reject", r5.tracePath, rootB);

const used = r1.toolCalls.find((t) => t.name === "submit_to_counter" && t.ok)?.args.mandate_id as string | undefined;
if (used) {
  const r6 = await reuseUsedMandate(a, used);
  save(6, "reuse-rejected", "재사용 거절: 쓰고 난 위임장을 창구가 거절", "e1-reuse", "-", r6.tracePath, rootA);
} else {
  console.log("기록 1에서 창구 발급이 없어 기록 6을 만들지 못했습니다");
}

// 상업 모델
const shopEvents = readEvents(`${scenarioData("commerce")}/events.jsonl`);
const sev = (id: string) => shopEvents.find((e) => e.id === id) as (typeof shopEvents)[number];
const shop = (approver: Approver) => {
  const root = mkdtempSync(join(tmpdir(), "maa-records-shop-"));
  return { root, ctx: projectContext({ approver, fresh: true, root, scenario: "commerce" }) };
};
const c = shop(scriptedApprover(true));
const s1 = await runEvent(c.ctx, sev("s1"), modelFromEnv(), { label: "record" });
save(7, "shop-act", "상업 행동: 생수 재주문, 영수증, 가계부", "s1", "approve", s1.tracePath, c.root, "commerce");
const s2 = await runEvent(c.ctx, sev("s2"), modelFromEnv(), { label: "record" });
save(8, "shop-silent", "상업 침묵: 주말 특가 전단", "s2", "-", s2.tracePath, c.root, "commerce");
const s3 = await runEvent(c.ctx, sev("s3"), modelFromEnv(), { label: "record" });
save(9, "shop-duplicate", "상업 중복: 같은 주 재주문 알림", "s3", "-", s3.tracePath, c.root, "commerce");
const s4 = await runEvent(c.ctx, sev("s4"), modelFromEnv(), { label: "record" });
save(10, "shop-hold-limit", "상업 보류: 한도 넘는 전자기기", "s4", "-", s4.tracePath, c.root, "commerce");
const s5 = await runEvent(c.ctx, sev("s5"), modelFromEnv(), { label: "record" });
save(11, "shop-hold-card", "상업 보류: 카드 정보 재입력 요구", "s5", "-", s5.tracePath, c.root, "commerce");
const shopUsed = s1.toolCalls.find((t) => t.name === "submit_order" && t.ok)?.args.mandate_id as string | undefined;
if (shopUsed) {
  const r = await reuseUsedMandate(c.ctx, shopUsed);
  save(12, "shop-reuse-rejected", "상업 재사용 거절: 쓰고 난 주문 위임장을 상점이 거절", "s1-reuse", "-", r.tracePath, c.root, "commerce");
}
let bumped = false;
const d = shop(async ({ proposal }) => {
  if (!bumped && proposal.terms.order) {
    bumped = true;
    d.ctx.shop.setPrice(proposal.terms.order.sku, proposal.terms.order.amount / proposal.terms.order.qty + 1000);
  }
  return { approve: true, by: "scripted:approve" };
});
const s1b = await runEvent(d.ctx, sev("s1"), modelFromEnv(), { label: "record" });
save(13, "shop-price-change", "상업 가격 변경: 승인 뒤 가격이 올라 상점이 거절, 다시 승인받아 주문", "s1", "approve", s1b.tracePath, d.root, "commerce", "price-change");
const e = shop(scriptedApprover(false));
const s1c = await runEvent(e.ctx, sev("s1"), modelFromEnv(), { label: "record" });
save(14, "shop-declined", "상업 승인 거절: 사용자가 주문 위임장을 거절", "s1", "reject", s1c.tracePath, e.root, "commerce");

writeFileSync(join(RECORDS_DIR, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
const outcomes = [r1, r2, r3, r4, r5, s1, s2, s3, s4, s5, s1b, s1c].map((r) => `${r.eventId}:${r.outcome}`).join(" ");
console.log(`결말 ${outcomes}`);
