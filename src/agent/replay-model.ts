// 녹화해 둔 모델 응답으로 다시 돌린다. 모델 키가 없는 심사 환경에서 흐름과 통제를 확인하는 용도다.
// 판단은 녹화 당시 모델이 한 것이고, 도구 실행(검사, 승인, 창구 검증, 파일 생성)은 지금 다시 일어난다.
import { readFileSync } from "node:fs";
import { AIMessage } from "@langchain/core/messages";
import { ScriptedModel } from "./scripted-model.js";

interface RecordedTrace {
  input: { event: { id: string } };
  model_outputs: { content: string; tool_calls: { name: string; args: Record<string, unknown> }[] }[];
}

export function replayModelFromTrace(tracePath: string): ScriptedModel {
  const t = JSON.parse(readFileSync(tracePath, "utf8")) as RecordedTrace;
  let n = 0;
  const steps = t.model_outputs.map(
    (o) =>
      new AIMessage({
        content: o.content,
        tool_calls: o.tool_calls.map((c) => {
          n += 1;
          return { id: `replay_${t.input.event.id}_${n}`, name: c.name, args: c.args, type: "tool_call" as const };
        }),
      }),
  );
  const model = new ScriptedModel(steps);
  model.modelName = "replay:recorded";
  return model;
}
