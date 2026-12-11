// 모의 상점(한빛마트). 실제 상점이나 결제가 아니다. 주문은 위임장 검증(@task-mandate/hono)을 통과해야 받는다.
// 서명된 params(상품, 수량, 금액, 장바구니 값)가 요청 본문과 같아야 하고(checkParams), 금액이 지금 가격과 같아야 한다.
import { createHash } from "node:crypto";
import { decodeMandateUnverified, memoryStore } from "@task-mandate/core";
import { type MandateEnv, taskMandate } from "@task-mandate/hono";
import { Hono } from "hono";
import { MERCHANT_ID, ORDER_TASK, SHOP_AUDIENCE } from "../core/order-policy.js";
import type { OrderParams, Quote } from "../core/types.js";
import { receiptPdf } from "./receipt.js";

export interface CatalogItem {
  sku: string;
  name: string;
  category: string;
  price: number;
  stock: number;
}

export interface ShopLogEntry {
  at: string;
  status: number;
  code: string | null;
  sku: string;
  amount?: number;
  order?: string;
  digest?: string;
  mandate_id?: string;
  principal?: string;
}

export interface Shop {
  app: Hono<MandateEnv>;
  log: ShopLogEntry[];
  origin: string;
  /** 시험용: 상점 가격을 바꾼다. 승인 뒤 가격이 바뀌는 상황을 재현할 때 쓴다. */
  setPrice(sku: string, price: number): void;
  quote(sku: string, qty: number): Quote | undefined;
}

export function cartValue(sku: string, qty: number, amount: number): string {
  return `C-${createHash("sha256").update(`${MERCHANT_ID}|${sku}|${qty}|${amount}`).digest("hex").slice(0, 16)}`;
}

function orderNo(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return `OD-${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => alphabet[b % alphabet.length]).join("")}`;
}

function sameParams(signed: unknown, body: unknown): boolean {
  if (typeof signed !== "object" || signed === null || typeof body !== "object" || body === null) return false;
  const a = signed as Record<string, unknown>;
  const b = body as Record<string, unknown>;
  return ["sku", "qty", "amount", "cart"].every((k) => a[k] === b[k]);
}

export function createShop(opts: { trustedIssuers: string[]; catalog: CatalogItem[]; buyers?: { iss: string; name: string; shipTo: string }[]; now?: () => Date }): Shop {
  const now = opts.now ?? (() => new Date());
  const items = new Map(opts.catalog.map((c) => [c.sku, { ...c }]));
  const log: ShopLogEntry[] = [];
  const app = new Hono<MandateEnv>();
  const mandate = taskMandate({ origin: SHOP_AUDIENCE, trustedIssuers: opts.trustedIssuers, store: memoryStore(), maxLifetimeSec: 3600, maxTaskSec: 3600, onNoMandate: "challenge", now });

  const quote = (sku: string, qty: number): Quote | undefined => {
    const item = items.get(sku);
    if (!item || !Number.isInteger(qty) || qty < 1 || qty > 10) return undefined;
    const amount = item.price * qty;
    return { merchant: MERCHANT_ID, sku, name: item.name, category: item.category, unit_price: item.price, qty, amount, cart: cartValue(sku, qty, amount) };
  };

  app.get("/quote", (c) => {
    const q = quote(c.req.query("sku") ?? "", Number(c.req.query("qty") ?? "1"));
    return q ? c.json(q) : c.json({ code: "UNKNOWN_ITEM" }, 404);
  });

  app.use("/orders", async (c, next) => {
    let body: Partial<OrderParams> = {};
    try {
      body = (await c.req.raw.clone().json()) as Partial<OrderParams>;
    } catch {
      body = {};
    }
    await next();
    if (c.req.method !== "POST") return;
    let code: string | null = null;
    if (c.res.status >= 300) {
      try {
        code = ((await c.res.clone().json()) as { code?: string }).code ?? null;
      } catch {
        code = null;
      }
    }
    const allowed = c.get("mandate");
    const jti = decodeMandateUnverified(c.req.header("agent-mandate") ?? "")?.payload.jti;
    log.push({
      at: now().toISOString(),
      status: c.res.status,
      code,
      sku: String(body.sku ?? ""),
      amount: typeof body.amount === "number" ? body.amount : undefined,
      order: c.res.headers.get("x-order") ?? undefined,
      digest: c.res.headers.get("x-digest") ?? undefined,
      mandate_id: allowed?.mandateId ?? (typeof jti === "string" ? jti : undefined),
      principal: allowed?.principal,
    });
  });

  app.post(
    "/orders",
    mandate({
      requireTask: { type: ORDER_TASK, resource: MERCHANT_ID },
      requireProfile: "v1",
      // 서명된 상품, 수량, 금액, 장바구니 값과 요청 본문이 하나라도 다르면 횟수를 세기 전에 거절한다(TASK_NOT_ALLOWED).
      checkParams: async (params, request) => {
        try {
          return sameParams(params, await request.clone().json());
        } catch {
          return false;
        }
      },
    }),
    async (c) => {
      // 검증기는 서명된 params가 없으면 checkParams를 건너뛴다. 주문은 상품, 수량, 금액, 장바구니 값이 서명된 위임장으로만 받는다.
      const signed = decodeMandateUnverified(c.req.header("agent-mandate") ?? "")?.payload.task as { params?: unknown } | undefined;
      if (!signed?.params) return c.json({ code: "PARAMS_REQUIRED" }, 403);
      const body = (await c.req.json()) as OrderParams;
      const current = quote(body.sku, body.qty);
      if (!current) return c.json({ code: "UNKNOWN_ITEM" }, 404);
      // 승인한 금액과 지금 가격이 다르면 받지 않는다. 2xx가 아니므로 위임장 횟수는 되돌려진다.
      if (current.amount !== body.amount || current.cart !== body.cart) return c.json({ code: "PRICE_CHANGED", approved: body.amount, now: current.amount }, 409);
      const item = items.get(body.sku);
      if (!item || item.stock < body.qty) return c.json({ code: "OUT_OF_STOCK" }, 409);
      item.stock -= body.qty;
      const allowed = c.get("mandate");
      const buyer = opts.buyers?.find((b) => b.iss === allowed.principal) ?? { name: "등록 고객", shipTo: "-" };
      const no = orderNo();
      const pdf = await receiptPdf({ orderNo: no, name: item.name, sku: item.sku, qty: body.qty, amount: body.amount, shipTo: buyer.shipTo, buyer: buyer.name, at: now() });
      const digest = createHash("sha256").update(pdf).digest("hex");
      return new Response(new Uint8Array(pdf), { status: 200, headers: { "content-type": "application/pdf", "x-order": no, "x-digest": digest } });
    },
  );

  return {
    app,
    log,
    origin: SHOP_AUDIENCE,
    setPrice(sku, price) {
      const item = items.get(sku);
      if (item) item.price = price;
    },
    quote,
  };
}
