// 데모, 실행 기록 내보내기, 화면이 함께 쓰는 준비 코드.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { modelFromEnv } from "../agent/model.js";
import { replayModelFromTrace } from "../agent/replay-model.js";
import type { Scenario } from "../core/types.js";
import type { Approver } from "./approver.js";
import { createContext, type RunContext } from "./context.js";

export const ROOT = new URL("../../", import.meta.url).pathname;
export const RECORDS_DIR = join(ROOT, "docs", "records");

export interface RecordIndexEntry {
  no: number;
  slug: string;
  title: string;
  scenario?: Scenario;
  event: string;
  profile: string;
  approval: "approve" | "reject" | "-";
  /** price-change: 승인 직후 상점 가격을 올린 실행. */
  variant?: "price-change";
  trace: string;
}

export function scenarioData(scenario: Scenario): string {
  return scenario === "commerce" ? join(ROOT, "data", "commerce") : join(ROOT, "data");
}

export function projectContext(opts: { approver: Approver; profile?: string; fresh?: boolean; root?: string; scenario?: Scenario }): RunContext {
  const scenario = opts.scenario ?? "public";
  const dataDir = scenarioData(scenario);
  const root = opts.root ?? ROOT;
  const stateDir = join(root, "state");
  const outDir = join(root, "out");
  if (opts.fresh) {
    rmSync(stateDir, { recursive: true, force: true });
    rmSync(outDir, { recursive: true, force: true });
  }
  return createContext({
    scenario,
    dataDir,
    stateDir,
    outDir,
    profilePath: join(dataDir, "profiles", `${opts.profile ?? "default"}.md`),
    approver: opts.approver,
  });
}

export function recordIndex(): RecordIndexEntry[] {
  const file = join(RECORDS_DIR, "index.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as RecordIndexEntry[]) : [];
}

/** live: .env의 모델. replay: docs/records에 녹화된 같은 이벤트의 모델 응답. */
export function modelFor(mode: "live" | "replay", eventId: string, approval: "approve" | "reject" = "approve", variant?: "price-change"): BaseChatModel {
  if (mode === "live") return modelFromEnv();
  const entry = recordIndex().find((r) => r.event === eventId && (r.approval === approval || r.approval === "-") && r.variant === variant);
  if (!entry) throw new Error(`녹화된 기록이 없습니다: ${eventId}. 먼저 npm run records를 실행하세요`);
  return replayModelFromTrace(join(RECORDS_DIR, entry.trace));
}
