import { readFileSync } from "node:fs";
import type { MailEvent } from "../core/types.js";

/** 로컬 이벤트 재생 입력. 한 줄에 이벤트 하나(JSON Lines). 시각 순서로 정렬해 돌려준다. */
export function readEvents(path: string): MailEvent[] {
  const events = readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l) as MailEvent);
  // 위임장 제안과 발급은 이벤트 번호에 묶인다. 같은 번호가 두 번 오면 다른 메일이 앞 승인을 쓸 수 있으므로 받지 않는다.
  const seen = new Set<string>();
  for (const e of events) {
    if (seen.has(e.id)) throw new Error(`이벤트 번호가 겹칩니다: ${e.id}`);
    seen.add(e.id);
  }
  return events.sort((a, b) => a.at.localeCompare(b.at));
}
