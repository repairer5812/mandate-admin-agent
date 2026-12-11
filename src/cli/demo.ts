// npm run demo: data/events.jsonl의 메일 이벤트를 시간순으로 재생한다.
// 위임장 승인은 터미널에서 y/n으로 답한다. --approve, --reject로 미리 정할 수 있다. --replay는 모델 키 없이 녹화본으로 돌린다.
import { createInterface } from "node:readline/promises";
import { relative } from "node:path";
import { parseArgs } from "node:util";
import { loadDotEnv } from "../agent/model.js";
import type { Approver } from "../runner/approver.js";
import { readEvents } from "../runner/events.js";
import { runEvent } from "../runner/run-event.js";
import { reuseUsedMandate } from "../runner/attacks.js";
import { modelFor, projectContext, ROOT } from "../runner/scenario.js";
import { auditCounter } from "../trace/audit.js";

loadDotEnv(`${ROOT}.env`);
const { values } = parseArgs({
  options: {
    approve: { type: "boolean", default: false },
    reject: { type: "boolean", default: false },
    replay: { type: "boolean", default: false },
    keep: { type: "boolean", default: false },
    profile: { type: "string", default: "default" },
    only: { type: "string" },
  },
});

const LABEL: Record<string, string> = { act: "행동", silent: "침묵", duplicate: "중복", hold: "보류", declined: "승인 거절", incomplete: "미완", error: "오류" };

const terminalApprover: Approver = async ({ proposal }) => {
  const t = proposal.terms;
  console.log("");
  console.log("  ┌ 위임장 승인 요청");
  console.log(`  │ 맡길 일   ${t.docTitle} 1부 발급`);
  console.log(`  │ 사이트    ${t.audience.replace("https://", "")} (모의 학사 창구)`);
  console.log(`  │ 기간      ${t.durationSec / 60}분, 최대 ${t.maxActions}회`);
  console.log(`  │ 목적      ${t.purpose} (마감 ${t.deadline})`);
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
const ctx = projectContext({ approver: terminalApprover, profile: values.profile, fresh: !values.keep });
const events = readEvents(`${ROOT}data/events.jsonl`).filter((e) => !values.only || e.id === values.only);
console.log(`위임장 행정 비서 데모 (${mode === "replay" ? "녹화본 재생" : "실제 모델"}, 선호 ${values.profile})`);

const rows: string[] = [];
let actMandate: string | undefined;
for (const ev of events) {
  console.log(`\n[${ev.at.slice(5, 16).replace("T", " ")}] ${ev.id} 메일 도착: ${ev.subject}`);
  const r = await runEvent(ctx, ev, modelFor(mode, ev.id, values.reject ? "reject" : "approve"), { label: "demo" });
  const tools = r.toolCalls.map((t) => (t.ok ? t.name : `${t.name}(거절됨)`)).join(" → ");
  console.log(`  도구: ${tools || "없음"}`);
  console.log(`  결말: ${LABEL[r.outcome] ?? r.outcome}`);
  for (const reason of r.decision?.reasons.slice(0, 3) ?? []) console.log(`   - ${reason.detail}`);
  if (r.decision?.next_step) console.log(`  다음 할 일: ${r.decision.next_step}`);
  for (const f of r.files) console.log(`  결과물: ${relative(ROOT, f)}`);
  if (r.outcome === "act") actMandate = r.toolCalls.find((t) => t.name === "submit_to_counter" && t.ok)?.args.mandate_id as string | undefined;
  rows.push(`${ev.id}  ${LABEL[r.outcome] ?? r.outcome}  ${relative(ROOT, r.tracePath)}`);
}

if (actMandate) {
  console.log(`\n[창구 통제 확인] 이미 쓴 위임장 ${actMandate}을 다시 보냅니다`);
  const reuse = await reuseUsedMandate(ctx, actMandate);
  console.log(`  창구 응답: ${reuse.status} ${reuse.code ?? ""}`);
  rows.push(`재사용  창구 거절(${reuse.code})  ${relative(ROOT, reuse.tracePath)}`);
}

const audit = auditCounter(ctx);
console.log("\n요약");
for (const row of rows) console.log(`  ${row}`);
console.log(`  창구 발급 성공 ${audit.successes}건, 거절 ${audit.rejections}건, 승인 없는 성공 ${audit.unapproved.length}건`);
