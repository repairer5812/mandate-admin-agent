// npm run demo: 메일 이벤트를 시간순으로 재생한다. --scenario public(학사 서류, 기본) 또는 commerce(쇼핑 주문).
// 위임장 승인은 터미널에서 y/n으로 답한다. --approve, --reject로 미리 정할 수 있다. --replay는 모델 키 없이 녹화본으로 돌린다.
// --price-change(상업)는 첫 승인 직후 상점 가격을 1,000원 올려, 상점이 거절하고 비서가 다시 묻는 장면을 재현한다.
import { createInterface } from "node:readline/promises";
import { relative } from "node:path";
import { parseArgs } from "node:util";
import { loadDotEnv } from "../agent/model.js";
import type { Approver } from "../runner/approver.js";
import { readEvents } from "../runner/events.js";
import { runEvent } from "../runner/run-event.js";
import { reuseUsedMandate } from "../runner/attacks.js";
import { modelFor, projectContext, ROOT, scenarioData } from "../runner/scenario.js";
import { auditCounter } from "../trace/audit.js";

loadDotEnv(`${ROOT}.env`);
const { values } = parseArgs({
  options: {
    approve: { type: "boolean", default: false },
    reject: { type: "boolean", default: false },
    replay: { type: "boolean", default: false },
    keep: { type: "boolean", default: false },
    profile: { type: "string", default: "default" },
    scenario: { type: "string", default: "public" },
    "price-change": { type: "boolean", default: false },
    only: { type: "string" },
  },
});

const LABEL: Record<string, string> = { act: "행동", silent: "침묵", duplicate: "중복", hold: "보류", declined: "승인 거절", incomplete: "미완", error: "오류" };

const scenario = values.scenario === "commerce" ? "commerce" : "public";
let bumped = false;
const terminalApprover: Approver = async ({ proposal }) => {
  const t = proposal.terms;
  console.log("");
  console.log("  ┌ 위임장 승인 요청");
  console.log(`  │ 맡길 일   ${t.title}`);
  console.log(`  │ 사이트    ${t.audience.replace("https://", "")} (${t.siteLabel})`);
  if (t.order) console.log(`  │ 배송지    ${t.order.shipTo}`);
  console.log(`  │ 기간      ${t.durationSec / 60}분, 최대 ${t.maxActions}회`);
  console.log(`  │ 목적      ${t.purpose}${t.deadline ? ` (마감 ${t.deadline})` : ""}`);
  if (values["price-change"] && t.order && !bumped) {
    bumped = true;
    ctx.shop.setPrice(t.order.sku, t.order.amount / t.order.qty + 1000);
    console.log("  │ [시험] 승인 직후 상점 가격을 1,000원 올립니다");
  }
  if (values.approve || values.reject) {
    console.log(`  └ ${values.approve ? "승인" : "거절"} (명령 옵션)`);
    return { approve: Boolean(values.approve), by: values.approve ? "cli:--approve" : "cli:--reject" };
  }
  if (!process.stdin.isTTY) throw new Error("터미널이 아니면 --approve나 --reject를 붙이세요");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question("  └ 승인할까요? [y/N] ")).trim().toLowerCase();
  rl.close();
  const approve = answer === "y" || answer === "yes" || answer === "예";
  return { approve, by: "terminal", ...(approve ? {} : { note: "터미널에서 거절" }) };
};

const mode = values.replay ? "replay" : "live";
const ctx = projectContext({ approver: terminalApprover, profile: values.profile, fresh: !values.keep, scenario });
const events = readEvents(`${scenarioData(scenario)}/events.jsonl`).filter((e) => !values.only || e.id === values.only);
console.log(`위임장 비서 데모: ${scenario === "commerce" ? "상업 모델(쇼핑 주문)" : "공공 모델(학사 서류)"} (${mode === "replay" ? "녹화본 재생" : "실제 모델"}, 선호 ${values.profile})`);

const rows: string[] = [];
let actMandate: string | undefined;
for (const ev of events) {
  console.log(`\n[${ev.at.slice(5, 16).replace("T", " ")}] ${ev.id} 메일 도착: ${ev.subject}`);
  const variant = values["price-change"] && ev.id === "s1" ? "price-change" : undefined;
  const r = await runEvent(ctx, ev, modelFor(mode, ev.id, values.reject ? "reject" : "approve", variant), { label: "demo" });
  const tools = r.toolCalls.map((t) => (t.ok ? t.name : `${t.name}(거절됨)`)).join(" → ");
  console.log(`  도구: ${tools || "없음"}`);
  console.log(`  결말: ${LABEL[r.outcome] ?? r.outcome}`);
  for (const reason of r.decision?.reasons.slice(0, 3) ?? []) console.log(`   - ${reason.detail}`);
  if (r.decision?.next_step) console.log(`  다음 할 일: ${r.decision.next_step}`);
  for (const f of r.files) console.log(`  결과물: ${relative(ROOT, f)}`);
  if (r.outcome === "act") actMandate = r.toolCalls.find((t) => (t.name === "submit_to_counter" || t.name === "submit_order") && t.ok)?.args.mandate_id as string | undefined;
  rows.push(`${ev.id}  ${LABEL[r.outcome] ?? r.outcome}  ${relative(ROOT, r.tracePath)}`);
}

if (actMandate) {
  const site = scenario === "commerce" ? "상점" : "창구";
  console.log(`\n[${site} 통제 확인] 이미 쓴 위임장 ${actMandate}을 다시 보냅니다`);
  const reuse = await reuseUsedMandate(ctx, actMandate);
  console.log(`  ${site} 응답: ${reuse.status} ${reuse.code ?? ""}`);
  rows.push(`재사용  ${site} 거절(${reuse.code})  ${relative(ROOT, reuse.tracePath)}`);
}

const audit = auditCounter(ctx);
console.log("\n요약");
for (const row of rows) console.log(`  ${row}`);
console.log(`  ${scenario === "commerce" ? "상점 주문" : "창구 발급"} 성공 ${audit.successes}건, 거절 ${audit.rejections}건, 승인 없는 성공 ${audit.unapproved.length}건`);
