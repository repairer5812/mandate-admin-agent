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

/** 사람이 승인할 위임장 조건. 선호 파일 값에서만 만든다. */
export interface MandateTerms {
  doc: DocType;
  docTitle: string;
  audience: string;
  durationSec: number;
  maxActions: number;
  deadline: string;
  dedupeKey: string;
  purpose: string;
}
