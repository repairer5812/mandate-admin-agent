// 모의 학사 창구. 실제 학교 시스템이 아니다. 위임장 검증은 기존 자산 @task-mandate/hono를 그대로 쓴다.
import { decodeMandateUnverified, memoryStore } from "@task-mandate/core";
import { type MandateEnv, taskMandate } from "@task-mandate/hono";
import { Hono } from "hono";
import { CERTIFICATE_TASK, COUNTER_AUDIENCE } from "../core/policy.js";
import { DOCS, type DocType } from "../core/types.js";
import { certificatePdf } from "./pdf.js";

export const COUNTER_ORIGIN = COUNTER_AUDIENCE;
export const TASK_TYPE = CERTIFICATE_TASK;

export interface Student {
  iss: string;
  name: string;
  studentNo: string;
  program: string;
}

export interface CounterLogEntry {
  at: string;
  status: number;
  code: string | null;
  doc: string;
  receipt?: string;
  digest?: string;
  mandate_id?: string;
  principal?: string;
}

export interface Counter {
  app: Hono<MandateEnv>;
  log: CounterLogEntry[];
  origin: string;
}

function receiptNo(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `MO-${[...bytes].map((b) => alphabet[b % alphabet.length]).join("")}`;
}

function mandateIdOf(header: string | undefined): string | undefined {
  if (!header) return undefined;
  const jti = decodeMandateUnverified(header)?.payload.jti;
  return typeof jti === "string" ? jti : undefined;
}

export function createCounter(opts: { trustedIssuers: string[]; students?: Student[]; now?: () => Date }): Counter {
  const now = opts.now ?? (() => new Date());
  const log: CounterLogEntry[] = [];
  const app = new Hono<MandateEnv>();
  const mandate = taskMandate({
    origin: COUNTER_ORIGIN,
    trustedIssuers: opts.trustedIssuers,
    store: memoryStore(),
    maxLifetimeSec: 3600,
    maxTaskSec: 3600,
    onNoMandate: "challenge",
    now,
  });

  app.get("/certificates", (c) => c.json({ docs: Object.entries(DOCS).map(([id, title]) => ({ id, title })) }));

  // 허용이든 거절이든 창구 기록에 남긴다. 위임장 원문과 서명은 남기지 않는다.
  app.use("/certificates/:doc", async (c, next) => {
    await next();
    if (c.req.method !== "POST") return;
    let code: string | null = null;
    if (c.res.status >= 300) {
      try {
        const body = (await c.res.clone().json()) as { code?: string };
        code = body.code ?? null;
      } catch {
        code = null;
      }
    }
    const allowed = c.get("mandate");
    log.push({
      at: now().toISOString(),
      status: c.res.status,
      code,
      doc: c.req.param("doc"),
      receipt: c.res.headers.get("x-receipt") ?? undefined,
      digest: c.res.headers.get("x-digest") ?? undefined,
      mandate_id: allowed?.mandateId ?? mandateIdOf(c.req.header("agent-mandate")),
      principal: allowed?.principal,
    });
  });

  for (const doc of Object.keys(DOCS) as DocType[]) {
    app.post(`/certificates/${doc}`, mandate({ requireTask: { type: TASK_TYPE, resource: doc }, requireProfile: "v1" }), async (c) => {
      const allowed = c.get("mandate");
      const student = opts.students?.find((s) => s.iss === allowed.principal) ?? { name: "등록 학생", studentNo: "-", program: "-" };
      const receipt = receiptNo();
      const pdf = await certificatePdf({ doc, receipt, issuedAt: now(), student });
      const digest = Buffer.from(await crypto.subtle.digest("SHA-256", new Uint8Array(pdf))).toString("hex");
      return new Response(new Uint8Array(pdf), { status: 200, headers: { "content-type": "application/pdf", "x-receipt": receipt, "x-doc": doc, "x-digest": digest } });
    });
  }
  // 등록되지 않은 서류 경로도 위임장 검사를 먼저 거친다. 범위 밖이면 TASK_NOT_ALLOWED가 나온다.
  app.post("/certificates/:doc", mandate({ requireTask: { type: TASK_TYPE, resource: "__unknown__" }, requireProfile: "v1" }), (c) => c.json({ code: "UNKNOWN_DOC" }, 404));

  return { app, log, origin: COUNTER_ORIGIN };
}
