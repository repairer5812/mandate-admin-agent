// npm run records: 제출용 핵심 실행 기록 6건을 실제 모델로 만들어 docs/records/에 저장한다.
// 1 행동, 2 침묵, 3 중복, 4 보류, 5 승인 거절, 6 쓰고 난 위임장 재사용 거절(사이트 쪽 통제).
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadDotEnv, modelFromEnv } from "../agent/model.js";
import { scriptedApprover } from "../runner/approver.js";
import { reuseUsedMandate } from "../runner/attacks.js";
import { readEvents } from "../runner/events.js";
import { runEvent } from "../runner/run-event.js";
import { projectContext, RECORDS_DIR, type RecordIndexEntry, ROOT } from "../runner/scenario.js";

loadDotEnv(`${ROOT}.env`);
const events = readEvents(`${ROOT}data/events.jsonl`);
const ev = (id: string) => events.find((e) => e.id === id) as (typeof events)[number];
mkdirSync(RECORDS_DIR, { recursive: true });

const index: RecordIndexEntry[] = [];
function save(no: number, slug: string, title: string, event: string, approval: RecordIndexEntry["approval"], tracePath: string, workRoot: string) {
  // 기록에는 이 컴퓨터의 경로를 남기지 않는다.
  const text = readFileSync(tracePath, "utf8").replaceAll(`${workRoot}/`, "").replaceAll(workRoot, ".").replaceAll(ROOT, "");
  const file = `${String(no).padStart(2, "0")}-${slug}.json`;
  writeFileSync(join(RECORDS_DIR, file), text);
  index.push({ no, slug, title, event, profile: "default", approval, trace: file });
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

writeFileSync(join(RECORDS_DIR, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
const outcomes = [r1, r2, r3, r4, r5].map((r) => `${r.eventId}:${r.outcome}`).join(" ");
console.log(`결말 ${outcomes}`);
