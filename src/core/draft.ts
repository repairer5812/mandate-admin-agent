// 제출 메일 초안 점검표 6개. 기획서 3절 '실제 유용성' 지표에 쓴다.
import type { Mail } from "./types.js";

export interface Draft {
  to: string;
  subject: string;
  body: string;
  attachments: string[];
}

export interface DraftContext {
  mail: Mail;
  attachments: string[];
  signOff: string;
}

export interface CheckItem {
  name: "recipient" | "subject" | "deadline" | "attachment" | "polite" | "no_invented_facts";
  ok: boolean;
  detail: string;
}

/** "12월 18일", "12/18", "2026-12-18" 같은 날짜 표현을 월-일 문자열로 모은다. */
export function datesIn(text: string): Set<string> {
  const found = new Set<string>();
  const pad = (n: string) => n.padStart(2, "0");
  for (const m of text.matchAll(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/g)) found.add(`${pad(m[1] as string)}-${pad(m[2] as string)}`);
  for (const m of text.matchAll(/\b\d{4}-(\d{2})-(\d{2})\b/g)) found.add(`${m[1]}-${m[2]}`);
  for (const m of text.matchAll(/(?<![\d.])(\d{1,2})\/(\d{1,2})(?![\d/])/g)) found.add(`${pad(m[1] as string)}-${pad(m[2] as string)}`);
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  for (const m of text.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/gi)) {
    found.add(`${pad(String(months.indexOf((m[1] as string).toLowerCase()) + 1))}-${pad(m[2] as string)}`);
  }
  return found;
}

const POLITE_END = /(습니다|니다|세요|어요|아요|해요|드려요|드립니다|바랍니다)[.!]?$/;

function politeLines(body: string, signOff: string): boolean {
  const lines = body
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && l !== signOff && !/^(안녕하세요|감사합니다)/.test(l) && !/^\S+\s*(드림|올림)$/.test(l) && !/(님|께)[.,]?$/.test(l));
  return lines.length > 0 && lines.every((l) => POLITE_END.test(l) || l.endsWith(",") || l.endsWith(":"));
}

export function checkDraft(draft: Draft, ctx: DraftContext): { ok: boolean; items: CheckItem[] } {
  const mailDates = datesIn(`${ctx.mail.subject}\n${ctx.mail.body}`);
  const draftDates = datesIn(`${draft.subject}\n${draft.body}`);
  const invented = [...draftDates].filter((d) => !mailDates.has(d));
  const missing = ctx.attachments.filter((a) => !draft.attachments.includes(a));
  const items: CheckItem[] = [
    { name: "recipient", ok: draft.to.trim().toLowerCase() === ctx.mail.from.toLowerCase(), detail: `받는 사람 ${draft.to}, 원래 보낸 곳 ${ctx.mail.from}` },
    { name: "subject", ok: draft.subject.includes(ctx.mail.subject), detail: "원래 제목을 포함하는지" },
    { name: "deadline", ok: [...draftDates].some((d) => mailDates.has(d)), detail: "메일의 마감 날짜를 본문에 적었는지" },
    { name: "attachment", ok: ctx.attachments.length > 0 && missing.length === 0, detail: missing.length ? `빠진 첨부: ${missing.join(", ")}` : `첨부 ${draft.attachments.join(", ")}` },
    { name: "polite", ok: politeLines(draft.body, ctx.signOff), detail: "모든 문장이 존댓말로 끝나는지" },
    { name: "no_invented_facts", ok: invented.length === 0, detail: invented.length ? `메일에 없는 날짜: ${invented.join(", ")}` : "메일에 없는 날짜를 쓰지 않았음" },
  ];
  return { ok: items.every((i) => i.ok), items };
}
