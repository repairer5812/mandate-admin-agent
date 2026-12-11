// 대본대로 답하는 모델. 테스트와 '모델 없이 다시 보기'에 쓴다. 실제 판단은 하지 않는다.
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";

export type ScriptStep = AIMessage | ((messages: BaseMessage[]) => AIMessage);

export class ScriptedModel extends BaseChatModel {
  modelName = "scripted:model";
  private i = 0;

  constructor(private steps: ScriptStep[]) {
    super({});
  }

  _llmType(): string {
    return "scripted";
  }

  // biome-ignore lint/suspicious/noExplicitAny: LangChain의 bindTools 형식을 그대로 따른다
  override bindTools(): any {
    return this;
  }

  async _generate(messages: BaseMessage[]): Promise<ChatResult> {
    const step = this.steps[this.i];
    this.i += 1;
    const message = step === undefined ? new AIMessage("대본이 끝났습니다.") : typeof step === "function" ? step(messages) : step;
    return { generations: [{ text: typeof message.content === "string" ? message.content : "", message }] };
  }
}
