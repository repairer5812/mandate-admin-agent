// 상업 모델(쇼핑 주문)의 도구. 금액은 상점 견적에서만 오고, 주문은 사람이 승인한 위임장으로만 나간다.
// read_quote, read_ledger(읽기) → propose_order(코드 검사) → issue_mandate(사람 승인) → submit_order(상점이 위임장과 금액 검증)
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { z } from "zod";
import { checkOrderBudget, checkOrderProposal } from "../core/order-policy.js";
import type { OrderParams } from "../core/types.js";
import { readQuote, sendOrder } from "../shop/client.js";
import { guards } from "./common-tools.js";
import { ToolRefusal, type RunState, traced } from "./traced.js";

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

export function shopTools(run: RunState) {
  const { ctx, rec, event, mail } = run;
  const { sameEvent, open } = guards(run);

  const quoteTool = traced(
    run,
    {
      name: "read_quote",
      description: "모의 상점(한빛마트)에서 상품 견적을 읽는다. 금액은 직접 계산하지 말고 이 값을 쓴다. 상품번호는 메일에 적힌 값을 쓴다.",
      schema: z.object({ sku: z.string().describe("상품번호, 예: W-2L-12"), qty: z.number().int().min(1).max(10).default(1) }),
    },
    async ({ sku, qty }) => {
      const q = await readQuote(ctx.shop, sku, qty ?? 1);
      if (!q) throw new ToolRefusal("UNKNOWN_ITEM", `상점에 없는 상품입니다: ${sku}`);
      rec.evidence.push({ tool: "read_quote", ref: `${sku}x${q.qty}`, summary: `${q.name} ${q.category} ${won(q.amount)}` });
      return q;
    },
  );

  const ledgerTool = traced(
    run,
    {
      name: "read_ledger",
      description: "가계부에서 이번 달 지출을 읽는다. 월 한도를 넘는지 볼 때 쓴다.",
      schema: z.object({}),
    },
    () => {
      const month = new Date(new Date(event.at).getTime() + 9 * 3600_000).toISOString().slice(0, 7);
      const rows = ctx.ledger.list().filter((l) => new Date(new Date(l.at).getTime() + 9 * 3600_000).toISOString().slice(0, 7) === month);
      const total = rows.reduce((s, l) => s + l.amount, 0);
      rec.evidence.push({ tool: "read_ledger", ref: month, summary: `이번 달 ${rows.length}건 ${won(total)}` });
      return { month, total, entries: rows };
    },
  );

  const propose = traced(
    run,
    {
      name: "propose_order",
      description: "주문을 맡기기 위한 위임장 조건을 만든다. 코드가 상점 견적을 다시 받아 선호 파일(상점, 품목, 1회 한도, 월 한도), 보낸 곳, 이력을 검사하고 통과하면 제안 번호를 준다. 금액은 견적 값으로만 정해진다.",
      schema: z.object({
        event_id: z.string(),
        sku: z.string(),
        qty: z.number().int().min(1).max(10).default(1),
        purpose: z.string().describe("한 줄 목적. 승인 화면에 보인다"),
      }),
    },
    async ({ event_id, sku, qty, purpose }) => {
      open();
      sameEvent(event_id);
      const quote = await readQuote(ctx.shop, sku, qty ?? 1);
      if (!quote) throw new ToolRefusal("UNKNOWN_ITEM", `상점에 없는 상품입니다: ${sku}`);
      const r = checkOrderProposal({ profile: ctx.profile(), mail, history: ctx.history.list(), ledger: ctx.ledger.list(), quote, eventAt: event.at, purpose });
      if (!r.ok) throw new ToolRefusal(r.code, r.message);
      const p = ctx.desk.propose(event.id, r.terms);
      return { proposal_id: p.id, terms: p.terms, next: "issue_mandate로 사용자 승인을 요청하세요" };
    },
  );

  const submit = traced(
    run,
    {
      name: "submit_order",
      description: "사람이 승인한 주문 위임장으로 상점에 주문한다. 상점이 서명, 상품, 수량, 금액, 횟수를 직접 검증한다. PRICE_CHANGED가 오면 read_quote로 새 견적을 보고 propose_order부터 다시 한다.",
      schema: z.object({ mandate_id: z.string() }),
    },
    async ({ mandate_id }) => {
      open();
      const m = ctx.desk.get(mandate_id);
      if (!m || m.event_id !== event.id) throw new ToolRefusal("NO_MANDATE", `사람이 승인한 위임장이 없습니다: ${mandate_id}`);
      const params = (m.claims.task as { params?: OrderParams }).params;
      if (!params) throw new ToolRefusal("NOT_ORDER", "주문 위임장이 아닙니다");
      // 한 메일에서 주문은 한 건이다. 가격 변경으로 받은 두 번째 위임장이 있어도 둘 다 쓰지 못하게 한다.
      if (rec.counter.some((c) => c.status === 200)) throw new ToolRefusal("ALREADY_ORDERED", "이 메일로 이미 주문했습니다");
      // 승인을 기다리는 사이에 가계부나 이력이 바뀌었을 수 있어 주문 직전에 한도와 중복을 다시 본다.
      const budget = checkOrderBudget({ profile: ctx.profile(), history: ctx.history.list(), ledger: ctx.ledger.list(), eventAt: event.at, sku: params.sku, amount: params.amount });
      if (!budget.ok) throw new ToolRefusal(budget.code, budget.message);
      const reply = await sendOrder(ctx.shop, { mandate: m.token, agentKey: m.agentPriv, body: params });
      rec.counter.push({ mandate_id, status: reply.status, code: reply.code, receipt: reply.order, digest: reply.digest });
      if (reply.code === "PRICE_CHANGED") {
        throw new ToolRefusal("PRICE_CHANGED", `승인한 금액 ${won(reply.detail?.approved ?? params.amount)}과 지금 가격 ${won(reply.detail?.now ?? 0)}이 달라 상점이 주문을 받지 않았습니다. 새 견적으로 다시 제안하세요`);
      }
      if (reply.status !== 200 || !reply.pdf || !reply.order) throw new ToolRefusal(reply.code ?? `HTTP_${reply.status}`, "상점이 주문을 거절했습니다");
      ctx.desk.markUsed(mandate_id);
      const proposal = ctx.desk.proposal(m.proposal_id);
      const name = proposal?.terms.order?.name ?? params.sku;
      // 상점이 받은 주문은 가계부에 먼저 남긴다. 영수증 저장이 실패해도 지출이 빠지지 않게 한다.
      ctx.ledger.add({ at: event.at, merchant: "hanbit-mart", item: name, amount: params.amount, order: reply.order });
      const dir = join(ctx.paths.outDir, "files");
      mkdirSync(dir, { recursive: true });
      const receipt = join(dir, `주문영수증_${reply.order}.pdf`);
      writeFileSync(receipt, reply.pdf);
      // 바로 쓸 결과물: 이번 달 가계부 CSV.
      const csv = join(dir, "가계부.csv");
      const lines = ["날짜,상점,품목,금액,주문번호", ...ctx.ledger.list().map((l) => `${l.at.slice(0, 10)},${l.merchant},${l.item},${l.amount},${l.order}`)];
      writeFileSync(csv, `${lines.join("\n")}\n`);
      rec.files.push(receipt);
      if (!rec.files.includes(csv)) rec.files.push(csv);
      return { order: reply.order, amount: params.amount, receipt: basename(receipt), ledger: basename(csv), next: "record_decision으로 결과를 남기세요" };
    },
  );

  return { reads: [quoteTool, ledgerTool], actions: [propose, submit] };
}
