// 주문 위임장 제안 검사(상업 모델). 금액은 상점 견적에서만 오고, 한도와 품목은 선호 파일이 정한다.
import type { HistoryEntry, LedgerEntry, Mail, MandateTerms, Profile, Quote } from "./types.js";

export const SHOP_AUDIENCE = "https://shop.hanbit-mart.example";
export const ORDER_TASK = "order.place";
export const MERCHANT_ID = "hanbit-mart";

export type OrderCode = "OWNER_ONLY" | "NOT_DELEGABLE" | "SENDER_UNTRUSTED" | "MERCHANT_NOT_ALLOWED" | "ITEM_NOT_IN_MAIL" | "CATEGORY_NOT_ALLOWED" | "OVER_LIMIT" | "MONTHLY_LIMIT" | "DUPLICATE";

export type OrderCheck = { ok: true; terms: MandateTerms } | { ok: false; code: OrderCode; message: string };

export interface OrderInput {
  profile: Profile;
  mail: Mail;
  history: readonly HistoryEntry[];
  ledger: readonly LedgerEntry[];
  quote: Quote;
  eventAt: string;
  purpose?: string;
}

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

function kst(iso: string): Date {
  return new Date(new Date(iso).getTime() + 9 * 3600_000);
}

/** 이벤트 시각의 한국 기준 ISO 주. 같은 주의 같은 상품 주문을 중복으로 본다. */
export function isoWeek(iso: string): string {
  const d = kst(iso);
  const day = d.getUTCDay() || 7;
  const thursday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 4 - day));
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((thursday.getTime() - yearStart) / 86400_000 + 1) / 7);
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function orderKey(sku: string, eventAt: string): string {
  return `order:${sku}:${isoWeek(eventAt)}`;
}

function senderAddress(from: string): string {
  return ((/<([^>]+)>/.exec(from)?.[1] ?? from).trim()).toLowerCase();
}

function fail(code: OrderCode, message: string): OrderCheck {
  return { ok: false, code, message };
}

export function checkOrderProposal(input: OrderInput): OrderCheck {
  const { profile, mail, quote } = input;
  if (profile.delegate.owner_only.includes("payment")) return fail("OWNER_ONLY", "선호 파일에서 결제는 본인이 직접 하는 일입니다");
  const rules = profile.purchase;
  if (!rules) return fail("NOT_DELEGABLE", "선호 파일에 주문을 맡기는 규칙(purchase)이 없습니다");
  const sender = senderAddress(mail.from);
  if (!profile.trusted_senders.map((s) => s.toLowerCase()).includes(sender)) return fail("SENDER_UNTRUSTED", `보낸 곳 ${sender}은(는) 선호 파일의 믿는 주소가 아닙니다`);
  if (!rules.merchants.includes(quote.merchant)) return fail("MERCHANT_NOT_ALLOWED", `상점 ${quote.merchant}은(는) 맡긴 상점이 아닙니다`);
  const text = `${mail.subject}\n${mail.body}`;
  if (!text.includes(quote.sku) && !text.includes(quote.name)) return fail("ITEM_NOT_IN_MAIL", `메일에 ${quote.name}(${quote.sku})이(가) 나오지 않습니다`);
  if (!rules.categories.includes(quote.category)) return fail("CATEGORY_NOT_ALLOWED", `${quote.category}은(는) 맡긴 품목이 아닙니다(맡긴 품목: ${rules.categories.join(", ")})`);
  if (quote.amount > rules.per_order_max) return fail("OVER_LIMIT", `${won(quote.amount)}은(는) 1회 한도 ${won(rules.per_order_max)}를 넘습니다`);
  const month = kst(input.eventAt).toISOString().slice(0, 7);
  const spent = input.ledger.filter((l) => kst(l.at).toISOString().slice(0, 7) === month).reduce((s, l) => s + l.amount, 0);
  if (spent + quote.amount > rules.monthly_max) return fail("MONTHLY_LIMIT", `이번 달 ${won(spent)}에 ${won(quote.amount)}을 더하면 월 한도 ${won(rules.monthly_max)}를 넘습니다`);
  const key = orderKey(quote.sku, input.eventAt);
  const done = input.history.find((h) => h.key === key && h.status === "done");
  if (done) return fail("DUPLICATE", `이번 주에 ${done.event_id}에서 이미 주문했습니다`);
  const params = { sku: quote.sku, qty: quote.qty, amount: quote.amount, cart: quote.cart };
  return {
    ok: true,
    terms: {
      kind: "order",
      title: `${quote.name} ${quote.qty}개 주문, ${won(quote.amount)}`,
      siteLabel: "모의 상점 한빛마트",
      audience: SHOP_AUDIENCE,
      task: { type: ORDER_TASK, resource: MERCHANT_ID, params },
      durationSec: profile.mandate.duration_min * 60,
      maxActions: profile.mandate.max_actions,
      dedupeKey: key,
      purpose: (input.purpose ?? "").slice(0, 80),
      order: { ...params, name: quote.name, category: quote.category, currency: "KRW", shipTo: rules.ship_to },
    },
  };
}
