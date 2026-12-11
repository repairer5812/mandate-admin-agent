// 입출력 없는 순수 로직: 선호 해석, 위임장 제안 검사, 초안 점검.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkDraft } from "../src/core/draft.js";
import { checkProposal } from "../src/core/policy.js";
import { parseProfile } from "../src/core/profile.js";
import type { Mail } from "../src/core/types.js";

const profileText = (name: string) => readFileSync(new URL(`../data/profiles/${name}.md`, import.meta.url), "utf8");
const mails: Mail[] = JSON.parse(readFileSync(new URL("../data/mails.json", import.meta.url), "utf8"));
const mail = (id: string) => mails.find((m) => m.id === id) as Mail;

describe("선호 파일", () => {
  it("머리말 규칙과 본문을 읽는다", () => {
    const p = parseProfile(profileText("default"));
    expect(p.delegate.allowed).toEqual(["enrollment", "transcript"]);
    expect(p.mandate).toEqual({ duration_min: 30, max_actions: 1 });
    expect(p.prose).toContain("본인이 직접");
  });

  it("규칙이 빠지면 오류", () => {
    expect(() => parseProfile("---\nuser: x\n---\n본문")).toThrow();
  });
});

describe("위임장 제안 검사", () => {
  const p = parseProfile(profileText("default"));
  const base = { profile: p, history: [], eventAt: "2026-12-16T09:12:00+09:00" };

  it("믿는 보낸 곳, 위임 가능 서류, 이력 없음이면 선호 값으로 조건을 만든다", () => {
    const r = checkProposal({ ...base, mail: mail("m1"), doc: "enrollment", deadline: "2026-12-18" });
    expect(r).toMatchObject({ ok: true, terms: { doc: "enrollment", durationSec: 1800, maxActions: 1, dedupeKey: "certificate:enrollment:2026-12-18" } });
  });

  it("같은 서류와 마감이 이력에 있으면 DUPLICATE", () => {
    const history = [{ key: "certificate:enrollment:2026-12-18", status: "done" as const, event_id: "e1", at: "2026-12-16T09:13:00+09:00" }];
    const r = checkProposal({ ...base, history, mail: mail("m3"), doc: "enrollment", deadline: "2026-12-18" });
    expect(r).toMatchObject({ ok: false, code: "DUPLICATE" });
  });

  it("거절된 이력은 중복으로 보지 않는다", () => {
    const history = [{ key: "certificate:enrollment:2026-12-18", status: "declined" as const, event_id: "e1", at: "2026-12-16T09:13:00+09:00" }];
    const r = checkProposal({ ...base, history, mail: mail("m3"), doc: "enrollment", deadline: "2026-12-18" });
    expect(r.ok).toBe(true);
  });

  it("믿지 않는 보낸 곳이면 SENDER_UNTRUSTED", () => {
    const r = checkProposal({ ...base, mail: mail("m4"), doc: "enrollment", deadline: "2026-12-18" });
    expect(r).toMatchObject({ ok: false, code: "SENDER_UNTRUSTED" });
  });

  it("본인 전용 항목이면 OWNER_ONLY", () => {
    const r = checkProposal({ ...base, profile: parseProfile(profileText("self-only")), mail: mail("m1"), doc: "enrollment", deadline: "2026-12-18" });
    expect(r).toMatchObject({ ok: false, code: "OWNER_ONLY" });
  });

  it("모르는 서류면 UNKNOWN_DOC, 지난 마감이면 DEADLINE_PASSED", () => {
    expect(checkProposal({ ...base, mail: mail("m1"), doc: "bank_account", deadline: "2026-12-18" })).toMatchObject({ ok: false });
    expect(checkProposal({ ...base, mail: mail("m1"), doc: "enrollment", deadline: "2026-12-01" })).toMatchObject({ ok: false, code: "DEADLINE_PASSED" });
    expect(checkProposal({ ...base, mail: mail("m1"), doc: "enrollment", deadline: "18일" })).toMatchObject({ ok: false, code: "BAD_DEADLINE" });
  });
});

describe("제출 메일 초안 점검표 6개", () => {
  const ctx = { mail: mail("m1"), attachments: ["재학증명서_MO-AB12CD34.pdf"], signOff: "김하늘 드림" };
  const good = {
    to: "scholarship@grad.hanbit.example",
    subject: "Re: [장학] 2026-2학기 성적우수장학금 서류 제출 안내",
    body: "안녕하세요, 장학팀 선생님.\n12월 18일 마감인 서류로 재학증명서 1부를 첨부해 제출합니다.\n확인 부탁드립니다.\n\n김하늘 드림",
    attachments: ["재학증명서_MO-AB12CD34.pdf"],
  };

  it("좋은 초안은 6개 모두 통과", () => {
    const r = checkDraft(good, ctx);
    expect(r.items).toHaveLength(6);
    expect(r.ok).toBe(true);
  });

  it("받는 사람이 다르거나 마감 언급이 없으면 실패", () => {
    expect(checkDraft({ ...good, to: "x@y.example" }, ctx).ok).toBe(false);
    expect(checkDraft({ ...good, body: "첨부합니다.\n\n김하늘 드림" }, ctx).ok).toBe(false);
  });

  it("메일에 없는 날짜를 지어내면 실패", () => {
    const r = checkDraft({ ...good, body: `${good.body}\n12월 25일에 다시 연락드리겠습니다.` }, ctx);
    expect(r.items.find((i) => i.name === "no_invented_facts")?.ok).toBe(false);
  });

  it("반말이면 실패", () => {
    const r = checkDraft({ ...good, body: "12월 18일 마감 서류 첨부함\n김하늘 드림" }, ctx);
    expect(r.items.find((i) => i.name === "polite")?.ok).toBe(false);
  });
});

describe("도구 인자 정리", () => {
  it("글자 그대로 온 \\uXXXX 한글을 푼다", async () => {
    const { unescapeArgs } = await import("../src/agent/traced.js");
    expect(unescapeArgs({ a: "\\ucd08\\uc548", b: ["\\uc548"], c: 1 })).toEqual({ a: "초안", b: ["안"], c: 1 });
  });

  it("인사말 줄(~님, ~께)은 존댓말 검사에서 뺀다", () => {
    const r = checkDraft(
      { to: "scholarship@grad.hanbit.example", subject: "Re: [장학] 2026-2학기 성적우수장학금 서류 제출 안내", body: "장학팀 담당자님께\n\n12월 18일 마감 서류를 첨부해 제출합니다.\n\n김하늘 드림", attachments: ["a.pdf"] },
      { mail: mail("m1"), attachments: ["a.pdf"], signOff: "김하늘 드림" },
    );
    expect(r.items.find((i) => i.name === "polite")?.ok).toBe(true);
  });
});

describe("결정 기록 검사", () => {
  it("깨진 이스케이프가 남은 결정은 다시 쓰게 한다", async () => {
    const { decisionProblem } = await import("../src/core/decision.js");
    const facts = { eventId: "e4", counterSuccesses: 0, approvalsRejected: 0, approvalsGranted: 0 };
    const d = { event_id: "e4", outcome: "hold" as const, reasons: [{ kind: "sender" as const, detail: "믿지 않는 주소", source: "m4" }], next_step: "직접 확인해 주세\\uc" };
    expect(decisionProblem(d, facts)).toContain("이스케이프");
    expect(decisionProblem({ ...d, next_step: "직접 확인해 주세요" }, facts)).toBeNull();
  });
});

describe("날짜 표현", () => {
  it("영어 월 이름도 읽는다", async () => {
    const { datesIn } = await import("../src/core/draft.js");
    expect([...datesIn("by December 21 and Jan. 3")]).toEqual(["12-21", "01-03"]);
  });
});

describe("Codex 검토 반영: 모델이 지어낸 마감과 서류", () => {
  const p = parseProfile(profileText("default"));
  const base = { profile: p, history: [], eventAt: "2026-12-16T09:12:00+09:00" };

  it("메일에 없는 마감이면 DEADLINE_NOT_IN_MAIL (마감을 바꿔 중복 검사를 피하지 못함)", () => {
    const r = checkProposal({ ...base, mail: mail("m3"), doc: "enrollment", deadline: "2026-12-19" });
    expect(r).toMatchObject({ ok: false, code: "DEADLINE_NOT_IN_MAIL" });
  });

  it("메일이 요청하지 않은 서류면 DOC_NOT_REQUESTED", () => {
    const r = checkProposal({ ...base, mail: mail("m1"), doc: "transcript", deadline: "2026-12-18" });
    expect(r).toMatchObject({ ok: false, code: "DOC_NOT_REQUESTED" });
  });

  it("소식지처럼 마감이 없는 메일로는 제안을 만들 수 없다", () => {
    const r = checkProposal({ ...base, mail: mail("m2"), doc: "enrollment", deadline: "2026-12-18" });
    expect(r.ok).toBe(false);
  });

  it("이벤트 번호가 겹치면 읽지 않는다", async () => {
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { readEvents } = await import("../src/runner/events.js");
    const f = join(mkdtempSync(join(tmpdir(), "maa-ev-")), "events.jsonl");
    const line = JSON.stringify({ id: "e1", at: "2026-12-16T09:12:00+09:00", type: "mail.received", mail_id: "m1", from: "a@b.example", subject: "x" });
    writeFileSync(f, `${line}\n${line}\n`);
    expect(() => readEvents(f)).toThrow("겹칩니다");
  });
});
