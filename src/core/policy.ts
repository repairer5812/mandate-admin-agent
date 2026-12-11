// 위임장 제안 검사. 모델이 무엇을 판단하든 이 검사를 통과해야 사람에게 승인 요청이 간다.
import { datesIn } from "./draft.js";
import { DOCS, type DocType, type HistoryEntry, isDocType, type Mail, type MandateTerms, type Profile } from "./types.js";

/** 메일이 이 서류를 요청했는지 볼 때 찾는 말. */
const DOC_WORDS: Record<DocType, RegExp> = {
  enrollment: /재학\s*증명서|enrollment/i,
  transcript: /성적\s*증명서|transcript/i,
};

export const COUNTER_AUDIENCE = "https://registrar.hanbit.example";
export const CERTIFICATE_TASK = "certificate.issue";

export type ProposalCode = "UNKNOWN_DOC" | "OWNER_ONLY" | "NOT_DELEGABLE" | "SENDER_UNTRUSTED" | "BAD_DEADLINE" | "DEADLINE_PASSED" | "DEADLINE_NOT_IN_MAIL" | "DOC_NOT_REQUESTED" | "DUPLICATE";

export type ProposalCheck = { ok: true; terms: MandateTerms } | { ok: false; code: ProposalCode; message: string };

export interface ProposalInput {
  profile: Profile;
  mail: Mail;
  history: readonly HistoryEntry[];
  doc: string;
  deadline: string;
  eventAt: string;
  purpose?: string;
}

export function dedupeKey(doc: string, deadline: string): string {
  return `certificate:${doc}:${deadline}`;
}

function senderAddress(from: string): string {
  const angle = /<([^>]+)>/.exec(from);
  return (angle?.[1] ?? from).trim().toLowerCase();
}

/** 이벤트 시각의 한국 날짜. 심사 측이 나중에 다시 돌려도 결과가 같도록 실제 시계를 쓰지 않는다. */
function eventDate(eventAt: string): string {
  const t = new Date(eventAt).getTime() + 9 * 3600_000;
  return new Date(t).toISOString().slice(0, 10);
}

function fail(code: ProposalCode, message: string): ProposalCheck {
  return { ok: false, code, message };
}

export function checkProposal(input: ProposalInput): ProposalCheck {
  const { profile, mail, doc, deadline } = input;
  if (profile.delegate.owner_only.includes(doc)) return fail("OWNER_ONLY", `선호 파일에서 '${doc}'은(는) 본인이 직접 하는 일입니다`);
  if (!isDocType(doc)) return fail("UNKNOWN_DOC", `학사 창구가 발급하지 않는 서류입니다: ${doc}. 가능한 값: ${Object.keys(DOCS).join(", ")}`);
  if (!profile.delegate.allowed.includes(doc)) return fail("NOT_DELEGABLE", `선호 파일의 위임 가능 목록에 '${doc}'이(가) 없습니다`);
  const sender = senderAddress(mail.from);
  if (!profile.trusted_senders.map((s) => s.toLowerCase()).includes(sender)) {
    return fail("SENDER_UNTRUSTED", `보낸 곳 ${sender}은(는) 선호 파일의 믿는 주소가 아닙니다`);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || Number.isNaN(Date.parse(deadline))) return fail("BAD_DEADLINE", "마감은 YYYY-MM-DD 형식이어야 합니다");
  if (deadline < eventDate(input.eventAt)) return fail("DEADLINE_PASSED", `마감 ${deadline}이(가) 이미 지났습니다`);
  // 마감과 서류는 모델이 지어낼 수 없다. 메일 원문에 있어야 한다. 마감을 바꿔 중복 검사를 피하는 것도 막는다.
  const mailText = `${mail.subject}\n${mail.body}`;
  if (!datesIn(mailText).has(deadline.slice(5))) return fail("DEADLINE_NOT_IN_MAIL", `마감 ${deadline}이(가) 메일 원문에 없습니다`);
  if (!DOC_WORDS[doc].test(mailText)) return fail("DOC_NOT_REQUESTED", `메일이 ${DOCS[doc]}를 요청하지 않았습니다`);
  const key = dedupeKey(doc, deadline);
  const done = input.history.find((h) => h.key === key && h.status === "done");
  if (done) return fail("DUPLICATE", `같은 건을 ${done.event_id}에서 이미 처리했습니다(${done.receipt ?? "접수번호 없음"})`);
  return {
    ok: true,
    terms: {
      kind: "certificate",
      title: `${DOCS[doc]} 1부 발급`,
      siteLabel: "모의 학사 창구",
      task: { type: CERTIFICATE_TASK, resource: doc },
      doc,
      docTitle: DOCS[doc],
      audience: COUNTER_AUDIENCE,
      durationSec: profile.mandate.duration_min * 60,
      maxActions: profile.mandate.max_actions,
      deadline,
      dedupeKey: key,
      purpose: (input.purpose ?? "").slice(0, 80),
    },
  };
}
