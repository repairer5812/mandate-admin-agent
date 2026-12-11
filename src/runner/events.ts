import { readFileSync } from "node:fs";
import type { MailEvent } from "../core/types.js";

/** 로컬 이벤트 재생 입력. 한 줄에 이벤트 하나(JSON Lines). 시각 순서로 정렬해 돌려준다. */
export function readEvents(path: string): MailEvent[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l) as MailEvent)
    .sort((a, b) => a.at.localeCompare(b.at));
}
