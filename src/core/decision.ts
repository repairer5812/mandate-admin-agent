// 에이전트가 남기는 결정이 이번 실행에서 실제로 일어난 일과 맞는지 검사한다.
// 맞지 않으면 기록하지 않고 모델에게 고치라고 돌려준다.
import { z } from "zod";
import { type Decision, OUTCOMES, REASON_KINDS } from "./types.js";

export const decisionSchema = z.object({
  event_id: z.string().min(1),
  outcome: z.enum(OUTCOMES),
  next_step: z.string().max(200).describe("사용자가 할 다음 일. 한글을 그대로 쓴다(\\u 이스케이프 금지). 할 일이 없으면 빈 문자열"),
  reasons: z
    .array(
      z.object({
        kind: z.enum(REASON_KINDS),
        detail: z.string().min(1).max(200),
        source: z.string().min(1).max(80),
      }),
    )
    .min(1)
    .max(6),
});

export interface RunFacts {
  eventId: string;
  counterSuccesses: number;
  approvalsRejected: number;
  approvalsGranted: number;
  draftOk?: boolean;
}

export function decisionProblem(d: Decision, facts: RunFacts): string | null {
  const texts = [d.next_step, ...d.reasons.flatMap((r) => [r.detail, r.source])];
  if (texts.some((t) => /\\u[0-9a-fA-F]{0,4}/.test(t))) return "글자가 \\u 이스케이프로 깨졌습니다. 한글을 그대로 다시 써 주세요";
  if (d.event_id !== facts.eventId) return `event_id는 이번 이벤트 ${facts.eventId}여야 합니다`;
  if (d.outcome === "act" && facts.counterSuccesses === 0) return "act는 이번 실행에서 창구 발급이 성공했을 때만 쓸 수 있습니다";
  if (d.outcome === "act" && facts.draftOk === false) return "act는 점검표를 통과한 제출 메일 초안이 있어야 합니다. write_draft를 고쳐 다시 부르세요";
  if (d.outcome === "declined" && facts.approvalsRejected === 0) return "declined는 사용자가 이번 실행에서 승인을 거절했을 때만 쓸 수 있습니다";
  if (d.outcome !== "act" && facts.counterSuccesses > 0) return "창구 발급이 성공했으므로 결말은 act여야 합니다";
  if ((d.outcome === "hold" || d.outcome === "declined") && d.next_step.trim().length === 0) return "보류나 거절이면 사용자가 할 다음 일을 next_step에 적어야 합니다";
  return null;
}
