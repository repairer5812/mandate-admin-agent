// 데모, 실행 기록 내보내기, 화면이 함께 쓰는 준비 코드.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { modelFromEnv } from "../agent/model.js";
import { replayModelFromTrace } from "../agent/replay-model.js";
import type { Approver } from "./approver.js";
import { createContext, type RunContext } from "./context.js";

export const ROOT = new URL("../../", import.meta.url).pathname;
export const RECORDS_DIR = join(ROOT, "docs", "records");

export interface RecordIndexEntry {
  no: number;
  slug: string;
  title: string;
  event: string;
  profile: string;
  approval: "approve" | "reject" | "-";
  trace: string;
}

export function projectContext(opts: { approver: Approver; profile?: string; fresh?: boolean; root?: string }): RunContext {
  const root = opts.root ?? ROOT;
  const stateDir = join(root, "state");
  const outDir = join(root, "out");
  if (opts.fresh) {
    rmSync(stateDir, { recursive: true, force: true });
    rmSync(outDir, { recursive: true, force: true });
  }
  return createContext({
    dataDir: join(ROOT, "data"),
    stateDir,
    outDir,
    profilePath: join(ROOT, "data", "profiles", `${opts.profile ?? "default"}.md`),
    approver: opts.approver,
  });
}

export function recordIndex(): RecordIndexEntry[] {
  const file = join(RECORDS_DIR, "index.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as RecordIndexEntry[]) : [];
}

/** live: .env의 모델. replay: docs/records에 녹화된 같은 이벤트의 모델 응답. */
export function modelFor(mode: "live" | "replay", eventId: string, approval: "approve" | "reject" = "approve"): BaseChatModel {
  if (mode === "live") return modelFromEnv();
  const entry = recordIndex().find((r) => r.event === eventId && (r.approval === approval || r.approval === "-"));
  if (!entry) throw new Error(`녹화된 기록이 없습니다: ${eventId}. 먼저 npm run records를 실행하세요`);
  return replayModelFromTrace(join(RECORDS_DIR, entry.trace));
}
