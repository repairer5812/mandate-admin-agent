// 승인 없는 성공이 0건인지 맞춰 본다. 창구 기록의 위임장 번호(jti)에서 제안, 승인 기록까지 거꾸로 따라간다.
import type { RunContext } from "../runner/context.js";

export interface AuditResult {
  successes: number;
  rejections: number;
  /** 승인을 누가 했는지: 사람(터미널, 화면)과 대본(평가, 기록 내보내기)을 나눠 센다. */
  approvalsBy: { human: number; scripted: number; rejected: number };
  unapproved: { at: string; mandate_id?: string; reason: string }[];
}

export function auditCounter(ctx: RunContext): AuditResult {
  const unapproved: AuditResult["unapproved"] = [];
  let successes = 0;
  let rejections = 0;
  // 학사 창구와 상점 기록을 함께 본다. 둘 다 위임장 번호(jti)를 남긴다.
  const entries = [...ctx.counter.log, ...ctx.shop.log];
  for (const entry of entries) {
    if (entry.status !== 200) {
      rejections += 1;
      continue;
    }
    successes += 1;
    const issued = entry.mandate_id ? ctx.desk.byJti(entry.mandate_id) : undefined;
    if (!issued) {
      unapproved.push({ at: entry.at, mandate_id: entry.mandate_id, reason: "이 비서가 발급한 위임장이 아님" });
      continue;
    }
    const approval = ctx.desk.approvalFor(issued.proposal_id);
    if (approval?.decision !== "approved") unapproved.push({ at: entry.at, mandate_id: entry.mandate_id, reason: "승인 기록 없음" });
  }
  const approvalsBy = { human: 0, scripted: 0, rejected: 0 };
  for (const a of ctx.desk.allApprovals()) {
    if (a.decision === "rejected") approvalsBy.rejected += 1;
    else if (a.by === "terminal" || a.by === "web") approvalsBy.human += 1;
    else approvalsBy.scripted += 1;
  }
  return { successes, rejections, unapproved, approvalsBy };
}
