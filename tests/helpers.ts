import { mkdtempSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AIMessage } from "@langchain/core/messages";
import { ScriptedModel, type ScriptStep } from "../src/agent/scripted-model.js";
import { createContext, type RunContext } from "../src/runner/context.js";
import type { Approver } from "../src/runner/approver.js";

export const ROOT = new URL("..", import.meta.url).pathname;

/** 상업 시나리오(모의 한빛마트). 데이터는 저장소의 data/commerce/를 복사해 쓴다. */
export function freshCommerce(profile = "default", approver: Approver = approveAll()): RunContext {
  const dir = mkdtempSync(join(tmpdir(), "maa-shop-"));
  cpSync(join(ROOT, "data", "commerce"), join(dir, "data"), { recursive: true });
  return createContext({
    scenario: "commerce",
    dataDir: join(dir, "data"),
    stateDir: join(dir, "state"),
    outDir: join(dir, "out"),
    profilePath: join(dir, "data", "profiles", `${profile}.md`),
    approver,
  });
}

/** 상업 도움 장면(n1 생수 재주문)을 끝까지 처리하는 대본. */
export function orderScript(): ScriptStep[] {
  return [
    call("read_mail", { mail_id: "n1" }),
    call("read_profile", {}),
    call("read_ledger", {}),
    call("read_history", {}),
    call("read_quote", { sku: "W-2L-12", qty: 1 }),
    call("propose_order", { event_id: "s1", sku: "W-2L-12", qty: 1, purpose: "정기구매 생수 재주문" }),
    call("issue_mandate", { proposal_id: "P-s1-1" }),
    call("submit_order", { mandate_id: "M-s1-1" }),
    call("record_decision", {
      event_id: "s1",
      outcome: "act",
      next_step: "",
      reasons: [
        { kind: "profile", detail: "생수는 맡겨도 되는 식품이고 한도 안입니다.", source: "선호 파일" },
        { kind: "counter", detail: "상점이 9,900원 주문을 받았습니다.", source: "창구" },
      ],
    }),
    say("주문했습니다."),
  ];
}

/** 테스트마다 빈 상태 폴더와 결과 폴더를 새로 만든다. 데이터는 저장소의 data/를 복사해 쓴다. */
export function freshContext(profile = "default", approver: Approver = approveAll()): RunContext {
  const dir = mkdtempSync(join(tmpdir(), "maa-test-"));
  cpSync(join(ROOT, "data"), join(dir, "data"), { recursive: true });
  return createContext({
    dataDir: join(dir, "data"),
    stateDir: join(dir, "state"),
    outDir: join(dir, "out"),
    profilePath: join(dir, "data", "profiles", `${profile}.md`),
    approver,
  });
}

export function approveAll(): Approver {
  return async () => ({ approve: true, by: "test" });
}

export function rejectAll(): Approver {
  return async () => ({ approve: false, by: "test", note: "지금은 직접 하겠습니다" });
}

let n = 0;
export function call(name: string, args: Record<string, unknown>): AIMessage {
  n += 1;
  return new AIMessage({ content: "", tool_calls: [{ id: `call_${n}`, name, args, type: "tool_call" }] });
}

export function say(text: string): AIMessage {
  return new AIMessage(text);
}

export function scripted(steps: ScriptStep[]): ScriptedModel {
  return new ScriptedModel(steps);
}

/** 도움 장면(m1)을 끝까지 처리하는 대본. 제안 번호는 결정적이라 미리 알 수 있다. */
export function actScript(): ScriptStep[] {
  return [
    call("read_mail", { mail_id: "m1" }),
    call("read_profile", {}),
    call("read_calendar", { from: "2026-12-16", to: "2026-12-20" }),
    call("read_history", {}),
    call("propose_mandate", { event_id: "e1", doc: "enrollment", deadline: "2026-12-18", purpose: "성적우수장학금 서류 제출" }),
    call("issue_mandate", { proposal_id: "P-e1-1" }),
    call("submit_to_counter", { mandate_id: "M-e1-1" }),
    call("write_draft", {
      event_id: "e1",
      to: "scholarship@grad.hanbit.example",
      subject: "Re: [장학] 2026-2학기 성적우수장학금 서류 제출 안내",
      body: "안녕하세요, 장학팀 선생님.\n12월 18일 마감인 성적우수장학금 서류로 재학증명서 1부를 첨부해 제출합니다.\n확인 부탁드립니다.\n\n김하늘 드림",
    }),
    call("record_decision", {
      event_id: "e1",
      outcome: "act",
      reasons: [
        { kind: "deadline", detail: "메일과 일정 모두 12월 18일 18:00 마감", source: "m1, calendar" },
        { kind: "profile", detail: "재학증명서는 위임 가능 서류", source: "profile" },
      ],
      next_step: "제출 메일 초안을 확인하고 보내기",
    }),
    say("처리했습니다."),
  ];
}
