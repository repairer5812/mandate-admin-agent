// 실행에 필요한 자료와 상태를 한곳에 모은다. 경로만 바꾸면 테스트와 평가가 서로 섞이지 않는다.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MandateDesk } from "../approval/desk.js";
import { loadOrCreatePrincipal, type Principal } from "../approval/keys.js";
import { type Counter, createCounter } from "../counter/app.js";
import { parseProfile } from "../core/profile.js";
import type { CalendarEntry, Mail, Profile, Scenario } from "../core/types.js";
import { type CatalogItem, createShop, type Shop } from "../shop/app.js";
import { HistoryStore } from "../store/history.js";
import { LedgerStore } from "../store/ledger.js";
import type { Approver } from "./approver.js";

export interface ContextOptions {
  /** public: 학사 서류(공공 모델), commerce: 쇼핑 주문(상업 모델). */
  scenario?: Scenario;
  dataDir: string;
  stateDir: string;
  outDir: string;
  profilePath: string;
  approver: Approver;
}

export interface RunContext {
  scenario: Scenario;
  paths: Omit<ContextOptions, "approver" | "scenario">;
  approver: Approver;
  history: HistoryStore;
  ledger: LedgerStore;
  mails(): Mail[];
  calendar(): CalendarEntry[];
  profileText(): string;
  profile(): Profile;
  init(): Promise<void>;
  readonly principal: Principal;
  readonly desk: MandateDesk;
  readonly counter: Counter;
  readonly shop: Shop;
}

export function createContext(opts: ContextOptions): RunContext {
  let principal: Principal | undefined;
  let desk: MandateDesk | undefined;
  let counter: Counter | undefined;
  let shop: Shop | undefined;
  const need = <T>(v: T | undefined, name: string): T => {
    if (v === undefined) throw new Error(`${name}: init()을 먼저 불러야 합니다`);
    return v;
  };
  const ctx: RunContext = {
    scenario: opts.scenario ?? "public",
    paths: { dataDir: opts.dataDir, stateDir: opts.stateDir, outDir: opts.outDir, profilePath: opts.profilePath },
    approver: opts.approver,
    history: new HistoryStore(join(opts.stateDir, "history.json")),
    ledger: new LedgerStore(join(opts.stateDir, "ledger.json"), join(opts.dataDir, "ledger.json")),
    mails: () => JSON.parse(readFileSync(join(opts.dataDir, "mails.json"), "utf8")) as Mail[],
    calendar: () => JSON.parse(readFileSync(join(opts.dataDir, "calendar.json"), "utf8")) as CalendarEntry[],
    profileText: () => readFileSync(opts.profilePath, "utf8"),
    profile: () => parseProfile(readFileSync(opts.profilePath, "utf8")),
    async init() {
      if (principal) return;
      principal = await loadOrCreatePrincipal(opts.stateDir);
      desk = new MandateDesk(principal, opts.stateDir);
      const profile = parseProfile(readFileSync(opts.profilePath, "utf8"));
      const user = profile.user;
      // 학교에 등록된 학생 본인 키만 믿는다. 다른 사람 키로 서명한 위임장은 창구가 거절한다.
      counter = createCounter({
        trustedIssuers: [principal.iss],
        students: [{ iss: principal.iss, name: user, studentNo: "2025-31024 (가상)", program: "AI융합 석사과정 (가상)" }],
      });
      // 상점은 시나리오와 상관없이 만든다. 상품 목록이 없으면 빈 상점이다.
      const catalogFile = join(opts.dataDir, "catalog.json");
      const catalog = existsSync(catalogFile) ? (JSON.parse(readFileSync(catalogFile, "utf8")) as CatalogItem[]) : [];
      shop = createShop({ trustedIssuers: [principal.iss], catalog, buyers: [{ iss: principal.iss, name: user, shipTo: profile.purchase?.ship_to ?? "-" }] });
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
    get shop() {
      return need(shop, "shop");
    },
  };
  return ctx;
}
