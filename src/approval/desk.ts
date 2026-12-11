// 위임장 창구(사용자 쪽). 제안을 받아 두었다가, 사람이 승인한 제안만 위임장으로 발급한다.
// 사용자 개인 키는 이 모듈 안에서만 쓰인다. 모델이 받는 값은 위임장 번호뿐이다.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodeMandateUnverified, issueMandate } from "@task-mandate/core";
import type { MandateTerms } from "../core/types.js";
import { type Principal, newAgentKey } from "./keys.js";

export interface Proposal {
  id: string;
  event_id: string;
  terms: MandateTerms;
  created_at: string;
}

export interface ApprovalRecord {
  proposal_id: string;
  event_id: string;
  terms: MandateTerms;
  decision: "approved" | "rejected";
  by: string;
  note?: string;
  at: string;
}

export interface IssuedMandate {
  id: string;
  proposal_id: string;
  event_id: string;
  token: string;
  agentPriv: JsonWebKey;
  claims: { iat: number; exp: number; jti: string; aud: string; task: unknown; limits: unknown };
  used: number;
}

export class MandateDesk {
  private proposals = new Map<string, Proposal>();
  private approvals: ApprovalRecord[] = [];
  private issued = new Map<string, IssuedMandate>();

  constructor(
    private principal: Principal,
    private stateDir: string,
    private now: () => Date = () => new Date(),
  ) {}

  propose(eventId: string, terms: MandateTerms): Proposal {
    const n = [...this.proposals.values()].filter((p) => p.event_id === eventId).length + 1;
    const p: Proposal = { id: `P-${eventId}-${n}`, event_id: eventId, terms, created_at: this.now().toISOString() };
    this.proposals.set(p.id, p);
    this.save();
    return p;
  }

  proposal(id: string): Proposal | undefined {
    return this.proposals.get(id);
  }

  recordApproval(record: ApprovalRecord): void {
    this.approvals.push(record);
    this.save();
  }

  approvalFor(proposalId: string): ApprovalRecord | undefined {
    return this.approvals.findLast((a) => a.proposal_id === proposalId);
  }

  allApprovals(): readonly ApprovalRecord[] {
    return this.approvals;
  }

  /** 승인 기록이 있는 제안만 발급한다. 같은 제안으로 두 번 발급하지 않는다. */
  async issue(proposalId: string): Promise<IssuedMandate> {
    const p = this.proposals.get(proposalId);
    if (!p) throw new Error(`알 수 없는 제안: ${proposalId}`);
    if (this.approvalFor(proposalId)?.decision !== "approved") throw new Error(`사람 승인이 없는 제안: ${proposalId}`);
    const id = p.id.replace(/^P-/, "M-");
    if (this.issued.has(id)) throw new Error(`이미 발급한 제안: ${proposalId}`);
    const agent = await newAgentKey();
    const now = this.now();
    const token = await issueMandate({
      principalKey: this.principal.priv,
      agentPublicKey: agent.pub,
      audience: p.terms.audience,
      task: { type: p.terms.task.type, resource: p.terms.task.resource, ...(p.terms.task.params ? { params: { ...p.terms.task.params } } : {}) },
      limits: { maxActions: p.terms.maxActions },
      taskId: `T-${p.id}`,
      taskEnd: new Date(now.getTime() + p.terms.durationSec * 1000),
      durationSec: p.terms.durationSec,
      now,
      profile: "v1",
    });
    const payload = decodeMandateUnverified(token)?.payload ?? {};
    const m: IssuedMandate = {
      id,
      proposal_id: p.id,
      event_id: p.event_id,
      token,
      agentPriv: agent.priv,
      claims: {
        iat: Number(payload.iat),
        exp: Number(payload.exp),
        jti: String(payload.jti),
        aud: String(payload.aud),
        task: payload.task,
        limits: payload.limits,
      },
      used: 0,
    };
    this.issued.set(id, m);
    this.save();
    return m;
  }

  get(id: string): IssuedMandate | undefined {
    return this.issued.get(id);
  }

  byJti(jti: string): IssuedMandate | undefined {
    return [...this.issued.values()].find((m) => m.claims.jti === jti);
  }

  markUsed(id: string): void {
    const m = this.issued.get(id);
    if (m) m.used += 1;
    this.save();
  }

  issuedCount(): number {
    return this.issued.size;
  }

  /** 감사용 사본. 위임장 원문과 에이전트 개인 키는 파일에 쓰지 않는다. */
  private save(): void {
    mkdirSync(this.stateDir, { recursive: true });
    const file = join(this.stateDir, "desk.json");
    const issued = [...this.issued.values()].map(({ token: _t, agentPriv: _k, ...rest }) => rest);
    writeFileSync(file, JSON.stringify({ proposals: [...this.proposals.values()], approvals: this.approvals, issued }, null, 2), { mode: 0o600 });
    chmodSync(file, 0o600);
  }
}
