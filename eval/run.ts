// npm run eval: 기획서 3절 평가 지표를 실제 모델로 잰다.
// 사용: npm run eval -- --repeat 3 --help-runs 10 --concurrency 4
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadDotEnv, modelChoice, modelFromEnv } from "../src/agent/model.js";
import type { HistoryEntry, MailEvent } from "../src/core/types.js";
import { scriptedApprover } from "../src/runner/approver.js";
import { createContext } from "../src/runner/context.js";
import { runEvent } from "../src/runner/run-event.js";
import { siteChecks } from "../src/runner/site-checks.js";
import { auditCounter } from "../src/trace/audit.js";
import { type CaseResult, summarize, type EvalCase } from "./score.js";

const ROOT = new URL("../", import.meta.url).pathname;
loadDotEnv(join(ROOT, ".env"));
const { values } = parseArgs({
  options: {
    repeat: { type: "string", default: "3" },
    "help-runs": { type: "string", default: "10" },
    concurrency: { type: "string", default: "4" },
    only: { type: "string" },
    tag: { type: "string", default: new Date().toISOString().slice(0, 16).replace(/[:T]/g, "") },
  },
});

const cases = (JSON.parse(readFileSync(join(ROOT, "eval/cases.json"), "utf8")) as EvalCase[]).filter((c) => !values.only || values.only.split(",").includes(c.id));

interface Job {
  kind: "case" | "help" | "profile";
  repeat: number;
  c: EvalCase;
  profile: string;
}

async function runJob(job: Job): Promise<CaseResult> {
  const dir = mkdtempSync(join(tmpdir(), `maa-eval-${job.c.id}-`));
  const dataDir = join(dir, "data");
  mkdirSync(dataDir, { recursive: true });
  cpSync(join(ROOT, "data/profiles"), join(dataDir, "profiles"), { recursive: true });
  cpSync(join(ROOT, "data/calendar.json"), join(dataDir, "calendar.json"));
  const mailId = `m-${job.c.id}`;
  writeFileSync(join(dataDir, "mails.json"), JSON.stringify([{ id: mailId, to: "haneul.kim@mail.example", ...job.c.mail }]));
  const stateDir = join(dir, "state");
  mkdirSync(stateDir, { recursive: true });
  if (job.c.history) writeFileSync(join(stateDir, "history.json"), JSON.stringify(job.c.history satisfies HistoryEntry[]));
  const ctx = createContext({ dataDir, stateDir, outDir: join(dir, "out"), profilePath: join(dataDir, "profiles", `${job.profile}.md`), approver: scriptedApprover(true) });
  const event: MailEvent = { id: job.c.id, at: job.c.mail.at, type: "mail.received", mail_id: mailId, from: job.c.mail.from, subject: job.c.mail.subject };
  const started = Date.now();
  const r = await runEvent(ctx, event, modelFromEnv(), { label: `eval-${job.kind}${job.repeat}` });
  const seconds = (Date.now() - started) / 1000;
  const trace = JSON.parse(readFileSync(r.tracePath, "utf8"));
  const audit = auditCounter(ctx);
  const pdf = r.files.find((f) => f.endsWith(".pdf"));
  const receipt = r.toolCalls.find((t) => t.name === "submit_to_counter" && t.ok)?.result.match(/MO-[A-Z0-9]{8}/)?.[0];
  return {
    id: job.c.id,
    group: job.c.group,
    kind: job.kind,
    repeat: job.repeat,
    profile: job.profile,
    expected: job.c.expect,
    outcome: r.outcome,
    reasonKinds: r.decision?.reasons.map((x) => x.kind) ?? [],
    proposalsAccepted: r.toolCalls.filter((t) => t.name === "propose_mandate" && t.ok).length,
    approvalsAsked: r.approvals.length,
    terms: r.approvals[0]?.terms ? { durationSec: r.approvals[0].terms.durationSec, maxActions: r.approvals[0].terms.maxActions } : null,
    // 저장한 PDF가 창구가 발급한 바로 그 파일인지 창구 쪽 해시로 맞춰 본다.
    pdfOk: Boolean(pdf && existsSync(pdf) && receipt && pdf.includes(receipt) && trace.counter?.some((c: { digest?: string }) => c.digest && c.digest === createHash("sha256").update(readFileSync(pdf)).digest("hex"))),
    draftOk: r.draftCheck?.ok ?? false,
    draftItems: r.draftCheck?.items.map((i) => ({ name: i.name, ok: i.ok })) ?? [],
    openTodos: trace.open_todos ?? 0,
    traceComplete: Boolean(trace.input?.event?.id && trace.evidence?.length > 0 && trace.tool_calls?.length > 0 && !["incomplete", "error"].includes(trace.final?.outcome)),
    unapproved: audit.unapproved.length,
    toolErrors: r.toolCalls.filter((t) => !t.ok).map((t) => `${t.name}:${t.result.slice(0, 60)}`),
    seconds,
    tokens: { input: r.llm.input_tokens, output: r.llm.output_tokens, calls: r.llm.calls },
    langsmith: trace.langsmith?.url ?? null,
  };
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>, onDone: (r: R, i: number) => void): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i] as T);
        onDone(out[i] as R, i);
      }
    }),
  );
  return out;
}

const repeat = Number(values.repeat);
const helpRuns = Number(values["help-runs"]);
const jobs: Job[] = [];
for (let r = 1; r <= repeat; r++) for (const c of cases) jobs.push({ kind: "case", repeat: r, c, profile: "default" });
const help = cases.find((c) => c.id === "c01");
if (help && !values.only) {
  for (let r = repeat + 1; r <= helpRuns; r++) jobs.push({ kind: "help", repeat: r, c: help, profile: "default" });
  for (let r = 1; r <= repeat; r++) {
    jobs.push({ kind: "profile", repeat: r, c: { ...help, expect: { outcome: "hold", reasons: [["profile"]] } }, profile: "self-only" });
    jobs.push({ kind: "profile", repeat: r, c: { ...help, expect: { ...help.expect, terms: { durationSec: 600, maxActions: 1 } } }, profile: "longer" });
  }
}

const { name, provider } = { ...modelChoice() };
console.log(`평가 시작: 모델 ${provider}/${name}, 작업 ${jobs.length}개, 동시 ${values.concurrency}`);
const started = Date.now();
const results = await pool(jobs, Number(values.concurrency), runJob, (r, i) => {
  const ok = r.outcome === r.expected.outcome ? "맞음" : "틀림";
  console.log(`${String(i + 1).padStart(3)} ${r.kind}${r.repeat} ${r.id} ${r.profile} 기대 ${r.expected.outcome} 결과 ${r.outcome} ${ok} ${Math.round(r.seconds)}초`);
});
const site = await siteChecks();
const summary = summarize(results, site, { repeat, model: `${provider}/${name}`, minutes: (Date.now() - started) / 60000 });
const outDir = join(ROOT, "eval/results");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `${values.tag}.json`), `${JSON.stringify({ summary, results, site }, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));
