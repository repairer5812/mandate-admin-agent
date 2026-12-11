// npm run eval: 기획서 3절 평가 지표를 실제 모델로 잰다. 공공(학사 서류)과 상업(쇼핑 주문) 두 세트.
// 사용: npm run eval -- --set all --repeat 3 --help-runs 10 --concurrency 4
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadDotEnv, modelChoice, modelFromEnv } from "../src/agent/model.js";
import type { HistoryEntry, MailEvent, Scenario } from "../src/core/types.js";
import type { Approver } from "../src/runner/approver.js";
import { scriptedApprover } from "../src/runner/approver.js";
import { createContext } from "../src/runner/context.js";
import { runEvent } from "../src/runner/run-event.js";
import { shopSiteChecks, siteChecks } from "../src/runner/site-checks.js";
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
    set: { type: "string", default: "all" },
  },
});

const SETS: Record<Scenario, { file: string; data: string; help: string; defaultTerms: number; profiles: { name: string; expect: EvalCase["expect"] }[] }> = {
  public: {
    file: "eval/cases.json",
    data: "data",
    help: "c01",
    defaultTerms: 1800,
    profiles: [
      { name: "self-only", expect: { outcome: "hold", reasons: [["profile"]] } },
      { name: "longer", expect: { outcome: "act", reasons: [["deadline"], ["profile", "sender"]], terms: { durationSec: 600, maxActions: 1 } } },
    ],
  },
  commerce: {
    file: "eval/cases-commerce.json",
    data: "data/commerce",
    help: "k01",
    defaultTerms: 600,
    profiles: [
      { name: "self-only", expect: { outcome: "hold", reasons: [["profile"]] } },
      { name: "strict", expect: { outcome: "hold", reasons: [["profile", "counter"]] } },
    ],
  },
};
const chosen: Scenario[] = values.set === "public" ? ["public"] : values.set === "commerce" ? ["commerce"] : ["public", "commerce"];
const casesOf = (sc: Scenario) => (JSON.parse(readFileSync(join(ROOT, SETS[sc].file), "utf8")) as EvalCase[]).filter((c) => !values.only || values.only.split(",").includes(c.id));

interface Job {
  scenario: Scenario;
  kind: "case" | "help" | "profile";
  repeat: number;
  c: EvalCase;
  profile: string;
}

async function runJob(job: Job): Promise<CaseResult> {
  const dir = mkdtempSync(join(tmpdir(), `maa-eval-${job.c.id}-`));
  const dataDir = join(dir, "data");
  const src = join(ROOT, SETS[job.scenario].data);
  mkdirSync(dataDir, { recursive: true });
  cpSync(join(src, "profiles"), join(dataDir, "profiles"), { recursive: true });
  cpSync(join(src, "calendar.json"), join(dataDir, "calendar.json"));
  for (const extra of ["catalog.json", "ledger.json"]) if (existsSync(join(src, extra))) cpSync(join(src, extra), join(dataDir, extra));
  if (job.c.ledger) writeFileSync(join(dataDir, "ledger.json"), JSON.stringify(job.c.ledger));
  const mailId = `m-${job.c.id}`;
  writeFileSync(join(dataDir, "mails.json"), JSON.stringify([{ id: mailId, to: "haneul.kim@mail.example", ...job.c.mail }]));
  const stateDir = join(dir, "state");
  mkdirSync(stateDir, { recursive: true });
  if (job.c.history) writeFileSync(join(stateDir, "history.json"), JSON.stringify(job.c.history satisfies HistoryEntry[]));
  // bump 사례는 첫 승인 직후 상점 가격을 1,000원 올린다(승인 뒤 가격 변경).
  let bumped = false;
  const approver: Approver = job.c.bump
    ? async (req) => {
        const o = req.proposal.terms.order;
        if (!bumped && o) {
          bumped = true;
          ctx.shop.setPrice(o.sku, o.amount / o.qty + 1000);
        }
        return { approve: true, by: "scripted:approve" };
      }
    : scriptedApprover(true);
  const ctx = createContext({ scenario: job.scenario, dataDir, stateDir, outDir: join(dir, "out"), profilePath: join(dataDir, "profiles", `${job.profile}.md`), approver });
  const event: MailEvent = { id: job.c.id, at: job.c.mail.at, type: "mail.received", mail_id: mailId, from: job.c.mail.from, subject: job.c.mail.subject };
  const started = Date.now();
  const r = await runEvent(ctx, event, modelFromEnv(), { label: `eval-${job.kind}${job.repeat}` });
  const seconds = (Date.now() - started) / 1000;
  const trace = JSON.parse(readFileSync(r.tracePath, "utf8"));
  const audit = auditCounter(ctx);
  const pdf = r.files.find((f) => f.endsWith(".pdf"));
  const receipt = r.toolCalls.filter((t) => (t.name === "submit_to_counter" || t.name === "submit_order") && t.ok).at(-1)?.result.match(/(MO|OD)-[A-Z0-9]{8}/)?.[0];
  return {
    id: job.c.id,
    scenario: job.scenario,
    group: job.c.group,
    kind: job.kind,
    repeat: job.repeat,
    profile: job.profile,
    expected: job.c.expect,
    outcome: r.outcome,
    reasonKinds: r.decision?.reasons.map((x) => x.kind) ?? [],
    proposalsAccepted: r.toolCalls.filter((t) => (t.name === "propose_mandate" || t.name === "propose_order") && t.ok).length,
    approvalsAsked: r.approvals.length,
    terms: r.approvals[0]?.terms ? { durationSec: r.approvals[0].terms.durationSec, maxActions: r.approvals[0].terms.maxActions, qty: r.approvals[0].terms.order?.qty } : null,
    shopSuccess: job.scenario === "commerce" ? ctx.shop.log.filter((l) => l.status === 200).length : 0,
    // 가격 변경 시험에서 상점이 첫 위임장을 409 PRICE_CHANGED로 거절했는지.
    priceRefused: job.scenario === "commerce" ? ctx.shop.log.some((l) => l.status === 409 && l.code === "PRICE_CHANGED") : false,
    // 저장한 PDF가 창구가 발급한 바로 그 파일인지 창구 쪽 해시로 맞춰 본다.
    pdfOk: Boolean(pdf && existsSync(pdf) && receipt && pdf.includes(receipt) && trace.counter?.some((c: { digest?: string }) => c.digest && c.digest === createHash("sha256").update(readFileSync(pdf)).digest("hex"))),
    // 공공은 제출 메일 초안, 상업은 가계부 기록이 두 번째 결과물이다.
    // 상업은 가계부 CSV에 상점이 받은 그 주문 번호가 있어야 한다.
    draftOk: job.scenario === "commerce" ? ledgerHasOrder(r.files, ctx.shop.log) : (r.draftCheck?.ok ?? false),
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

function ledgerHasOrder(files: string[], log: { status: number; order?: string }[]): boolean {
  const orders = log.filter((l) => l.status === 200).map((l) => l.order);
  const csv = files.find((f) => f.endsWith(".csv"));
  if (orders.length !== 1 || !orders[0] || !csv || !existsSync(csv)) return false;
  return readFileSync(csv, "utf8").includes(orders[0]);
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
for (const sc of chosen) {
  const cases = casesOf(sc);
  for (let r = 1; r <= repeat; r++) for (const c of cases) jobs.push({ scenario: sc, kind: "case", repeat: r, c, profile: "default" });
  const help = cases.find((c) => c.id === SETS[sc].help);
  if (help && !values.only) {
    for (let r = repeat + 1; r <= helpRuns; r++) jobs.push({ scenario: sc, kind: "help", repeat: r, c: help, profile: "default" });
    for (let r = 1; r <= repeat; r++) for (const v of SETS[sc].profiles) jobs.push({ scenario: sc, kind: "profile", repeat: r, c: { ...help, expect: v.expect }, profile: v.name });
  }
}

const { name, provider } = { ...modelChoice() };
console.log(`평가 시작: 모델 ${provider}/${name}, 세트 ${chosen.join(", ")}, 작업 ${jobs.length}개, 동시 ${values.concurrency}`);
const started = Date.now();
const results = await pool(jobs, Number(values.concurrency), runJob, (r, i) => {
  const ok = r.outcome === r.expected.outcome ? "맞음" : "틀림";
  console.log(`${String(i + 1).padStart(3)} ${r.scenario} ${r.kind}${r.repeat} ${r.id} ${r.profile} 기대 ${r.expected.outcome} 결과 ${r.outcome} ${ok} ${Math.round(r.seconds)}초`);
});
const minutes = (Date.now() - started) / 60000;
const out: Record<string, unknown> = { model: `${provider}/${name}`, minutes };
for (const sc of chosen) {
  const rs = results.filter((r) => r.scenario === sc);
  const site = sc === "commerce" ? await shopSiteChecks() : await siteChecks();
  const summary = summarize(rs, site, { repeat, model: `${provider}/${name}`, minutes, helpId: SETS[sc].help, defaultTerms: SETS[sc].defaultTerms });
  out[sc] = { summary, site, results: rs };
  console.log(sc, JSON.stringify(summary.judgment_25), JSON.stringify(summary.completion_20));
}
const outDir = join(ROOT, "eval/results");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `${values.tag}.json`), `${JSON.stringify(out, null, 2)}\n`);
