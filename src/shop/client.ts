// 에이전트 쪽 상점 호출. 견적은 그냥 읽고, 주문은 위임장과 에이전트 서명을 붙여 보낸다.
import { signRequest } from "@task-mandate/agent";
import type { OrderParams, Quote } from "../core/types.js";
import type { Shop } from "./app.js";

export interface OrderReply {
  status: number;
  code: string | null;
  order?: string;
  digest?: string;
  pdf?: Uint8Array;
  detail?: { approved?: number; now?: number };
}

export async function readQuote(shop: Shop, sku: string, qty: number): Promise<Quote | null> {
  const res = await shop.app.fetch(new Request(`${shop.origin}/quote?sku=${encodeURIComponent(sku)}&qty=${qty}`));
  return res.status === 200 ? ((await res.json()) as Quote) : null;
}

export async function sendOrder(shop: Shop, input: { mandate: string; agentKey: JsonWebKey; body: OrderParams }): Promise<OrderReply> {
  const req = new Request(`${shop.origin}/orders`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input.body) });
  const signed = await signRequest(req, { mandate: input.mandate, agentKey: input.agentKey });
  const res = await shop.app.fetch(signed);
  if (res.status === 200) {
    return { status: 200, code: null, order: res.headers.get("x-order") ?? undefined, digest: res.headers.get("x-digest") ?? undefined, pdf: new Uint8Array(await res.arrayBuffer()) };
  }
  let body: { code?: string; approved?: number; now?: number } = {};
  try {
    body = (await res.json()) as typeof body;
  } catch {
    body = {};
  }
  return { status: res.status, code: body.code ?? null, detail: { approved: body.approved, now: body.now } };
}
