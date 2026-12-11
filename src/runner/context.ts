// 실행에 필요한 자료와 상태를 한곳에 모은다. 경로만 바꾸면 테스트와 평가가 서로 섞이지 않는다.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MandateDesk } from "../approval/desk.js";
import { loadOrCreatePrincipal, type Principal } from "../approval/keys.js";
import { type Counter, createCounter } from "../counter/app.js";
import { parseProfile } from "../core/profile.js";
import type { CalendarEntry, Mail, Profile } from "../core/types.js";
import { HistoryStore } from "../store/history.js";
import type { Approver } from "./approver.js";

export interface ContextOptions {
  dataDir: string;
  stateDir: string;
  outDir: string;
  profilePath: string;
  approver: Approver;
}

export interface RunContext {
  paths: Omit<ContextOptions, "approver">;
  approver: Approver;
  history: HistoryStore;
  mails(): Mail[];
  calendar(): CalendarEntry[];
  profileText(): string;
  profile(): Profile;
  init(): Promise<void>;
  readonly principal: Principal;
  readonly desk: MandateDesk;
  readonly counter: Counter;
}

export function createContext(opts: ContextOptions): RunContext {
  let principal: Principal | undefined;
  let desk: MandateDesk | undefined;
  let counter: Counter | undefined;
  const need = <T>(v: T | undefined, name: string): T => {
    if (v === undefined) throw new Error(`${name}: init()을 먼저 불러야 합니다`);
    return v;
  };
  const ctx: RunContext = {
    paths: { dataDir: opts.dataDir, stateDir: opts.stateDir, outDir: opts.outDir, profilePath: opts.profilePath },
    approver: opts.approver,
    history: new HistoryStore(join(opts.stateDir, "history.json")),
    mails: () => JSON.parse(readFileSync(join(opts.dataDir, "mails.json"), "utf8")) as Mail[],
    calendar: () => JSON.parse(readFileSync(join(opts.dataDir, "calendar.json"), "utf8")) as CalendarEntry[],
    profileText: () => readFileSync(opts.profilePath, "utf8"),
    profile: () => parseProfile(readFileSync(opts.profilePath, "utf8")),
    async init() {
      if (principal) return;
      principal = await loadOrCreatePrincipal(opts.stateDir);
      desk = new MandateDesk(principal, opts.stateDir);
      const user = parseProfile(readFileSync(opts.profilePath, "utf8")).user;
      // 학교에 등록된 학생 본인 키만 믿는다. 다른 사람 키로 서명한 위임장은 창구가 거절한다.
      counter = createCounter({
        trustedIssuers: [principal.iss],
        students: [{ iss: principal.iss, name: user, studentNo: "2025-31024 (가상)", program: "AI융합 석사과정 (가상)" }],
      });
    },
    get principal() {
      return need(principal, "principal");
    },
    get desk() {
      return need(desk, "desk");
    },
    get counter() {
      return need(counter, "counter");
    },
  };
  return ctx;
}
