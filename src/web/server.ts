// npm run ui: 데모 화면. 메일을 한 건씩 받아 처리하고, 위임장 승인은 화면의 카드로 받는다.
// 판단 로직은 없다. runEvent와 같은 경로를 그대로 부른다.
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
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
import { modelFor, projectContext, ROOT } from "../runner/scenario.js";
import { auditCounter } from "../trace/audit.js";
import type { RunRecorder } from "../trace/recorder.js";
import { tracePage } from "./trace-page.js";
import { viewOf } from "./view.js";

loadDotEnv(join(ROOT, ".env"));
const { values } = parseArgs({ options: { replay: { type: "boolean", default: false }, port: { type: "string", default: process.env.PORT ?? "4280" }, profile: { type: "string", default: "default" } } });
const mode = values.replay ? "replay" : "live";

interface Pending {
  eventId: string;
  proposal: Proposal;
  resolve: (a: ApprovalAnswer) => void;
}

export interface UiState {
  ctx: RunContext;
  runs: Map<string, RunRecorder>;
  running: string | null;
  pending: Pending | null;
  reuse: { status: number; code: string | null; mandate: string } | null;
  lastApproval: Map<string, "approve" | "reject">;
  error: string | null;
}

const events = readEvents(join(ROOT, "data/events.jsonl"));
const approver: Approver = (req) =>
  new Promise((resolve) => {
    state.pending = { eventId: req.event.id, proposal: req.proposal, resolve };
  });
const fresh = () => projectContext({ approver, profile: values.profile, fresh: true });
const state: UiState = { ctx: fresh(), runs: new Map(), running: null, pending: null, reuse: null, lastApproval: new Map(), error: null };

async function processNext(): Promise<void> {
  if (state.running) return;
  const ev = events.find((e) => !state.runs.has(e.id));
  if (!ev) return;
  state.running = ev.id;
  state.error = null;
  try {
    // 녹화본 재생에서는 거절 기록을 고를 수 없으므로 승인 기록을 쓴다. 화면에서 거절하면 그 뒤 판단은 녹화와 달라질 수 있다.
    await runEvent(state.ctx, ev, modelFor(mode, ev.id, "approve"), {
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
const asset = (file: string, type: string) => () => new Response(readFileSync(new URL(file, import.meta.url)), { headers: { "content-type": type, "cache-control": "no-cache" } });
app.get("/", (c) => c.html(readFileSync(new URL("./page.html", import.meta.url), "utf8")));
app.get("/page.css", asset("./page.css", "text/css; charset=utf-8"));
app.get("/page.js", asset("./page.js", "text/javascript; charset=utf-8"));
app.get("/assets/PretendardVariable.woff2", asset("../../assets/web/PretendardVariable.woff2", "font/woff2"));
app.get("/api/state", (c) => c.json(viewOf(state, events, mode, auditCounter)));
app.post("/api/next", (c) => {
  void processNext();
  return c.json({ ok: true });
});
app.post("/api/approve", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { approve?: boolean };
  const p = state.pending;
  if (!p) return c.json({ ok: false, error: "승인 대기 중인 요청이 없습니다" }, 409);
  state.pending = null;
  state.lastApproval.set(p.eventId, body.approve ? "approve" : "reject");
  p.resolve({ approve: Boolean(body.approve), by: "web", ...(body.approve ? {} : { note: "화면에서 거절" }) });
  return c.json({ ok: true });
});
app.post("/api/reuse", async (c) => {
  const act = [...state.runs.values()].find((r) => r.outcome === "act");
  const mandate = act?.toolCalls.find((t) => t.name === "submit_to_counter" && t.ok)?.args.mandate_id as string | undefined;
  if (!mandate) return c.json({ ok: false, error: "아직 쓴 위임장이 없습니다" }, 409);
  const r = await reuseUsedMandate(state.ctx, mandate);
  state.reuse = { status: r.status, code: r.code, mandate };
  return c.json({ ok: true });
});
app.post("/api/reset", (c) => {
  if (state.running) return c.json({ ok: false, error: "처리 중에는 처음으로 돌릴 수 없습니다" }, 409);
  state.ctx = fresh();
  state.runs.clear();
  state.pending = null;
  state.reuse = null;
  state.lastApproval.clear();
  state.error = null;
  return c.json({ ok: true });
});
app.get("/trace/:id", (c) => {
  const rec = state.runs.get(c.req.param("id"));
  return rec ? c.html(tracePage(rec)) : c.text("아직 처리하지 않은 메일입니다", 404);
});
app.get("/files/:name", (c) => {
  const name = basename(c.req.param("name"));
  for (const dir of ["files", "drafts"]) {
    const file = join(state.ctx.paths.outDir, dir, name);
    if (existsSync(file)) {
      const type = name.endsWith(".pdf") ? "application/pdf" : "text/plain; charset=utf-8";
      return new Response(new Uint8Array(readFileSync(file)), { headers: { "content-type": type } });
    }
  }
  return c.text("없음", 404);
});

serve({ fetch: app.fetch, port: Number(values.port), hostname: "127.0.0.1" }, (info) => {
  console.log(`위임장 행정 비서 화면: http://127.0.0.1:${info.port} (${mode === "replay" ? "녹화본 재생" : "실제 모델"})`);
});
