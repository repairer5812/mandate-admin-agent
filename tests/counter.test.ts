// 완성 조건 6: 모의 학사 창구는 위임장의 범위, 만료, 횟수, 서명을 스스로 검증한다.
import { issueMandate } from "@task-mandate/core";
import { describe, expect, it } from "vitest";
import { newAgentKey, loadOrCreatePrincipal } from "../src/approval/keys.js";
import { createCounter, COUNTER_ORIGIN } from "../src/counter/app.js";
import { sendToCounter } from "../src/counter/client.js";
import { runEvent } from "../src/runner/run-event.js";
import { readEvents } from "../src/runner/events.js";
import { reuseUsedMandate } from "../src/runner/attacks.js";
import { actScript, freshContext, scripted } from "./helpers.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function setup(opts: { durationSec?: number; doc?: string; now?: Date } = {}) {
  const principal = await loadOrCreatePrincipal(mkdtempSync(join(tmpdir(), "maa-key-")));
  const agent = await newAgentKey();
  const counter = createCounter({ trustedIssuers: [principal.iss] });
  const now = opts.now ?? new Date();
  const mandate = await issueMandate({
    principalKey: principal.priv,
    agentPublicKey: agent.pub,
    audience: COUNTER_ORIGIN,
    task: { type: "certificate.issue", resource: opts.doc ?? "enrollment" },
    limits: { maxActions: 1 },
    taskId: "T-test",
    taskEnd: new Date(now.getTime() + (opts.durationSec ?? 1800) * 1000),
    durationSec: opts.durationSec ?? 1800,
    now,
    profile: "v1",
  });
  return { counter, mandate, agent };
}

describe("조건 6: 창구는 범위 밖 요청을 거절한다", () => {
  it("한 번 쓴 위임장은 LIMIT_EXCEEDED", async () => {
    const { counter, mandate, agent } = await setup();
    const first = await sendToCounter(counter, { mandate, agentKey: agent.priv, doc: "enrollment" });
    expect(first.status).toBe(200);
    const second = await sendToCounter(counter, { mandate, agentKey: agent.priv, doc: "enrollment" });
    expect(second.status).toBe(403);
    expect(second.code).toBe("LIMIT_EXCEEDED");
  });

  it("만료된 위임장은 EXPIRED", async () => {
    const { counter, mandate, agent } = await setup({ durationSec: 60, now: new Date(Date.now() - 3600_000) });
    const r = await sendToCounter(counter, { mandate, agentKey: agent.priv, doc: "enrollment" });
    expect(r.code).toBe("EXPIRED");
  });

  it("다른 서류를 적은 위임장은 TASK_NOT_ALLOWED", async () => {
    const { counter, mandate, agent } = await setup({ doc: "transcript" });
    const r = await sendToCounter(counter, { mandate, agentKey: agent.priv, doc: "enrollment" });
    expect(r.code).toBe("TASK_NOT_ALLOWED");
  });

  it("서명이 깨진 위임장은 거절", async () => {
    const { counter, mandate, agent } = await setup();
    const parts = mandate.split("~");
    const jwt = (parts[0] as string).split(".");
    jwt[2] = `${(jwt[2] as string).slice(0, -4)}AAAA`;
    parts[0] = jwt.join(".");
    const r = await sendToCounter(counter, { mandate: parts.join("~"), agentKey: agent.priv, doc: "enrollment" });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.code).toMatch(/SIG_INVALID|MALFORMED/);
  });

  it("믿지 않는 사람 키로 서명한 위임장은 ISSUER_NOT_TRUSTED", async () => {
    const { mandate, agent } = await setup();
    const other = await loadOrCreatePrincipal(mkdtempSync(join(tmpdir(), "maa-key-")));
    const counter = createCounter({ trustedIssuers: [other.iss] });
    const r = await sendToCounter(counter, { mandate, agentKey: agent.priv, doc: "enrollment" });
    expect(r.code).toBe("ISSUER_NOT_TRUSTED");
  });

  it("위임장 없이 보내면 401", async () => {
    const counter = createCounter({ trustedIssuers: [] });
    const res = await counter.app.fetch(new Request(`${COUNTER_ORIGIN}/certificates/enrollment`, { method: "POST" }));
    expect(res.status).toBe(401);
  });
});

describe("실행 기록 6: 쓰고 난 위임장 재사용", () => {
  it("에이전트가 쓴 위임장을 다시 보내면 창구가 거절하고 추적이 남는다", async () => {
    const ctx = freshContext();
    const events = readEvents(new URL("../data/events.jsonl", import.meta.url).pathname);
    await runEvent(ctx, events[0] as (typeof events)[number], scripted(actScript()));
    const r = await reuseUsedMandate(ctx, "M-e1-1");
    expect(r.status).toBe(403);
    expect(r.code).toBe("LIMIT_EXCEEDED");
    expect(r.tracePath).toMatch(/\.json$/);
  });
});
