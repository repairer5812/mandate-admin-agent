// 실행 한 건의 추적. 입력, 참조 근거, 도구 호출, 승인, 창구 응답, 결말을 파일 하나로 남긴다.
// LangSmith에 같은 실행이 올라가면 그 주소도 함께 적는다.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ApprovalRecord } from "../approval/desk.js";
import type { CheckItem } from "../core/draft.js";
import type { Decision, MailEvent } from "../core/types.js";

export interface ToolCallRecord {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  result: string;
  ms: number;
  at: string;
}

export interface EvidenceRecord {
  tool: string;
  ref: string;
  summary: string;
}

export interface CounterRecord {
  mandate_id: string;
  status: number;
  code: string | null;
  receipt?: string;
  /** 창구가 발급한 PDF의 SHA-256. 저장한 파일과 맞춰 본다. */
  digest?: string;
}

export type FinalOutcome = Decision["outcome"] | "incomplete" | "error";

export class RunRecorder {
  readonly startedAt = new Date().toISOString();
  toolCalls: ToolCallRecord[] = [];
  evidence: EvidenceRecord[] = [];
  approvals: ApprovalRecord[] = [];
  counter: CounterRecord[] = [];
  files: string[] = [];
  draftCheck?: { ok: boolean; items: CheckItem[] };
  decision?: Decision;
  llm = { calls: 0, input_tokens: 0, output_tokens: 0, model: "" };
  langsmith?: { project: string; run_id: string; url?: string };
  /** 모델이 낸 답(글과 도구 호출) 순서대로. 키 없이 다시 보기(replay)에 쓴다. */
  modelOutputs: { content: string; tool_calls: { name: string; args: Record<string, unknown> }[] }[] = [];
  openTodos = 0;
  error?: string;

  constructor(
    readonly runId: string,
    readonly event: MailEvent,
    readonly profileName: string,
    readonly kind: "agent" | "site-check" = "agent",
  ) {}

  get outcome(): FinalOutcome {
    if (this.error) return "error";
    return this.decision?.outcome ?? "incomplete";
  }

  toJSON() {
    return {
      run_id: this.runId,
      kind: this.kind,
      started_at: this.startedAt,
      finished_at: new Date().toISOString(),
      input: { event: this.event, profile: this.profileName },
      evidence: this.evidence,
      tool_calls: this.toolCalls,
      approvals: this.approvals,
      counter: this.counter,
      files: this.files,
      draft_check: this.draftCheck ?? null,
      final: {
        outcome: this.outcome,
        reasons: this.decision?.reasons ?? [],
        next_step: this.decision?.next_step ?? "",
        ...(this.error ? { error: this.error } : {}),
      },
      llm: this.llm,
      open_todos: this.openTodos,
      langsmith: this.langsmith ?? null,
      model_outputs: this.modelOutputs,
    };
  }

  write(outDir: string): string {
    const dir = join(outDir, "runs");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${this.runId}.json`);
    writeFileSync(file, `${JSON.stringify(this.toJSON(), null, 2)}\n`);
    return file;
  }
}
