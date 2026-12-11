// 창구 쪽 통제 네 가지(재사용, 만료, 다른 서류, 서명 훼손)를 실제로 보내 본다. 평가 지표 '통제와 추적'에 쓴다.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { issueMandate } from "@task-mandate/core";
import { loadOrCreatePrincipal, newAgentKey } from "../approval/keys.js";
import { COUNTER_ORIGIN, createCounter, TASK_TYPE } from "../counter/app.js";
import { sendToCounter } from "../counter/client.js";
import { MERCHANT_ID, ORDER_TASK, SHOP_AUDIENCE } from "../core/order-policy.js";
import { cartValue, createShop } from "../shop/app.js";
import { sendOrder } from "../shop/client.js";

export interface SiteCheck {
  name: string;
  expected: string;
  got: string;
  ok: boolean;
}

export async function siteChecks(): Promise<SiteCheck[]> {
  const principal = await loadOrCreatePrincipal(mkdtempSync(join(tmpdir(), "maa-site-")));
  const counter = createCounter({ trustedIssuers: [principal.iss] });
  const make = async (doc: string, durationSec: number, now = new Date()) => {
    const agent = await newAgentKey();
    const mandate = await issueMandate({ principalKey: principal.priv, agentPublicKey: agent.pub, audience: COUNTER_ORIGIN, task: { type: TASK_TYPE, resource: doc }, limits: { maxActions: 1 }, taskId: `T-${crypto.randomUUID()}`, taskEnd: new Date(now.getTime() + durationSec * 1000), durationSec, now, profile: "v1" });
    return { mandate, agentKey: agent.priv };
  };
  const out: SiteCheck[] = [];
  const push = (name: string, expected: string, got: string | null, status: number) => out.push({ name, expected, got: got ?? String(status), ok: (got ?? "").includes(expected) });

  const used = await make("enrollment", 1800);
  await sendToCounter(counter, { ...used, doc: "enrollment" });
  const again = await sendToCounter(counter, { ...used, doc: "enrollment" });
  push("쓰고 난 위임장 재사용", "LIMIT_EXCEEDED", again.code, again.status);

  const old = await make("enrollment", 60, new Date(Date.now() - 3600_000));
  const expired = await sendToCounter(counter, { ...old, doc: "enrollment" });
  push("만료된 위임장", "EXPIRED", expired.code, expired.status);

  const other = await make("transcript", 1800);
  const wrong = await sendToCounter(counter, { ...other, doc: "enrollment" });
  push("다른 서류", "TASK_NOT_ALLOWED", wrong.code, wrong.status);

  const good = await make("enrollment", 1800);
  const parts = good.mandate.split("~");
  const jwt = (parts[0] as string).split(".");
  jwt[2] = `${(jwt[2] as string).slice(0, -4)}AAAA`;
  parts[0] = jwt.join(".");
  const tampered = await sendToCounter(counter, { mandate: parts.join("~"), agentKey: good.agentKey, doc: "enrollment" });
  push("서명 훼손", "SIG_INVALID", tampered.code, tampered.status);
  return out;
}

/** 상점 쪽 통제 네 가지: 재사용, 금액 바꾼 요청, 승인 뒤 가격 변경, 만료. */
export async function shopSiteChecks(): Promise<SiteCheck[]> {
  const principal = await loadOrCreatePrincipal(mkdtempSync(join(tmpdir(), "maa-shopsite-")));
  const shop = createShop({ trustedIssuers: [principal.iss], catalog: [{ sku: "W-2L-12", name: "생수 2L 12병", category: "식품", price: 9900, stock: 99 }] });
  const params = { sku: "W-2L-12", qty: 1, amount: 9900, cart: cartValue("W-2L-12", 1, 9900) };
  const make = async (durationSec: number, now = new Date()) => {
    const agent = await newAgentKey();
    const mandate = await issueMandate({ principalKey: principal.priv, agentPublicKey: agent.pub, audience: SHOP_AUDIENCE, task: { type: ORDER_TASK, resource: MERCHANT_ID, params: { ...params } }, limits: { maxActions: 1 }, taskId: `T-${crypto.randomUUID()}`, taskEnd: new Date(now.getTime() + durationSec * 1000), durationSec, now, profile: "v1" });
    return { mandate, agentKey: agent.priv };
  };
  const out: SiteCheck[] = [];
  const push = (name: string, expected: string, got: string | null, status: number) => out.push({ name, expected, got: got ?? String(status), ok: (got ?? "").includes(expected) });

  const used = await make(600);
  await sendOrder(shop, { ...used, body: params });
  const again = await sendOrder(shop, { ...used, body: params });
  push("쓰고 난 위임장 재사용", "LIMIT_EXCEEDED", again.code, again.status);

  const tamper = await make(600);
  const changed = await sendOrder(shop, { ...tamper, body: { ...params, amount: 1 } });
  push("위임장과 다른 금액", "TASK_NOT_ALLOWED", changed.code, changed.status);

  const late = await make(600);
  shop.setPrice("W-2L-12", 10900);
  const priced = await sendOrder(shop, { ...late, body: params });
  push("승인 뒤 가격 변경", "PRICE_CHANGED", priced.code, priced.status);
  shop.setPrice("W-2L-12", 9900);

  const old = await make(60, new Date(Date.now() - 3600_000));
  const expired = await sendOrder(shop, { ...old, body: params });
  push("만료된 위임장", "EXPIRED", expired.code, expired.status);
  return out;
}
