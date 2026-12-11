// 실행 한 건의 추적을 사람이 읽는 화면으로 그린다. 같은 내용이 out/runs/*.json에 있다.
import type { RunRecorder } from "../trace/recorder.js";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const OUTCOME: Record<string, string> = { act: "행동", silent: "침묵", duplicate: "중복", hold: "보류", declined: "승인 거절", incomplete: "미완", error: "오류" };

function brief(v: unknown, max = 140): string {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

export function tracePage(rec: RunRecorder): string {
  const t = rec.toJSON();
  const rows = t.tool_calls
    .filter((c) => c.name !== "write_todos")
    .map(
      (c, i) => `<tr><td class="num">${i + 1}</td><td>${esc(c.name)}</td><td class="mono">${esc(brief(c.args))}</td><td class="mono">${esc(brief(c.result))}</td><td class="${c.ok ? "ok" : "no"}">${c.ok ? "통과" : "막힘"}</td></tr>`,
    )
    .join("");
  const evidence = t.evidence.map((e) => `<li><b>${esc(e.tool)}</b> ${esc(e.ref)}: ${esc(e.summary)}</li>`).join("");
  const approvals = t.approvals.map((a) => `<li>${a.decision === "approved" ? "승인" : "거절"} (${esc(a.by)}): ${esc(a.terms.docTitle)} 1부, ${a.terms.durationSec / 60}분, ${a.terms.maxActions}회</li>`).join("") || "<li>사람 승인 요청 없음</li>";
  const counter = t.counter.map((c) => `<li>${c.status} ${esc(c.code ?? "발급")} ${esc(c.receipt ?? "")}</li>`).join("") || "<li>창구 요청 없음</li>";
  const reasons = t.final.reasons.map((r) => `<li><b>${esc(r.kind)}</b> ${esc(r.detail)} <span class="src">${esc(r.source)}</span></li>`).join("");
  const ls = t.langsmith?.url ? `<a href="${esc(t.langsmith.url)}" target="_blank" rel="noopener">LangSmith에서 같은 실행 보기</a>` : t.langsmith ? `LangSmith 실행 ${esc(t.langsmith.run_id)} (프로젝트 ${esc(t.langsmith.project)})` : "LangSmith 연결 없음";
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>추적 ${esc(t.input.event.id)}: 위임장 행정 비서</title><link rel="stylesheet" href="/page.css">
<style>
body{display:block}.trace{max-width:1040px;margin:0 auto;padding:28px 24px 60px}
.trace h1{font-size:21px;margin:4px 0 4px}.trace h2{font-size:15px;margin:26px 0 8px}
.trace .meta{color:var(--ink-2);font-size:13.5px;margin:0}
.trace ul{margin:0;padding-left:18px;display:grid;gap:4px;font-size:14px}
.trace table{width:100%;border-collapse:collapse;font-size:13px;background:var(--panel);border:1px solid var(--line);border-radius:6px}
.trace th,.trace td{text-align:left;padding:7px 9px;border-bottom:1px solid var(--line);vertical-align:top}
.trace th{color:var(--ink-2);font-weight:600;background:var(--sunk)}
.trace .mono{font-family:ui-monospace,monospace;font-size:12px;word-break:break-all;color:var(--ink-2)}
.trace table{table-layout:fixed}.trace th:nth-child(1){width:2.6em}.trace th:nth-child(2){width:11.5em}.trace th:nth-child(5){width:4em}
.trace td:nth-child(2),.trace td:nth-child(5){white-space:nowrap;word-break:normal;overflow-wrap:normal}
.trace .ok{color:var(--dot-act);font-weight:600}.trace .no{color:var(--danger);font-weight:600}
.trace .src{color:var(--ink-3);font-size:12.5px}.trace .final{font-size:17px;font-weight:700}
.trace .back{font-size:13.5px}
</style></head><body><main class="trace">
<p class="back"><a href="/">화면으로 돌아가기</a></p>
<h1>추적: ${esc(t.input.event.id)} ${esc(t.input.event.subject)}</h1>
<p class="meta">실행 ${esc(t.run_id)}, 선호 ${esc(t.input.profile)}, 모델 ${esc(t.llm.model)} ${t.llm.calls}회 호출, 입력 ${t.llm.input_tokens} 토큰, 출력 ${t.llm.output_tokens} 토큰</p>
<p class="meta">${ls}</p>
<h2>입력</h2><ul><li>${esc(t.input.event.type)} ${esc(t.input.event.at)}</li><li>보낸 곳 ${esc(t.input.event.from)}</li><li>메일 ${esc(t.input.event.mail_id)}</li></ul>
<h2>참조한 근거</h2><ul>${evidence || "<li>없음</li>"}</ul>
<h2>도구 호출</h2><table><thead><tr><th>#</th><th>도구</th><th>인자</th><th>결과</th><th></th></tr></thead><tbody>${rows}</tbody></table>
<h2>사람 승인과 창구 응답</h2><ul>${approvals}${counter}</ul>
<h2>결말</h2><p class="final">${esc(OUTCOME[t.final.outcome] ?? t.final.outcome)}</p><ul>${reasons}</ul>
${t.final.next_step ? `<p class="next"><b>다음 할 일</b>${esc(t.final.next_step)}</p>` : ""}
</main></body></html>`;
}
