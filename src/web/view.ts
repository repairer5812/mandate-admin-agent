// 화면에 보낼 상태. 위임장 원문, 키, 내부 경로는 넣지 않는다.
import { basename } from "node:path";
import type { RunContext } from "../runner/context.js";
import type { AuditResult } from "../trace/audit.js";
import type { UiState } from "./server.js";

const DOC_NAMES: Record<string, string> = { enrollment: "재학증명서", transcript: "성적증명서" };

const TOOL_LABEL: Record<string, string> = {
  read_mail: "메일 원문 읽기",
  read_profile: "선호 읽기",
  read_history: "처리 이력 읽기",
  read_calendar: "일정 읽기",
  propose_mandate: "위임장 조건 검사",
  issue_mandate: "위임장 발급",
  submit_to_counter: "학사 창구에 발급 요청",
  write_draft: "제출 메일 초안 쓰기",
  record_decision: "결정 기록",
  read_quote: "상점 견적 읽기",
  read_ledger: "가계부 읽기",
  propose_order: "주문 조건 검사",
  submit_order: "상점에 주문",
  write_todos: "할 일 정리",
  read_file: "파일 읽기",
};

export function viewOf(state: UiState, mode: string, audit: (ctx: RunContext) => AuditResult) {
  const events = state.events;
  const ctx = state.ctx;
  let profile = null;
  try {
    const p = ctx.profile();
    profile = { user: p.user, goal: p.goal, allowed: p.delegate.allowed, ownerOnly: p.delegate.owner_only, minutes: p.mandate.duration_min, maxActions: p.mandate.max_actions, purchase: p.purchase ?? null };
  } catch {
    profile = null;
  }
  const mails = ctx.mails();
  let siteLog: unknown[] = [];
  let auditView = null;
  try {
    // 공공은 학사 창구 기록, 상업은 상점 기록을 보여 준다.
    siteLog =
      state.scenario === "commerce"
        ? ctx.shop.log.map((l) => ({ at: l.at, status: l.status, code: l.code, label: `${ctx.shop.quote(l.sku, 1)?.name ?? l.sku}${l.amount ? ` ${l.amount.toLocaleString("ko-KR")}원` : ""}`, ref: l.order ?? null }))
        : ctx.counter.log.map((l) => ({ at: l.at, status: l.status, code: l.code, label: DOC_NAMES[l.doc] ?? l.doc, ref: l.receipt ?? null }));
    auditView = audit(ctx);
  } catch {
    // 첫 실행 전에는 창구가 아직 없다.
  }
  return {
    mode,
    scenario: state.scenario,
    priceChange: state.priceChange,
    priceNote: state.priceNote,
    profile,
    running: state.running,
    error: state.error,
    pending: state.pending ? { eventId: state.pending.eventId, ...state.pending.proposal.terms, proposalId: state.pending.proposal.id, nonce: state.pending.nonce } : null,
    reuse: state.reuse,
    siteLog,
    audit: auditView,
    events: events.map((e) => {
      const rec = state.runs.get(e.id);
      const mail = mails.find((m) => m.id === e.mail_id);
      // 결정이 기록되면 추적 마무리(LangSmith 주소 받기)를 기다리지 않고 결말을 보여 준다.
      const status = state.pending?.eventId === e.id ? "approval" : rec?.decision ? rec.outcome : state.running === e.id ? "running" : rec ? rec.outcome : "waiting";
      return {
        id: e.id,
        at: e.at,
        from: e.from,
        subject: e.subject,
        body: mail?.body ?? "",
        status,
        steps: (rec?.toolCalls ?? []).map((t) => ({ name: t.name, label: TOOL_LABEL[t.name] ?? t.name, ok: t.ok, code: t.ok ? null : (/^ERROR (\w+)/.exec(t.result)?.[1] ?? "ERROR") })),
        issued: (rec?.counter ?? []).some((x) => x.status === 200),
        approvals: (rec?.approvals ?? []).map((a) => {
          // 이 승인으로 발급한 위임장이 사이트에서 어떻게 됐는지(발급, 주문, 거절 코드)를 함께 보여 준다.
          const used = rec?.counter.find((x) => x.mandate_id === a.proposal_id.replace(/^P-/, "M-"));
          return { decision: a.decision, by: a.by, proposalId: a.proposal_id, title: a.terms.title, minutes: a.terms.durationSec / 60, maxActions: a.terms.maxActions, terms: a.terms, site: used ? { status: used.status, code: used.code } : null };
        }),
        decision: rec?.decision ?? null,
        files: (rec?.files ?? []).map((f) => basename(f)),
        draftCheck: rec?.draftCheck ? rec.draftCheck.items.map((i) => ({ name: i.name, ok: i.ok })) : null,
        langsmith: rec?.langsmith?.url ?? null,
        tokens: rec ? rec.llm.input_tokens + rec.llm.output_tokens : 0,
      };
    }),
  };
}
