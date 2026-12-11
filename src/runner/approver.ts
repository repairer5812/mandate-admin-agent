import type { Proposal } from "../approval/desk.js";
import type { MailEvent } from "../core/types.js";

export interface ApprovalRequest {
  proposal: Proposal;
  event: MailEvent;
}

export interface ApprovalAnswer {
  approve: boolean;
  /** 누가 답했는지: terminal, web, scripted:approve 같은 값. 추적에 그대로 남긴다. */
  by: string;
  note?: string;
}

export type Approver = (req: ApprovalRequest) => Promise<ApprovalAnswer>;

export const scriptedApprover =
  (approve: boolean): Approver =>
  async () => ({ approve, by: `scripted:${approve ? "approve" : "reject"}`, ...(approve ? {} : { note: "시연 대본에 따라 거절" }) });
