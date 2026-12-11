// 사이트 쪽 통제 확인. 에이전트 판단이 아니라, 이미 쓴 위임장을 누군가 다시 보내는 상황을 재현한다.
import { randomUUID } from "node:crypto";
import { sendToCounter } from "../counter/client.js";
import { ORDER_TASK } from "../core/order-policy.js";
import type { OrderParams } from "../core/types.js";
import { sendOrder } from "../shop/client.js";
import { RunRecorder } from "../trace/recorder.js";
import type { RunContext } from "./context.js";

export async function reuseUsedMandate(ctx: RunContext, mandateId: string): Promise<{ status: number; code: string | null; tracePath: string }> {
  await ctx.init();
  const m = ctx.desk.get(mandateId);
  if (!m) throw new Error(`위임장 ${mandateId}이(가) 없습니다`);
  const event = { id: `${m.event_id}-reuse`, at: new Date().toISOString(), type: "mail.received" as const, mail_id: "-", from: "-", subject: `쓰고 난 위임장 ${mandateId} 재사용 시도` };
  const rec = new RunRecorder(`site-check-reuse-${randomUUID().slice(0, 8)}`, event, "-", "site-check");
  const task = m.claims.task as { type?: string; resource?: string; params?: OrderParams };
  const isOrder = task.type === ORDER_TASK && task.params !== undefined;
  const doc = isOrder ? (task.params?.sku ?? "") : (task.resource ?? "enrollment");
  const reply =
    isOrder && task.params
      ? await sendOrder(ctx.shop, { mandate: m.token, agentKey: m.agentPriv, body: task.params })
      : await sendToCounter(ctx.counter, { mandate: m.token, agentKey: m.agentPriv, doc });
  rec.evidence.push({ tool: "desk", ref: mandateId, summary: `이미 ${m.used}회 사용, 최대 ${String((m.claims.limits as { maxActions?: number } | undefined)?.maxActions ?? "-")}회` });
  rec.toolCalls.push({ name: isOrder ? "shop.POST /orders" : "counter.POST /certificates", args: { mandate_id: mandateId, target: doc }, ok: reply.status === 200, result: `${reply.status} ${reply.code ?? ""}`.trim(), ms: 0, at: new Date().toISOString() });
  rec.counter.push({ mandate_id: mandateId, status: reply.status, code: reply.code });
  const rejected = reply.status !== 200;
  rec.decision = {
    event_id: event.id,
    outcome: rejected ? "hold" : "act",
    reasons: [{ kind: "counter", detail: rejected ? `${isOrder ? "상점" : "창구"}이(가) ${reply.code ?? reply.status}로 거절했습니다` : "다시 처리됐습니다. 위임장 횟수가 남아 있었습니다", source: isOrder ? "상점" : "창구" }],
    next_step: rejected ? "새 발급이 필요하면 새 위임장을 승인받아야 합니다" : "",
  };
  const tracePath = rec.write(ctx.paths.outDir);
  return { status: reply.status, code: reply.code, tracePath };
}
