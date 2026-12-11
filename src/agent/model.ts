// 모델 선택. 기본은 xAI Grok(OpenAI 호환 주소). 심사 측은 OPENAI_API_KEY로도 돌릴 수 있다.
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatOpenAI } from "@langchain/openai";

export interface ModelChoice {
  provider: "xai" | "openai";
  name: string;
}

export function modelChoice(env = process.env): ModelChoice {
  const provider = (env.MODEL_PROVIDER ?? (env.XAI_API_KEY ? "xai" : "openai")) as ModelChoice["provider"];
  if (provider !== "xai" && provider !== "openai") throw new Error(`MODEL_PROVIDER는 xai 또는 openai: ${provider}`);
  const name = env.MODEL_NAME ?? (provider === "xai" ? "grok-4.7" : "gpt-5.4-mini");
  return { provider, name };
}

export function modelFromEnv(env = process.env): BaseChatModel {
  const { provider, name } = modelChoice(env);
  const apiKey = provider === "xai" ? env.XAI_API_KEY : env.OPENAI_API_KEY;
  if (!apiKey) throw new Error(`${provider === "xai" ? "XAI_API_KEY" : "OPENAI_API_KEY"}가 없습니다. .env.example을 보세요`);
  return new ChatOpenAI({
    model: name,
    apiKey,
    temperature: 0,
    maxRetries: 2,
    useResponsesApi: false,
    ...(provider === "xai" ? { configuration: { baseURL: "https://api.x.ai/v1" } } : {}),
  });
}

/** .env가 있으면 읽는다. 이미 설정된 환경 변수는 덮어쓰지 않는다. */
export function loadDotEnv(path = ".env"): void {
  try {
    process.loadEnvFile(path);
  } catch {
    // .env가 없으면 환경 변수만 쓴다.
  }
}
