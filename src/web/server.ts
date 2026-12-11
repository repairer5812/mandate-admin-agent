// npm run ui: 데모 화면. 메일을 한 건씩 받아 처리하고, 위임장 승인은 화면의 카드로 받는다.
// 판단 로직은 없다. runEvent와 같은 경로를 그대로 부른다.
import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, join, sep } from "node:path";
import { parseArgs } from "node:util";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { loadDotEnv } from "../agent/model.js";
import type { Proposal } from "../approval/desk.js";
import type { ApprovalAnswer, Approver } from "../runner/approver.js";
import { reuseUsedMandate } from "../runner/attacks.js";
import type { RunContext } from "../runner/context.js";
import { readEvents } from "../runner/events.js";
import { runEvent } from "../runner/run-event.js";
import { modelFor, projectContext, ROOT, scenarioData } from "../runner/scenario.js";
import type { MailEvent, Scenario } from "../core/types.js";
import { auditCounter } from "../trace/audit.js";
import type { RunRecorder } from "../trace/recorder.js";
import { tracePage } from "./trace-page.js";
import { viewOf } from "./view.js";

loadDotEnv(join(ROOT, ".env"));
const { values } = parseArgs({ options: { replay: { type: "boolean", default: false }, port: { type: "string", default: process.env.PORT ?? "4280" }, profile: { type: "string", default: "default" }, scenario: { type: "string", default: "public" } } });
const mode = values.replay ? "replay" : "live";

interface Pending {
  eventId: string;
  proposal: Proposal;
  /** 이 승인 요청에만 쓰는 일회용 값. 처음으로 돌린 뒤 같은 제안 번호가 다시 나와도 예전 화면의 클릭이 통하지 않는다. */
  nonce: string;
  resolve: (a: ApprovalAnswer) => void;
}

export interface UiState {
  scenario: Scenario;
  events: MailEvent[];
  /** 시험: 상업 모델에서 첫 승인 직후 상점 가격을 올린다(화면에 표시). */
  priceChange: boolean;
  priceNote: string | null;
  ctx: RunContext;
  runs: Map<string, RunRecorder>;
  running: string | null;
  pending: Pending | null;
  reuse: { status: number; code: string | null; mandate: string } | null;
  lastApproval: Map<string, "approve" | "reject">;
  error: string | null;
}

const approver: Approver = (req) =>
  new Promise((resolve) => {
    state.pending = { eventId: req.event.id, proposal: req.proposal, nonce: randomUUID(), resolve };
  });
const eventsOf = (scenario: Scenario) => readEvents(join(scenarioData(scenario), "events.jsonl"));
const fresh = (scenario: Scenario) => projectContext({ approver, profile: values.profile, fresh: true, scenario });
const initial: Scenario = values.scenario === "commerce" ? "commerce" : "public";
const state: UiState = { scenario: initial, events: eventsOf(initial), priceChange: false, priceNote: null, ctx: fresh(initial), runs: new Map(), running: null, pending: null, reuse: null, lastApproval: new Map(), error: null };

function resetTo(scenario: Scenario): void {
  state.scenario = scenario;
  state.events = eventsOf(scenario);
  state.ctx = fresh(scenario);
  state.runs.clear();
  state.pending = null;
  state.reuse = null;
  state.lastApproval.clear();
  state.error = null;
  state.priceNote = null;
}

async function processNext(): Promise<void> {
  if (state.running) return;
  const ev = state.events.find((e) => !state.runs.has(e.id));
  if (!ev) return;
  state.running = ev.id;
  state.error = null;
  try {
    // 녹화본 재생에서는 거절 기록을 고를 수 없으므로 승인 기록을 쓴다. 화면에서 거절하면 그 뒤 판단은 녹화와 달라질 수 있다.
    const variant = state.scenario === "commerce" && state.priceChange && ev.id === "s1" ? "price-change" : undefined;
    await runEvent(state.ctx, ev, modelFor(mode, ev.id, "approve", variant), {
      label: "ui",
      onUpdate: (rec) => state.runs.set(ev.id, rec),
    });
    // onUpdate 없이 끝난 실행(도구 없이 끝남)도 화면에 남긴다.
  } catch (e) {
    state.error = e instanceof Error ? e.message : String(e);
  } finally {
    state.running = null;
  }
}

const app = new Hono();
// 상태를 바꾸는 요청은 같은 출처의 JSON만 받는다. 다른 사이트가 숨은 폼으로 승인을 보내는 것을 막는다.
app.use("/api/*", async (c, next) => {
  if (c.req.method === "POST") {
    if (!(c.req.header("content-type") ?? "").startsWith("application/json")) return c.json({ ok: false, error: "JSON만 받습니다" }, 415);
    const origin = c.req.header("origin");
    if (origin && new URL(origin).host !== c.req.header("host")) return c.json({ ok: false, error: "다른 출처의 요청입니다" }, 403);
  }
  await next();
});
const asset = (file: string, type: string) => () => new Response(readFileSync(new URL(file, import.meta.url)), { headers: { "content-type": type, "cache-control": "no-cache" } });
app.get("/", (c) => c.html(readFileSync(new URL("./page.html", import.meta.url), "utf8")));
app.get("/page.css", asset("./page.css", "text/css; charset=utf-8"));
app.get("/page.js", asset("./page.js", "text/javascript; charset=utf-8"));
app.get("/labels.js", asset("./labels.js", "text/javascript; charset=utf-8"));
app.get("/assets/PretendardVariable.woff2", asset("../../assets/web/PretendardVariable.woff2", "font/woff2"));
app.get("/api/state", (c) => c.json(viewOf(state, mode, auditCounter)));
app.post("/api/scenario", async (c) => {
  if (state.running) return c.json({ ok: false, error: "처리 중에는 바꿀 수 없습니다" }, 409);
  const body = (await c.req.json().catch(() => ({}))) as { scenario?: unknown };
  if (body.scenario !== "public" && body.scenario !== "commerce") return c.json({ ok: false, error: "scenario는 public 또는 commerce" }, 400);
  resetTo(body.scenario);
  return c.json({ ok: true });
});
app.post("/api/test/price-change", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { on?: unknown };
  if (typeof body.on !== "boolean") return c.json({ ok: false, error: "on은 true나 false" }, 400);
  state.priceChange = body.on;
  return c.json({ ok: true });
});
app.post("/api/next", (c) => {
  void processNext();
  return c.json({ ok: true });
});
app.post("/api/approve", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { approve?: unknown; proposalId?: unknown; nonce?: unknown };
  const p = state.pending;
  if (!p) return c.json({ ok: false, error: "승인 대기 중인 요청이 없습니다" }, 409);
  if (typeof body.approve !== "boolean") return c.json({ ok: false, error: "approve는 true나 false여야 합니다" }, 400);
  // 화면에 보인 그 제안에만 답한다. 늦게 도착한 클릭이 다른 제안을 승인하지 못하게 한다.
  if (body.proposalId !== p.proposal.id || body.nonce !== p.nonce) return c.json({ ok: false, error: "화면의 제안과 대기 중인 제안이 다릅니다" }, 409);
  state.pending = null;
  state.lastApproval.set(p.eventId, body.approve ? "approve" : "reject");
  // 시험 장면: 첫 주문 승인 직후 상점 가격을 1,000원 올린다. 화면의 상점 기록에 그대로 적는다.
  const order = p.proposal.terms.order;
  if (body.approve && state.priceChange && order && !state.priceNote) {
    const unit = order.amount / order.qty;
    state.ctx.shop.setPrice(order.sku, unit + 1000);
    state.priceNote = `시험: 승인 직후 상점 가격을 ${unit.toLocaleString("ko-KR")}원에서 ${(unit + 1000).toLocaleString("ko-KR")}원으로 올렸습니다`;
  }
  p.resolve({ approve: body.approve, by: "web", ...(body.approve ? {} : { note: "화면에서 거절" }) });
  return c.json({ ok: true });
});
app.post("/api/reuse", async (c) => {
  const act = [...state.runs.values()].find((r) => r.outcome === "act");
  const mandate = act?.toolCalls.find((t) => (t.name === "submit_to_counter" || t.name === "submit_order") && t.ok)?.args.mandate_id as string | undefined;
  if (!mandate) return c.json({ ok: false, error: "아직 쓴 위임장이 없습니다" }, 409);
  const r = await reuseUsedMandate(state.ctx, mandate);
  state.reuse = { status: r.status, code: r.code, mandate };
  return c.json({ ok: true });
});
app.post("/api/reset", (c) => {
  if (state.running) return c.json({ ok: false, error: "처리 중에는 처음으로 돌릴 수 없습니다" }, 409);
  resetTo(state.scenario);
  return c.json({ ok: true });
});
app.get("/trace/:id", (c) => {
  const rec = state.runs.get(c.req.param("id"));
  return rec ? c.html(tracePage(rec)) : c.text("아직 처리하지 않은 메일입니다", 404);
});
app.get("/files/:name", (c) => {
  // 이번 실행이 만든 결과물만 내준다. 심볼릭 링크와 out 폴더 밖 경로는 거절한다.
  const name = basename(c.req.param("name"));
  const file = [...state.runs.values()].flatMap((r) => r.files).find((f) => basename(f) === name);
  if (!file) return c.text("없음", 404);
  try {
    const root = realpathSync(state.ctx.paths.outDir) + sep;
    if (lstatSync(file).isSymbolicLink() || !realpathSync(file).startsWith(root)) return c.text("없음", 404);
  } catch {
    return c.text("없음", 404);
  }
  const type = name.endsWith(".pdf") ? "application/pdf" : "text/plain; charset=utf-8";
  return new Response(new Uint8Array(readFileSync(file)), { headers: { "content-type": type } });
});

serve({ fetch: app.fetch, port: Number(values.port), hostname: "127.0.0.1" }, (info) => {
  console.log(`위임장 비서 화면: http://127.0.0.1:${info.port} (${mode === "replay" ? "녹화본 재생" : "실제 모델"})`);
});
