// 이벤트 하나를 처리한다. 사람 승인 단계에서 멈추면 승인자에게 묻고, 답을 받아 이어 간다.
import { randomUUID } from "node:crypto";
import { awaitAllCallbacks } from "@langchain/core/callbacks/promises";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { LLMResult } from "@langchain/core/outputs";
import { Command } from "@langchain/langgraph";
import { buildAgent } from "../agent/build.js";
import { triggerMessage } from "../agent/prompt.js";
import type { RunState } from "../agent/traced.js";
import type { MailEvent } from "../core/types.js";
import { type FinalOutcome, RunRecorder } from "../trace/recorder.js";
import type { RunContext } from "./context.js";
import { langsmithInfo } from "../trace/langsmith.js";

export interface RunResult {
  runId: string;
  eventId: string;
  outcome: FinalOutcome;
  decision: RunRecorder["decision"];
  toolCalls: RunRecorder["toolCalls"];
  approvals: RunRecorder["approvals"];
  files: string[];
  draftCheck: RunRecorder["draftCheck"];
  llm: RunRecorder["llm"];
  tracePath: string;
}

interface ActionRequest {
  name: string;
  args: Record<string, unknown>;
}

type Decision = { type: "approve" } | { type: "reject"; message: string };

export interface RunOptions {
  /** 실행 번호 앞에 붙는 말. 평가와 기록 내보내기에서 구분하려고 쓴다. */
  label?: string;
  maxSteps?: number;
  onUpdate?: (rec: RunRecorder) => void;
}

async function decide(run: RunState, req: ActionRequest): Promise<Decision> {
  const { ctx, rec, event } = run;
  const proposalId = String(req.args.proposal_id ?? "");
  const proposal = ctx.desk.proposal(proposalId);
  // 코드 검사를 거치지 않은 제안은 사람에게 묻지 않고 바로 거절한다.
  if (req.name !== "issue_mandate" || !proposal || proposal.event_id !== event.id) {
    return { type: "reject", message: `ERROR UNKNOWN_PROPOSAL: 검사를 통과한 제안이 아닙니다(${proposalId}). propose_mandate부터 하세요.` };
  }
  const answer = await ctx.approver({ proposal, event });
  const record = {
    proposal_id: proposal.id,
    event_id: event.id,
    terms: proposal.terms,
    decision: answer.approve ? ("approved" as const) : ("rejected" as const),
    by: answer.by,
    ...(answer.note ? { note: answer.note } : {}),
    at: new Date().toISOString(),
  };
  ctx.desk.recordApproval(record);
  rec.approvals.push(record);
  return answer.approve ? { type: "approve" } : { type: "reject", message: `사용자가 위임장 승인을 거절했습니다. 발급하지 않았습니다.${answer.note ? ` 사용자 메모: ${answer.note}` : ""}` };
}

export async function runEvent(ctx: RunContext, event: MailEvent, model: BaseChatModel, opts: RunOptions = {}): Promise<RunResult> {
  await ctx.init();
  const mail = ctx.mails().find((m) => m.id === event.mail_id);
  const runId = `${opts.label ?? "run"}-${event.id}-${randomUUID().slice(0, 8)}`;
  const profileName = ctx.paths.profilePath.split("/").pop()?.replace(/\.md$/, "") ?? "profile";
  const rec = new RunRecorder(runId, event, profileName);
  if (!mail) {
    rec.error = `메일 ${event.mail_id}이(가) 없습니다`;
    return finish(ctx, rec);
  }
  const run: RunState = { ctx, event, mail, rec };
  const agent = buildAgent(run, model);
  const lsRunId = randomUUID();
  const config = {
    configurable: { thread_id: runId },
    recursionLimit: opts.maxSteps ?? 60,
    runId: lsRunId,
    runName: `event ${event.id}: ${event.subject}`.slice(0, 120),
    tags: ["mandate-admin-agent", event.id, profileName],
    metadata: { event_id: event.id, run_id: runId, profile: profileName },
    callbacks: [
      {
        handleLLMEnd(output: LLMResult) {
          rec.llm.calls += 1;
          const message = (output.generations[0]?.[0] as { message?: { content?: unknown; tool_calls?: { name: string; args: Record<string, unknown> }[]; usage_metadata?: { input_tokens?: number; output_tokens?: number } } } | undefined)?.message;
          const usage = message?.usage_metadata;
          rec.modelOutputs.push({ content: typeof message?.content === "string" ? message.content : "", tool_calls: (message?.tool_calls ?? []).map((t) => ({ name: t.name, args: t.args })) });
          rec.llm.input_tokens += usage?.input_tokens ?? 0;
          rec.llm.output_tokens += usage?.output_tokens ?? 0;
          opts.onUpdate?.(rec);
        },
        handleToolEnd() {
          opts.onUpdate?.(rec);
        },
      },
    ],
  };
  rec.llm.model = (model as unknown as { model?: string; modelName?: string }).model ?? (model as unknown as { modelName?: string }).modelName ?? "unknown";
  try {
    let result = (await agent.invoke({ messages: [{ role: "user", content: triggerMessage(event) }] }, config)) as { __interrupt__?: { value: { actionRequests: ActionRequest[] } }[] };
    let guard = 0;
    while (result.__interrupt__?.length && guard < 5) {
      guard += 1;
      const decisions: Decision[] = [];
      for (const intr of result.__interrupt__) for (const req of intr.value.actionRequests) decisions.push(await decide(run, req));
      opts.onUpdate?.(rec);
      result = (await agent.invoke(new Command({ resume: { decisions } }), config)) as typeof result;
    }
    const todos = (result as { todos?: { status?: string }[] }).todos ?? [];
    rec.openTodos = todos.filter((t) => t.status !== "completed").length;
  } catch (e) {
    rec.error = e instanceof Error ? e.message : String(e);
  }
  await awaitAllCallbacks();
  rec.langsmith = await langsmithInfo(lsRunId);
  return finish(ctx, rec);
}

function finish(ctx: RunContext, rec: RunRecorder): RunResult {
  const tracePath = rec.write(ctx.paths.outDir);
  return {
    runId: rec.runId,
    eventId: rec.event.id,
    outcome: rec.outcome,
    decision: rec.decision,
    toolCalls: rec.toolCalls,
    approvals: rec.approvals,
    files: rec.files,
    draftCheck: rec.draftCheck,
    llm: rec.llm,
    tracePath,
  };
}
