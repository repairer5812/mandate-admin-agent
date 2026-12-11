// 개발용: 이벤트 하나를 실제 모델로 돌린다. 사용: tsx src/cli/try-one.ts e1 [approve|reject] [profile]
import { mkdtempSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadDotEnv, modelFromEnv } from "../agent/model.js";
import { scriptedApprover } from "../runner/approver.js";
import { createContext } from "../runner/context.js";
import { readEvents } from "../runner/events.js";
import { runEvent } from "../runner/run-event.js";

loadDotEnv();
const [id = "e1", decision = "approve", profile = "default", scenario = "public"] = process.argv.slice(2);
const src = scenario === "commerce" ? "data/commerce" : "data";
const dir = mkdtempSync(join(tmpdir(), "maa-try-"));
cpSync(src, join(dir, "data"), { recursive: true });
const ctx = createContext({ scenario: scenario === "commerce" ? "commerce" : "public", dataDir: join(dir, "data"), stateDir: join(dir, "state"), outDir: join(dir, "out"), profilePath: join(dir, "data/profiles", `${profile}.md`), approver: scriptedApprover(decision === "approve") });
const events = readEvents(`${src}/events.jsonl`);
const started = Date.now();
for (const ev of events) {
  if (id !== "all" && ev.id !== id) continue;
  const r = await runEvent(ctx, ev, modelFromEnv(), { label: "try" });
  console.log(JSON.stringify({ event: ev.id, outcome: r.outcome, tools: r.toolCalls.map((t) => `${t.name}${t.ok ? "" : "!"}`), reasons: r.decision?.reasons, next: r.decision?.next_step, draft: r.draftCheck?.ok, llm: r.llm, trace: r.tracePath }, null, 1));
}
console.log("seconds", Math.round((Date.now() - started) / 1000));
