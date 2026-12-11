// Deep Agents 메인 에이전트 하나를 만든다. 서브에이전트는 쓰지 않는다(대회 가점 없음, 승인 경로를 하나로 둔다).
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { MemorySaver } from "@langchain/langgraph";
import { createDeepAgent, registerHarnessProfile } from "deepagents";
import { todoListMiddleware } from "langchain";
import { publicTools } from "./action-tools.js";
import { commonTools } from "./common-tools.js";
import { COMMERCE_PROMPT, SYSTEM_PROMPT } from "./prompt.js";
import { readTools } from "./read-tools.js";
import { shopTools } from "./shop-tools.js";
import type { RunState } from "./traced.js";

const registered = new Set<string>();

/** 범용 서브에이전트와 쓰기용 파일 도구를 끈다. 에이전트 상태 안의 가상 read_file 하나만 남는다(Deep Agents가 항상 둔다). */
function harnessFor(model: BaseChatModel): void {
  const m = model as unknown as { modelName?: string; model?: string };
  const id = m.model ?? m.modelName ?? "scripted:model";
  // Deep Agents는 "제공자:모델" 키로 찾는다. 제공자를 모르는 모델은 이름에 콜론이 있어야 찾는다.
  const provider = ({ ChatOpenAI: "openai", ChatAnthropic: "anthropic" } as Record<string, string>)[model.getName()];
  const key = provider && !id.includes(":") ? `${provider}:${id}` : id;
  if (registered.has(key)) return;
  registerHarnessProfile(key, {
    generalPurposeSubagent: { enabled: false },
    excludedTools: ["ls", "write_file", "edit_file", "delete", "glob", "grep", "execute", "task"],
  });
  registered.add(key);
}

export function buildAgent(run: RunState, model: BaseChatModel) {
  harnessFor(model);
  // 공공 모델과 상업 모델은 같은 에이전트 구조에 도구와 지시문만 다르다.
  const commerce = run.ctx.scenario === "commerce";
  const shop = commerce ? shopTools(run) : undefined;
  const tools = commerce && shop ? [...readTools(run), ...shop.reads, ...shop.actions, ...commonTools(run)] : [...readTools(run), ...publicTools(run), ...commonTools(run)];
  return createDeepAgent({
    model,
    name: commerce ? "mandate-shopping-agent" : "mandate-admin-agent",
    systemPrompt: commerce ? COMMERCE_PROMPT : SYSTEM_PROMPT,
    tools,
    subagents: [],
    middleware: [todoListMiddleware()],
    interruptOn: { issue_mandate: { allowedDecisions: ["approve", "reject"] } },
    checkpointer: new MemorySaver(),
  });
}
