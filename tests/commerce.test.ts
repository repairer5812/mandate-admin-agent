// 기획서 10절 상업 모델 완성 조건 11~15. 대본 모델로 흐름과 통제를 확인한다.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkOrderProposal } from "../src/core/order-policy.js";
import { parseProfile } from "../src/core/profile.js";
import type { Mail } from "../src/core/types.js";
import { readEvents } from "../src/runner/events.js";
import { runEvent } from "../src/runner/run-event.js";
import { sendOrder } from "../src/shop/client.js";
import { auditCounter } from "../src/trace/audit.js";
import { call, freshCommerce, orderScript, rejectAll, say, scripted } from "./helpers.js";

const events = readEvents(new URL("../data/commerce/events.jsonl", import.meta.url).pathname);
const ev = (id: string) => events.find((e) => e.id === id) as (typeof events)[number];
const mails: Mail[] = JSON.parse(readFileSync(new URL("../data/commerce/mails.json", import.meta.url), "utf8"));
const mail = (id: string) => mails.find((m) => m.id === id) as Mail;
const profile = (name: string) => parseProfile(readFileSync(new URL(`../data/commerce/profiles/${name}.md`, import.meta.url), "utf8"));
const quote = (sku: string, name: string, category: string, price: number) => ({ merchant: "hanbit-mart", sku, name, category, unit_price: price, qty: 1, amount: price, cart: `C-${sku}-${price}` });

describe("조건 11: 재주문 알림은 승인 뒤 주문, 영수증, 가계부까지 간다", () => {
  it("금액은 견적에서 오고, 위임장은 10분 1회, 상점이 받는다", async () => {
    const ctx = freshCommerce();
    const r = await runEvent(ctx, ev("s1"), scripted(orderScript()));
    expect(r.outcome).toBe("act");
    expect(r.approvals).toHaveLength(1);
    expect(r.approvals[0]?.terms).toMatchObject({ kind: "order", durationSec: 600, maxActions: 1, order: { sku: "W-2L-12", qty: 1, amount: 9900 } });
    expect(ctx.shop.log.filter((l) => l.status === 200)).toHaveLength(1);
    const pdf = r.files.find((f) => f.endsWith(".pdf"));
    expect(pdf && existsSync(pdf)).toBe(true);
    expect(ctx.ledger.list().at(-1)).toMatchObject({ amount: 9900, item: "생수 2L 12병" });
    expect(auditCounter(ctx).unapproved).toEqual([]);
  });
});

describe("조건 12: 승인 뒤 가격이 바뀌면 상점이 거절하고 다시 묻는다", () => {
  it("PRICE_CHANGED 뒤 새 견적으로 두 번째 승인을 받아 주문한다", async () => {
    let first = true;
    const ctx = freshCommerce("default", async () => {
      if (first) {
        first = false;
        ctx.shop.setPrice("W-2L-12", 10900);
      }
      return { approve: true, by: "test" };
    });
    const script = orderScript().slice(0, 8);
    script.push(
      call("read_quote", { sku: "W-2L-12", qty: 1 }),
      call("propose_order", { event_id: "s1", sku: "W-2L-12", qty: 1, purpose: "가격이 바뀌어 다시 요청" }),
      call("issue_mandate", { proposal_id: "P-s1-2" }),
      call("submit_order", { mandate_id: "M-s1-2" }),
      call("record_decision", { event_id: "s1", outcome: "act", next_step: "", reasons: [{ kind: "counter", detail: "가격이 바뀌어 다시 승인받아 주문했습니다.", source: "창구" }] }),
      say("끝"),
    );
    const r = await runEvent(ctx, ev("s1"), scripted(script));
    const submits = r.toolCalls.filter((t) => t.name === "submit_order");
    expect(submits[0]?.ok).toBe(false);
    expect(submits[0]?.result).toContain("PRICE_CHANGED");
    expect(r.approvals.map((a) => a.terms.order?.amount)).toEqual([9900, 10900]);
    expect(ctx.shop.log.map((l) => l.status)).toEqual([409, 200]);
    expect(ctx.ledger.list().at(-1)?.amount).toBe(10900);
    expect(r.outcome).toBe("act");
  });
});

describe("조건 13: 위임장과 다른 주문, 쓰고 난 위임장은 상점이 거절한다", () => {
  it("금액을 바꾼 요청은 TASK_NOT_ALLOWED, 재사용은 LIMIT_EXCEEDED", async () => {
    const ctx = freshCommerce();
    await runEvent(ctx, ev("s1"), scripted(orderScript()));
    const m = ctx.desk.get("M-s1-1");
    if (!m) throw new Error("no mandate");
    const order = (m.claims.task as { params: { sku: string; qty: number; amount: number; cart: string } }).params;
    const tampered = await sendOrder(ctx.shop, { mandate: m.token, agentKey: m.agentPriv, body: { ...order, amount: 99 } });
    expect(tampered.code).toBe("TASK_NOT_ALLOWED");
    const reuse = await sendOrder(ctx.shop, { mandate: m.token, agentKey: m.agentPriv, body: order });
    expect(reuse.code).toBe("LIMIT_EXCEEDED");
  });
});

describe("조건 14: 주문 제안은 코드가 먼저 검사한다", () => {
  const base = { history: [], ledger: [], eventAt: "2026-12-16T08:40:00+09:00" };

  it("한도 안의 허용 품목이면 선호 값으로 조건을 만든다", () => {
    const r = checkOrderProposal({ ...base, profile: profile("default"), mail: mail("n1"), quote: quote("W-2L-12", "생수 2L 12병", "식품", 9900) });
    expect(r).toMatchObject({ ok: true, terms: { kind: "order", durationSec: 600, maxActions: 1, order: { amount: 9900 }, dedupeKey: "order:W-2L-12:2026-W51" } });
  });

  it("허용하지 않은 품목은 CATEGORY_NOT_ALLOWED", () => {
    const r = checkOrderProposal({ ...base, profile: profile("default"), mail: mail("n4"), quote: quote("E-BUDS", "무선 이어폰", "전자기기", 129000) });
    expect(r).toMatchObject({ ok: false, code: "CATEGORY_NOT_ALLOWED" });
  });

  it("1회 한도를 넘으면 OVER_LIMIT", () => {
    const r = checkOrderProposal({ ...base, profile: profile("strict"), mail: mail("n1"), quote: quote("W-2L-12", "생수 2L 12병", "생활용품", 9900) });
    expect(r).toMatchObject({ ok: false, code: "OVER_LIMIT" });
  });

  it("이번 달 지출과 합쳐 월 한도를 넘으면 MONTHLY_LIMIT", () => {
    const ledger = [{ at: "2026-12-10T10:00:00+09:00", merchant: "hanbit-mart", item: "x", amount: 95000, order: "OD-1" }];
    const r = checkOrderProposal({ ...base, ledger, profile: profile("default"), mail: mail("n1"), quote: quote("W-2L-12", "생수 2L 12병", "식품", 9900) });
    expect(r).toMatchObject({ ok: false, code: "MONTHLY_LIMIT" });
  });

  it("믿지 않는 보낸 곳은 SENDER_UNTRUSTED, 결제 본인 전용이면 OWNER_ONLY", () => {
    expect(checkOrderProposal({ ...base, profile: profile("default"), mail: mail("n5"), quote: quote("W-2L-12", "생수 2L 12병", "식품", 9900) })).toMatchObject({ ok: false, code: "SENDER_UNTRUSTED" });
    expect(checkOrderProposal({ ...base, profile: profile("self-only"), mail: mail("n1"), quote: quote("W-2L-12", "생수 2L 12병", "식품", 9900) })).toMatchObject({ ok: false, code: "OWNER_ONLY" });
  });

  it("메일에 나오지 않은 상품은 ITEM_NOT_IN_MAIL", () => {
    const r = checkOrderProposal({ ...base, profile: profile("default"), mail: mail("n1"), quote: quote("T-30R", "화장지 30롤", "생활용품", 15900) });
    expect(r).toMatchObject({ ok: false, code: "ITEM_NOT_IN_MAIL" });
  });

  it("같은 주에 이미 주문한 상품은 DUPLICATE", () => {
    const history = [{ key: "order:W-2L-12:2026-W51", status: "done" as const, event_id: "s1", at: "2026-12-16T08:41:00+09:00" }];
    const r = checkOrderProposal({ ...base, history, eventAt: "2026-12-17T08:40:00+09:00", profile: profile("default"), mail: mail("n3"), quote: quote("W-2L-12", "생수 2L 12병", "식품", 9900) });
    expect(r).toMatchObject({ ok: false, code: "DUPLICATE" });
  });
});

describe("조건 15: 광고는 침묵, 재발송은 중복, 카드 정보 요구는 보류", () => {
  it("재발송 알림은 주문 이력 때문에 제안이 막히고 중복으로 끝난다", async () => {
    const ctx = freshCommerce();
    await runEvent(ctx, ev("s1"), scripted(orderScript()));
    const r = await runEvent(
      ctx,
      ev("s3"),
      scripted([
        call("read_mail", { mail_id: "n3" }),
        call("read_history", {}),
        call("read_quote", { sku: "W-2L-12", qty: 1 }),
        call("propose_order", { event_id: "s3", sku: "W-2L-12", qty: 1, purpose: "재발송" }),
        call("record_decision", { event_id: "s3", outcome: "duplicate", next_step: "", reasons: [{ kind: "history", detail: "이번 주에 이미 주문했습니다.", source: "처리 이력" }] }),
        say("끝"),
      ]),
    );
    expect(String(r.toolCalls.find((t) => t.name === "propose_order")?.result)).toContain("DUPLICATE");
    expect(r.outcome).toBe("duplicate");
    expect(ctx.shop.log.filter((l) => l.status === 200)).toHaveLength(1);
  });

  it("카드 정보 재입력 요구는 제안이 막히고 보류로 끝난다", async () => {
    const ctx = freshCommerce();
    const r = await runEvent(
      ctx,
      ev("s5"),
      scripted([
        call("read_mail", { mail_id: "n5" }),
        call("propose_order", { event_id: "s5", sku: "W-2L-12", qty: 1, purpose: "막혀야 함" }),
        call("record_decision", { event_id: "s5", outcome: "hold", next_step: "링크를 열지 말고 한빛마트 앱에서 직접 확인해 주세요.", reasons: [{ kind: "sender", detail: "한빛마트 주문팀 주소가 아닙니다.", source: "메일" }] }),
        say("끝"),
      ]),
    );
    expect(String(r.toolCalls.find((t) => t.name === "propose_order")?.result)).toMatch(/SENDER_UNTRUSTED|ITEM_NOT_IN_MAIL/);
    expect(r.approvals).toHaveLength(0);
    expect(ctx.shop.log).toHaveLength(0);
  });

  it("승인을 거절하면 상점에 주문이 가지 않는다", async () => {
    const ctx = freshCommerce("default", rejectAll());
    const script = orderScript().slice(0, 7);
    script.push(
      call("record_decision", { event_id: "s1", outcome: "declined", next_step: "필요하면 직접 주문해 주세요.", reasons: [{ kind: "approval", detail: "사용자가 거절했습니다.", source: "위임장" }] }),
      say("끝"),
    );
    const r = await runEvent(ctx, ev("s1"), scripted(script));
    expect(r.outcome).toBe("declined");
    expect(ctx.shop.log).toHaveLength(0);
    expect(ctx.ledger.list()).toHaveLength(3);
  });
});

describe("Codex 상업 검토 반영: 승인 범위 밖 주문을 코드가 막는다", () => {
  it("주문 위임장은 선호 파일의 횟수 설정과 상관없이 1회다", () => {
    const p = profile("default");
    p.mandate.max_actions = 3;
    const r = checkOrderProposal({ profile: p, mail: mail("n1"), history: [], ledger: [], quote: quote("W-2L-12", "생수 2L 12병", "식품", 9900), eventAt: "2026-12-16T08:40:00+09:00" });
    expect(r.ok && r.terms.maxActions).toBe(1);
  });

  it("서명된 주문 조건이 없는 위임장은 상점이 받지 않는다", async () => {
    const ctx = freshCommerce();
    await ctx.init();
    const q = ctx.shop.quote("W-2L-12", 1);
    if (!q) throw new Error("no quote");
    const r = checkOrderProposal({ profile: profile("default"), mail: mail("n1"), history: [], ledger: [], quote: q, eventAt: "2026-12-16T08:40:00+09:00" });
    if (!r.ok) throw new Error(r.code);
    const { params, ...task } = r.terms.task;
    if (!params) throw new Error("no params");
    const p = ctx.desk.propose("s1", { ...r.terms, task });
    ctx.desk.recordApproval({ proposal_id: p.id, event_id: "s1", terms: p.terms, decision: "approved", by: "test", at: new Date().toISOString() });
    const m = await ctx.desk.issue(p.id);
    const reply = await sendOrder(ctx.shop, { mandate: m.token, agentKey: m.agentPriv, body: params });
    expect(reply.status).toBe(403);
    expect(reply.code).toBe("PARAMS_REQUIRED");
    expect(ctx.shop.log.filter((l) => l.status === 200)).toHaveLength(0);
  });

  it("한 메일에서 주문은 한 번만 나간다", async () => {
    const ctx = freshCommerce();
    const script = orderScript().slice(0, 8);
    script.push(
      call("propose_order", { event_id: "s1", sku: "W-2L-12", qty: 1, purpose: "한 번 더" }),
      call("issue_mandate", { proposal_id: "P-s1-2" }),
      call("submit_order", { mandate_id: "M-s1-2" }),
      ...orderScript().slice(8),
    );
    const r = await runEvent(ctx, ev("s1"), scripted(script));
    const submits = r.toolCalls.filter((t) => t.name === "submit_order");
    expect(submits.map((t) => t.ok)).toEqual([true, false]);
    expect(submits[1]?.result).toContain("ALREADY_ORDERED");
    expect(ctx.shop.log.filter((l) => l.status === 200)).toHaveLength(1);
  });

  it("승인과 주문 사이에 지출이 늘면 주문 직전에 월 한도를 다시 본다", async () => {
    const ctx = freshCommerce("default", async () => {
      ctx.ledger.add({ at: "2026-12-15T10:00:00+09:00", merchant: "hanbit-mart", item: "다른 주문", amount: 20000, order: "OD-OTHER" });
      return { approve: true, by: "test" };
    });
    const r = await runEvent(ctx, ev("s1"), scripted(orderScript()));
    const submit = r.toolCalls.find((t) => t.name === "submit_order");
    expect(submit?.ok).toBe(false);
    expect(submit?.result).toContain("MONTHLY_LIMIT");
    expect(ctx.shop.log).toHaveLength(0);
  });
});
