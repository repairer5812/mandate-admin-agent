import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { LedgerEntry } from "../core/types.js";

/** 가계부(이번 달 지출). 처음에는 데이터 폴더의 ledger.json을 그대로 쓰고, 주문하면 한 줄씩 더한다. */
export class LedgerStore {
  constructor(
    private file: string,
    private seed?: string,
  ) {}

  list(): LedgerEntry[] {
    if (existsSync(this.file)) return JSON.parse(readFileSync(this.file, "utf8")) as LedgerEntry[];
    if (this.seed && existsSync(this.seed)) return JSON.parse(readFileSync(this.seed, "utf8")) as LedgerEntry[];
    return [];
  }

  add(entry: LedgerEntry): void {
    const all = this.list();
    all.push(entry);
    mkdirSync(dirname(this.file), { recursive: true });
    // 임시 파일에 다 쓴 뒤 이름을 바꾼다. 쓰는 도중 멈춰도 이전 가계부가 깨지지 않는다.
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600 });
    renameSync(tmp, this.file);
  }
}
