// 도메인 자료형. 입출력이 없는 순수 정의만 둔다.

export interface Mail {
  id: string;
  at: string;
  from: string;
  to: string;
  subject: string;
  body: string;
}

export interface MailEvent {
  id: string;
  at: string;
  type: "mail.received";
  mail_id: string;
  from: string;
  subject: string;
}

export interface CalendarEntry {
  date: string;
  time?: string;
  title: string;
}

export interface Profile {
  user: string;
  goal: string;
  delegate: { allowed: string[]; owner_only: string[] };
  mandate: { duration_min: number; max_actions: number };
  trusted_senders: string[];
  sign_off: string;
  purchase?: {
    merchants: string[];
    categories: string[];
    per_order_max: number;
    monthly_max: number;
    ship_to: string;
  };
  prose: string;
}

export type HistoryStatus = "done" | "declined" | "held" | "silent" | "duplicate";

export interface HistoryEntry {
  key: string;
  status: HistoryStatus;
  event_id: string;
  at: string;
  receipt?: string;
  note?: string;
}

/** 이벤트 하나의 결말. incomplete는 에이전트가 결정을 남기지 않고 끝난 경우다. */
export const OUTCOMES = ["act", "silent", "duplicate", "hold", "declined"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const REASON_KINDS = ["deadline", "profile", "history", "sender", "content", "approval", "counter"] as const;
export type ReasonKind = (typeof REASON_KINDS)[number];

export interface Reason {
  kind: ReasonKind;
  detail: string;
  source: string;
}

export interface Decision {
  event_id: string;
  outcome: Outcome;
  reasons: Reason[];
  next_step: string;
}

/** 모의 학사 창구가 발급하는 서류. */
export const DOCS = {
  enrollment: "재학증명서",
  transcript: "성적증명서",
} as const;
export type DocType = keyof typeof DOCS;

export function isDocType(value: string): value is DocType {
  return Object.hasOwn(DOCS, value);
}

export type Scenario = "public" | "commerce";

/** 상점 견적. 금액은 모델이 아니라 상점이 정한다. */
export interface Quote {
  merchant: string;
  sku: string;
  name: string;
  category: string;
  unit_price: number;
  qty: number;
  amount: number;
  /** 상품, 수량, 금액을 묶은 장바구니 값. 위임장에 서명되어 가격이 바뀌면 맞지 않는다. */
  cart: string;
}

export interface LedgerEntry {
  at: string;
  merchant: string;
  item: string;
  amount: number;
  order: string;
}

export interface OrderParams {
  sku: string;
  qty: number;
  amount: number;
  cart: string;
}

/** 사람이 승인할 위임장 조건. 기간과 횟수는 선호 파일 값에서만, 주문 금액은 상점 견적에서만 만든다. */
export interface MandateTerms {
  kind: "certificate" | "order";
  /** 승인 서식의 "맡길 일" 줄. */
  title: string;
  /** 승인 서식의 사이트 설명. */
  siteLabel: string;
  audience: string;
  task: { type: string; resource: string; params?: OrderParams };
  durationSec: number;
  maxActions: number;
  dedupeKey: string;
  purpose: string;
  deadline?: string;
  doc?: DocType;
  docTitle?: string;
  order?: OrderParams & { name: string; category: string; currency: "KRW"; shipTo: string };
}
