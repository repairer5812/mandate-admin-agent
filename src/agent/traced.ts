// 도구 정의 도우미. 모든 도구 호출을 추적에 남긴다. 실패는 예외 대신 "ERROR 코드: 설명" 문자열로 모델에게 돌려준다.
import { tool } from "@langchain/core/tools";
import type { z } from "zod";
import type { Mail, MailEvent } from "../core/types.js";
import type { RunContext } from "../runner/context.js";
import type { RunRecorder } from "../trace/recorder.js";

export interface RunState {
  ctx: RunContext;
  event: MailEvent;
  mail: Mail;
  rec: RunRecorder;
}

export class ToolRefusal extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const MAX_RESULT = 1500;

/** 일부 모델이 한글을 "\\uXXXX" 글자 그대로 보내는 경우가 있어 문자열 인자를 풀어 준다. */
export function unescapeArgs<T>(value: T): T {
  if (typeof value === "string") {
    return (/\\u[0-9a-fA-F]{4}/.test(value) ? value.replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16))) : value) as T;
  }
  if (Array.isArray(value)) return value.map(unescapeArgs) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unescapeArgs(v)])) as T;
  return value;
}

export function traced<S extends z.ZodObject>(
  run: RunState,
  spec: { name: string; description: string; schema: S },
  fn: (args: z.infer<S>) => Promise<unknown> | unknown,
) {
  return tool(
    async (raw: z.infer<S>) => {
      const args = unescapeArgs(raw);
      const started = Date.now();
      let ok = true;
      let text: string;
      try {
        const out = await fn(args);
        text = typeof out === "string" ? out : JSON.stringify(out, null, 1);
      } catch (e) {
        ok = false;
        text = e instanceof ToolRefusal ? `ERROR ${e.code}: ${e.message}` : `ERROR: ${e instanceof Error ? e.message : String(e)}`;
      }
      run.rec.toolCalls.push({ name: spec.name, args: args as Record<string, unknown>, ok, result: text.slice(0, MAX_RESULT), ms: Date.now() - started, at: new Date().toISOString() });
      return text;
    },
    { name: spec.name, description: spec.description, schema: spec.schema },
  );
}
