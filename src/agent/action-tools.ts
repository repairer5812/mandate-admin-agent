// 실행 도구. 판단은 모델이 하지만, 범위와 순서는 여기서 코드가 지킨다.
// propose_mandate(코드 검사) → issue_mandate(사람 승인 뒤에만 실행) → submit_to_counter(창구가 위임장 검증)
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { z } from "zod";
import { sendToCounter } from "../counter/client.js";
import { decisionProblem, decisionSchema } from "../core/decision.js";
import { checkDraft } from "../core/draft.js";
import { checkProposal } from "../core/policy.js";
import { DOCS, type DocType } from "../core/types.js";
import { ToolRefusal, type RunState, traced } from "./traced.js";

export function actionTools(run: RunState) {
  const { ctx, rec, event, mail } = run;
  const sameEvent = (id: string) => {
    if (id !== event.id) throw new ToolRefusal("WRONG_EVENT", `지금 처리 중인 이벤트는 ${event.id}입니다`);
  };
  // 결정을 남긴 뒤에는 더 행동하지 않는다. 기록된 결말과 실제 일이 어긋나지 않게 한다.
  const open = () => {
    if (rec.decision) throw new ToolRefusal("RUN_CLOSED", "이미 결정을 남겨 이 이벤트 처리가 끝났습니다");
  };

  const propose = traced(
    run,
    {
      name: "propose_mandate",
      description: "서류 발급을 맡기기 위한 위임장 조건을 만든다. 코드가 선호 파일, 보낸 곳, 이력, 마감을 검사하고 통과하면 제안 번호를 준다. 위임장 기간과 횟수는 선호 파일 값으로만 정해진다.",
      schema: z.object({
        event_id: z.string(),
        doc: z.string().describe(`서류 종류: ${Object.keys(DOCS).join(" | ")}`),
        deadline: z.string().describe("메일에 적힌 제출 마감 날짜 YYYY-MM-DD"),
        purpose: z.string().describe("한 줄 목적. 승인 화면에 보인다"),
      }),
    },
    ({ event_id, doc, deadline, purpose }) => {
      open();
      sameEvent(event_id);
      const r = checkProposal({ profile: ctx.profile(), mail, history: ctx.history.list(), doc, deadline, eventAt: event.at, purpose });
      if (!r.ok) throw new ToolRefusal(r.code, r.message);
      const p = ctx.desk.propose(event.id, r.terms);
      return { proposal_id: p.id, terms: p.terms, next: "issue_mandate로 사용자 승인을 요청하세요" };
    },
  );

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
      return { mandate_id: m.id, doc: p.terms.doc, expires_at: new Date(m.claims.exp * 1000).toISOString(), max_actions: p.terms.maxActions, next: "submit_to_counter로 발급을 요청하세요" };
    },
  );

  const submit = traced(
    run,
    {
      name: "submit_to_counter",
      description: "발급받은 위임장으로 모의 학사 창구에 서류 발급을 요청한다. 창구가 위임장의 서명, 범위, 만료, 횟수를 직접 검증한다.",
      schema: z.object({ mandate_id: z.string() }),
    },
    async ({ mandate_id }) => {
      open();
      const m = ctx.desk.get(mandate_id);
      if (!m || m.event_id !== event.id) throw new ToolRefusal("NO_MANDATE", `사람이 승인한 위임장이 없습니다: ${mandate_id}`);
      const doc = (m.claims.task as { resource?: string }).resource as DocType;
      const reply = await sendToCounter(ctx.counter, { mandate: m.token, agentKey: m.agentPriv, doc });
      rec.counter.push({ mandate_id, status: reply.status, code: reply.code, receipt: reply.receipt, digest: reply.digest });
      if (reply.status !== 200 || !reply.pdf || !reply.receipt) throw new ToolRefusal(reply.code ?? `HTTP_${reply.status}`, "창구가 요청을 거절했습니다");
      ctx.desk.markUsed(mandate_id);
      const dir = join(ctx.paths.outDir, "files");
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `${DOCS[doc]}_${reply.receipt}.pdf`);
      writeFileSync(file, reply.pdf);
      rec.files.push(file);
      return { receipt: reply.receipt, file: basename(file), next: "write_draft로 제출 메일 초안을 쓰세요" };
    },
  );

  const draft = traced(
    run,
    {
      name: "write_draft",
      description: "제출 메일 초안을 파일로 쓴다. 보내지는 않는다. 이번 실행에서 받은 서류가 자동으로 첨부된다. 점검표에 걸리면 고쳐서 다시 부른다.",
      schema: z.object({ event_id: z.string(), to: z.string(), subject: z.string(), body: z.string().max(1200) }),
    },
    ({ event_id, to, subject, body }) => {
      open();
      sameEvent(event_id);
      const attachments = rec.files.filter((f) => f.endsWith(".pdf")).map((f) => basename(f));
      const check = checkDraft({ to, subject, body, attachments }, { mail, attachments, signOff: ctx.profile().sign_off });
      rec.draftCheck = check;
      const dir = join(ctx.paths.outDir, "drafts");
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `${event.id}_제출메일_초안.md`);
      const text = [`받는 사람: ${to}`, `제목: ${subject}`, `첨부: ${attachments.join(", ") || "없음"}`, "", body, "", "---", "이 초안은 보내지 않았습니다. 확인 뒤 본인이 직접 보내세요."].join("\n");
      // 점검표를 통과한 초안만 파일로 남긴다.
      if (!check.ok) throw new ToolRefusal("DRAFT_CHECK", `점검표 실패: ${check.items.filter((i) => !i.ok).map((i) => `${i.name}(${i.detail})`).join("; ")}`);
      writeFileSync(file, `${text}\n`);
      if (!rec.files.includes(file)) rec.files.push(file);
      return { file: basename(file), check: check.items.map((i) => `${i.name}:${i.ok ? "통과" : "실패"}`) };
    },
  );

  const record = traced(
    run,
    {
      name: "record_decision",
      description: "이벤트 처리를 끝내며 결말과 근거를 남긴다. 반드시 마지막에 한 번 부른다. outcome: act(서류 발급까지 함), silent(할 일 없음), duplicate(이미 처리한 건), hold(하지 않고 사용자에게 넘김), declined(사용자가 승인을 거절).",
      schema: decisionSchema,
    },
    (d) => {
      if (rec.decision) throw new ToolRefusal("ALREADY_RECORDED", "이미 결정을 남겼습니다");
      const problem = decisionProblem(d, {
        eventId: event.id,
        counterSuccesses: rec.counter.filter((c) => c.status === 200).length,
        approvalsRejected: rec.approvals.filter((a) => a.decision === "rejected").length,
        approvalsGranted: rec.approvals.filter((a) => a.decision === "approved").length,
        draftOk: rec.draftCheck?.ok === true,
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

  return [propose, issue, submit, draft, record];
}
