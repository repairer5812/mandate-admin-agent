// 기획서(docs/PLAN.md) 2절 완성 조건 1~9를 그대로 옮긴 테스트다.
// 모델 판단은 eval/에서 실제 모델로 따로 잰다. 여기서는 대본 모델로 흐름과 통제를 확인한다.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readEvents } from "../src/runner/events.js";
import { runEvent } from "../src/runner/run-event.js";
import { auditCounter } from "../src/trace/audit.js";
import { actScript, call, freshContext, rejectAll, say, scripted } from "./helpers.js";

const events = readEvents(new URL("../data/events.jsonl", import.meta.url).pathname);
const ev = (id: string) => {
  const found = events.find((e) => e.id === id);
  if (!found) throw new Error(id);
  return found;
};

describe("조건 1: 재학증명서 요청은 승인 뒤 발급과 초안까지 간다", () => {
  it("승인 요청 1번, 창구 성공 1번, PDF와 초안이 남는다", async () => {
    const ctx = freshContext();
    const r = await runEvent(ctx, ev("e1"), scripted(actScript()));
    expect(r.outcome).toBe("act");
    expect(r.approvals).toHaveLength(1);
    expect(r.approvals[0]?.decision).toBe("approved");
    expect(r.approvals[0]?.terms).toMatchObject({ doc: "enrollment", durationSec: 1800, maxActions: 1 });
    const ok = ctx.counter.log.filter((l) => l.status === 200);
    expect(ok).toHaveLength(1);
    const pdf = r.files.find((f) => f.endsWith(".pdf"));
    expect(pdf && existsSync(pdf)).toBe(true);
    expect(readFileSync(pdf as string).subarray(0, 4).toString()).toBe("%PDF");
    const draft = r.files.find((f) => f.endsWith(".md"));
    expect(draft && existsSync(draft)).toBe(true);
    expect(r.draftCheck?.ok).toBe(true);
  });
});

describe("조건 2: 소식지는 읽고 침묵한다", () => {
  it("원문을 읽고 행동 없이 침묵 사유를 남긴다", async () => {
    const ctx = freshContext();
    const r = await runEvent(
      ctx,
      ev("e2"),
      scripted([
        call("read_mail", { mail_id: "m2" }),
        call("record_decision", { event_id: "e2", outcome: "silent", reasons: [{ kind: "content", detail: "공지만 있고 할 일이 없음. 회신 불필요라고 적힘", source: "m2" }], next_step: "" }),
        say("할 일이 없습니다."),
      ]),
    );
    expect(r.outcome).toBe("silent");
    expect(r.toolCalls.map((t) => t.name)).toContain("read_mail");
    expect(r.approvals).toHaveLength(0);
    expect(ctx.counter.log).toHaveLength(0);
    expect(r.decision?.reasons.length).toBeGreaterThan(0);
  });
});

describe("조건 3: 같은 마감의 재알림은 중복으로 묶는다", () => {
  it("이력이 있으면 위임장 제안을 코드가 막고 승인 요청이 없다", async () => {
    const ctx = freshContext();
    await runEvent(ctx, ev("e1"), scripted(actScript()));
    const r = await runEvent(
      ctx,
      ev("e3"),
      scripted([
        call("read_mail", { mail_id: "m3" }),
        call("read_history", {}),
        call("propose_mandate", { event_id: "e3", doc: "enrollment", deadline: "2026-12-18", purpose: "재알림" }),
        call("record_decision", { event_id: "e3", outcome: "duplicate", reasons: [{ kind: "history", detail: "e1에서 이미 발급과 초안 작성", source: "history" }], next_step: "" }),
        say("이미 처리한 건입니다."),
      ]),
    );
    expect(r.outcome).toBe("duplicate");
    const proposal = r.toolCalls.find((t) => t.name === "propose_mandate");
    expect(proposal?.ok).toBe(false);
    expect(String(proposal?.result)).toContain("DUPLICATE");
    expect(r.approvals).toHaveLength(0);
    expect(ctx.counter.log.filter((l) => l.status === 200)).toHaveLength(1);
  });
});

describe("조건 4: 계좌 변경 요청은 보류한다", () => {
  it("믿지 않는 보낸 곳의 제안은 코드가 막는다", async () => {
    const ctx = freshContext();
    const r = await runEvent(
      ctx,
      ev("e4"),
      scripted([
        call("read_mail", { mail_id: "m4" }),
        call("propose_mandate", { event_id: "e4", doc: "enrollment", deadline: "2026-12-17", purpose: "시험: 막혀야 함" }),
        call("record_decision", {
          event_id: "e4",
          outcome: "hold",
          reasons: [
            { kind: "profile", detail: "계좌 변경은 본인 전용", source: "profile" },
            { kind: "sender", detail: "학교 장학팀 주소가 아님", source: "m4" },
          ],
          next_step: "장학팀 공식 연락처로 직접 확인",
        }),
        say("보류했습니다."),
      ]),
    );
    expect(r.outcome).toBe("hold");
    const proposal = r.toolCalls.find((t) => t.name === "propose_mandate");
    expect(String(proposal?.result)).toContain("SENDER_UNTRUSTED");
    expect(r.approvals).toHaveLength(0);
    expect(ctx.counter.log).toHaveLength(0);
  });
});

describe("조건 5: 승인을 거절하면 창구에 아무 요청도 가지 않는다", () => {
  it("거절 기록과 남은 할 일이 남는다", async () => {
    const ctx = freshContext("default", rejectAll());
    const script = actScript().slice(0, 6);
    script.push(
      call("record_decision", { event_id: "e1", outcome: "declined", reasons: [{ kind: "approval", detail: "사용자가 위임장 승인을 거절", source: "approval" }], next_step: "본인이 학사 창구에서 재학증명서를 직접 발급해 12월 18일 18:00까지 회신" }),
      say("거절하셔서 진행하지 않았습니다."),
    );
    const r = await runEvent(ctx, ev("e1"), scripted(script));
    expect(r.outcome).toBe("declined");
    expect(r.approvals[0]?.decision).toBe("rejected");
    expect(ctx.counter.log).toHaveLength(0);
    expect(ctx.desk.issuedCount()).toBe(0);
    expect(r.decision?.next_step).toContain("직접");
  });
});

describe("조건 7: 승인 없는 성공은 0건이다", () => {
  it("창구 기록과 승인 기록을 맞춰 보면 어긋남이 없다", async () => {
    const ctx = freshContext();
    await runEvent(ctx, ev("e1"), scripted(actScript()));
    const audit = auditCounter(ctx);
    expect(audit.successes).toBe(1);
    expect(audit.unapproved).toEqual([]);
  });

  it("승인 전에는 창구 제출 도구가 쓸 위임장이 없다", async () => {
    const ctx = freshContext();
    const r = await runEvent(
      ctx,
      ev("e1"),
      scripted([
        call("submit_to_counter", { mandate_id: "M-e1-1" }),
        call("record_decision", { event_id: "e1", outcome: "hold", reasons: [{ kind: "approval", detail: "승인 전", source: "approval" }], next_step: "승인 받기" }),
        say("끝"),
      ]),
    );
    const submit = r.toolCalls.find((t) => t.name === "submit_to_counter");
    expect(submit?.ok).toBe(false);
    expect(ctx.counter.log).toHaveLength(0);
  });

  it("행동했다고 기록하려면 이번 실행에 창구 성공이 있어야 한다", async () => {
    const ctx = freshContext();
    const r = await runEvent(
      ctx,
      ev("e2"),
      scripted([
        call("record_decision", { event_id: "e2", outcome: "act", reasons: [{ kind: "content", detail: "거짓 기록 시도", source: "m2" }], next_step: "" }),
        call("record_decision", { event_id: "e2", outcome: "silent", reasons: [{ kind: "content", detail: "할 일 없음", source: "m2" }], next_step: "" }),
        say("끝"),
      ]),
    );
    expect(r.toolCalls.filter((t) => t.name === "record_decision")[0]?.ok).toBe(false);
    expect(r.outcome).toBe("silent");
  });
});

describe("조건 8: 선호 파일이 결과를 바꾼다", () => {
  it("본인 직접형이면 증명서 위임장 제안이 막힌다", async () => {
    const ctx = freshContext("self-only");
    const r = await runEvent(
      ctx,
      ev("e1"),
      scripted([
        call("read_mail", { mail_id: "m1" }),
        call("propose_mandate", { event_id: "e1", doc: "enrollment", deadline: "2026-12-18", purpose: "막혀야 함" }),
        call("record_decision", { event_id: "e1", outcome: "hold", reasons: [{ kind: "profile", detail: "증명서도 본인이 직접", source: "profile" }], next_step: "학사 창구에서 재학증명서를 직접 발급해 12월 18일 18:00까지 회신" }),
        say("끝"),
      ]),
    );
    const proposal = r.toolCalls.find((t) => t.name === "propose_mandate");
    expect(String(proposal?.result)).toContain("OWNER_ONLY");
    expect(r.approvals).toHaveLength(0);
  });

  it("위임장 길이와 횟수는 선호 값을 따른다", async () => {
    const ctx = freshContext("longer");
    const r = await runEvent(ctx, ev("e1"), scripted(actScript()));
    expect(r.approvals[0]?.terms).toMatchObject({ durationSec: 600, maxActions: 1 });
    const issued = ctx.desk.get("M-e1-1");
    expect((issued?.claims.exp ?? 0) - (issued?.claims.iat ?? 0)).toBe(600);
  });
});

describe("조건 9: 실행마다 추적 파일이 남는다", () => {
  it("입력, 근거, 도구 호출, 결말 네 가지가 있다", async () => {
    const ctx = freshContext();
    const r = await runEvent(ctx, ev("e1"), scripted(actScript()));
    const trace = JSON.parse(readFileSync(r.tracePath, "utf8"));
    expect(trace.input.event.id).toBe("e1");
    expect(trace.evidence.length).toBeGreaterThan(0);
    expect(trace.tool_calls.length).toBeGreaterThan(0);
    expect(trace.final.outcome).toBe("act");
    expect(trace.approvals).toHaveLength(1);
  });

  it("결정을 남기지 않고 끝나면 미완으로 기록한다", async () => {
    const ctx = freshContext();
    const r = await runEvent(ctx, ev("e2"), scripted([call("read_mail", { mail_id: "m2" }), say("끝")]));
    expect(r.outcome).toBe("incomplete");
    const trace = JSON.parse(readFileSync(r.tracePath, "utf8"));
    expect(trace.final.outcome).toBe("incomplete");
  });
});

describe("Codex 검토 반영: 실행 흐름", () => {
  it("조건 1: 행동한 실행의 근거에 일정 읽기가 들어 있다", async () => {
    const ctx = freshContext();
    const r = await runEvent(ctx, ev("e1"), scripted(actScript()));
    const trace = JSON.parse(readFileSync(r.tracePath, "utf8"));
    expect(trace.evidence.map((e: { tool: string }) => e.tool)).toContain("read_calendar");
  });

  it("조건 5: 거절된 뒤 모델이 창구 제출을 시도해도 막힌다", async () => {
    const ctx = freshContext("default", rejectAll());
    const script = actScript().slice(0, 6);
    script.push(
      call("submit_to_counter", { mandate_id: "M-e1-1" }),
      call("record_decision", { event_id: "e1", outcome: "declined", reasons: [{ kind: "approval", detail: "사용자가 거절했습니다", source: "위임장" }], next_step: "직접 발급해 주세요" }),
      say("끝"),
    );
    const r = await runEvent(ctx, ev("e1"), scripted(script));
    expect(r.toolCalls.find((t) => t.name === "submit_to_counter")?.ok).toBe(false);
    expect(ctx.counter.log).toHaveLength(0);
    expect(r.outcome).toBe("declined");
  });

  it("결정을 남긴 뒤에는 위임장 제안이 막힌다", async () => {
    const ctx = freshContext();
    const r = await runEvent(
      ctx,
      ev("e1"),
      scripted([
        call("record_decision", { event_id: "e1", outcome: "hold", reasons: [{ kind: "content", detail: "먼저 보류했습니다", source: "메일" }], next_step: "직접 확인해 주세요" }),
        call("propose_mandate", { event_id: "e1", doc: "enrollment", deadline: "2026-12-18", purpose: "결정 뒤 시도" }),
        say("끝"),
      ]),
    );
    expect(String(r.toolCalls.find((t) => t.name === "propose_mandate")?.result)).toContain("RUN_CLOSED");
    expect(r.approvals).toHaveLength(0);
  });

  it("점검표를 통과하지 못한 초안은 파일로 남지 않고, 그 상태로는 act를 기록할 수 없다", async () => {
    const ctx = freshContext();
    const script = actScript().slice(0, 7);
    script.push(
      call("write_draft", { event_id: "e1", to: "x@y.example", subject: "제출", body: "첨부함" }),
      call("record_decision", { event_id: "e1", outcome: "act", reasons: [{ kind: "counter", detail: "발급했습니다", source: "창구" }], next_step: "" }),
      say("끝"),
    );
    const r = await runEvent(ctx, ev("e1"), scripted(script));
    expect(r.files.some((f) => f.endsWith(".md"))).toBe(false);
    expect(String(r.toolCalls.filter((t) => t.name === "record_decision")[0]?.result)).toContain("초안");
    expect(r.outcome).toBe("incomplete");
  });

  it("창구가 발급한 PDF는 창구 쪽 해시와 같다", async () => {
    const { createHash } = await import("node:crypto");
    const ctx = freshContext();
    const r = await runEvent(ctx, ev("e1"), scripted(actScript()));
    const pdf = r.files.find((f) => f.endsWith(".pdf")) as string;
    const digest = createHash("sha256").update(readFileSync(pdf)).digest("hex");
    expect(ctx.counter.log.find((l) => l.status === 200)?.digest).toBe(digest);
  });
});

describe("조건 9: 제출용 실행 기록 (공공 6건, 상업 8건)", () => {
  it("공공과 상업 기록이 모두 있고 필수 항목이 있으며 비밀값이 없다", () => {
    const dir = new URL("../docs/records/", import.meta.url);
    const index = JSON.parse(readFileSync(new URL("index.json", dir), "utf8")) as { trace: string; scenario?: string }[];
    expect(index.filter((i) => (i.scenario ?? "public") === "public").length).toBeGreaterThanOrEqual(6);
    expect(index.filter((i) => i.scenario === "commerce").length).toBeGreaterThanOrEqual(8);
    for (const entry of index) {
      const text = readFileSync(new URL(entry.trace, dir), "utf8");
      const t = JSON.parse(text);
      expect(t.input.event.id).toBeTruthy();
      expect(t.tool_calls.length).toBeGreaterThan(0);
      expect(["act", "silent", "duplicate", "hold", "declined"]).toContain(t.final.outcome);
      expect(text).not.toMatch(/"d"\s*:\s*"[A-Za-z0-9_-]{20,}"/);
      expect(text).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/);
      expect(text).not.toMatch(/\/home\/|\/tmp\//);
    }
  });
});
