import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { HistoryEntry } from "../core/types.js";

/** 처리 이력. 중복 판단의 근거가 된다. */
export class HistoryStore {
  constructor(private file: string) {}

  list(): HistoryEntry[] {
    if (!existsSync(this.file)) return [];
    return JSON.parse(readFileSync(this.file, "utf8")) as HistoryEntry[];
  }

  add(entry: HistoryEntry): void {
    const all = this.list();
    all.push(entry);
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(all, null, 2), { mode: 0o600 });
    chmodSync(this.file, 0o600);
  }
}
