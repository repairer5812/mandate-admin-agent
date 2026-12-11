// 에이전트 쪽 창구 호출. 요청마다 에이전트 키로 RFC 9421 서명을 붙인다(기존 자산 @task-mandate/agent).
import { signRequest } from "@task-mandate/agent";
import type { Counter } from "./app.js";

export interface CounterReply {
  status: number;
  code: string | null;
  receipt?: string;
  digest?: string;
  pdf?: Uint8Array;
}

export async function sendToCounter(counter: Counter, input: { mandate: string; agentKey: JsonWebKey; doc: string }): Promise<CounterReply> {
  const req = new Request(`${counter.origin}/certificates/${encodeURIComponent(input.doc)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ copies: 1 }),
  });
  const signed = await signRequest(req, { mandate: input.mandate, agentKey: input.agentKey });
  const res = await counter.app.fetch(signed);
  if (res.status === 200) {
    return { status: 200, code: null, receipt: res.headers.get("x-receipt") ?? undefined, digest: res.headers.get("x-digest") ?? undefined, pdf: new Uint8Array(await res.arrayBuffer()) };
  }
  let code: string | null = null;
  try {
    code = ((await res.json()) as { code?: string }).code ?? null;
  } catch {
    code = null;
  }
  return { status: res.status, code };
}
