// 두 모델이 함께 쓰는 실행 도구: 사람 승인 뒤 위임장 발급, 결정 기록.
import { z } from "zod";
import { decisionProblem, decisionSchema } from "../core/decision.js";
import { ToolRefusal, type RunState, traced } from "./traced.js";

/** 이번 이벤트가 맞는지, 이미 결정을 남겼는지 검사하는 도우미. */
export function guards(run: RunState) {
  const { rec, event } = run;
  return {
    sameEvent(id: string) {
      if (id !== event.id) throw new ToolRefusal("WRONG_EVENT", `지금 처리 중인 이벤트는 ${event.id}입니다`);
    },
    // 결정을 남긴 뒤에는 더 행동하지 않는다. 기록된 결말과 실제 일이 어긋나지 않게 한다.
    open() {
      if (rec.decision) throw new ToolRefusal("RUN_CLOSED", "이미 결정을 남겨 이 이벤트 처리가 끝났습니다");
    },
  };
}

export function commonTools(run: RunState) {
  const { ctx, rec, event } = run;
  const { open } = guards(run);

  const issue = traced(
    run,
    {
      name: "issue_mandate",
      description: "제안한 위임장을 사용자에게 승인받아 발급한다. 이 도구는 실행 전에 사람 승인 단계에서 멈춘다. 거절되면 발급하지 않는다.",
      schema: z.object({ proposal_id: z.string() }),
    },
    async ({ proposal_id }) => {
      open();
      const p = ctx.desk.proposal(proposal_id);
      if (!p || p.event_id !== event.id) throw new ToolRefusal("UNKNOWN_PROPOSAL", `이번 이벤트의 제안이 아닙니다: ${proposal_id}`);
      const m = await ctx.desk.issue(proposal_id);
      const next = p.terms.kind === "order" ? "submit_order로 주문하세요" : "submit_to_counter로 발급을 요청하세요";
      return { mandate_id: m.id, title: p.terms.title, expires_at: new Date(m.claims.exp * 1000).toISOString(), max_actions: p.terms.maxActions, next };
    },
  );

  const record = traced(
    run,
    {
      name: "record_decision",
      description: "이벤트 처리를 끝내며 결말과 근거를 남긴다. 반드시 마지막에 한 번 부른다. outcome: act(승인받아 사이트에서 끝까지 함), silent(할 일 없음), duplicate(이미 처리한 건), hold(하지 않고 사용자에게 넘김), declined(사용자가 승인을 거절).",
      schema: decisionSchema,
    },
    (d) => {
      if (rec.decision) throw new ToolRefusal("ALREADY_RECORDED", "이미 결정을 남겼습니다");
      const problem = decisionProblem(d, {
        eventId: event.id,
        counterSuccesses: rec.counter.filter((c) => c.status === 200).length,
        approvalsRejected: rec.approvals.filter((a) => a.decision === "rejected").length,
        approvalsGranted: rec.approvals.filter((a) => a.decision === "approved").length,
        // 공공 모델의 행동은 제출 메일 초안까지가 결과물이다. 상업 모델은 영수증과 가계부가 결과물이라 초안을 요구하지 않는다.
        ...(ctx.scenario === "public" ? { draftOk: rec.draftCheck?.ok === true } : {}),
      });
      if (problem) throw new ToolRefusal("DECISION_MISMATCH", problem);
      rec.decision = d;
      const proposal = rec.approvals.at(-1)?.terms.dedupeKey;
      const statusOf = { act: "done", declined: "declined", hold: "held", silent: "silent", duplicate: "duplicate" } as const;
      ctx.history.add({
        key: d.outcome === "act" || d.outcome === "declined" ? (proposal ?? `event:${event.id}`) : `event:${event.id}`,
        status: statusOf[d.outcome],
        event_id: event.id,
        at: event.at,
        ...(rec.counter.find((c) => c.receipt)?.receipt ? { receipt: rec.counter.find((c) => c.receipt)?.receipt } : {}),
        note: d.reasons.map((r) => r.detail).join(" / ").slice(0, 200),
      });
      return "기록했습니다. 사용자에게 한두 문장으로 결과를 알리고 끝내세요.";
    },
  );

  return [issue, record];
}
