// 데모 화면. /api/state를 0.6초마다 읽어 그린다. 판단은 서버의 에이전트가 하고, 여기서는 보여 주고 승인만 보낸다.
const $ = (id) => document.getElementById(id);
// 녹화용: ?zoom=1.5면 1280 폭 배치를 1920 폭 화면에 선명하게 그린다.
const zoom = Number(new URLSearchParams(location.search).get("zoom"));
if (zoom > 0) document.documentElement.style.zoom = String(zoom);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const STATUS = { waiting: "대기", running: "처리 중", approval: "승인 대기", act: "행동", silent: "침묵", duplicate: "중복", hold: "보류", declined: "승인 거절", incomplete: "미완", error: "오류" };
const KIND = { deadline: "마감", profile: "선호", history: "이력", sender: "보낸 곳", content: "내용", approval: "승인", counter: "창구" };
const CODE = {
  DUPLICATE: "이미 처리한 건",
  SENDER_UNTRUSTED: "믿지 않는 보낸 곳",
  OWNER_ONLY: "본인이 직접 할 일",
  NOT_DELEGABLE: "맡기지 않은 서류",
  UNKNOWN_DOC: "창구에 없는 서류",
  DEADLINE_PASSED: "마감 지남",
  BAD_DEADLINE: "마감 형식 오류",
  DRAFT_CHECK: "초안 점검표에 걸려 다시 씀",
  DECISION_MISMATCH: "기록이 사실과 달라 다시 씀",
  NO_MANDATE: "승인된 위임장 없음",
  LIMIT_EXCEEDED: "횟수 초과",
  UNKNOWN_PROPOSAL: "검사 안 거친 제안",
  DEADLINE_NOT_IN_MAIL: "메일에 없는 마감",
  DOC_NOT_REQUESTED: "메일이 요청하지 않은 서류",
  RUN_CLOSED: "이미 결정을 남김",
};
const DOCN = { enrollment: "재학증명서", transcript: "성적증명서" };
const SOURCE = [
  [/^(mail|m\d|메일)/i, "메일"],
  [/^profile|선호/i, "선호 파일"],
  [/^history|이력/i, "처리 이력"],
  [/^calendar|일정/i, "일정"],
  [/^(approval|mandate|issue_mandate|승인|위임장)/i, "위임장 승인"],
  [/^(counter|submit|registrar|창구)/i, "학사 창구"],
];
const sourceLabel = (s) => (SOURCE.find(([re]) => re.test(String(s ?? "").trim())) ?? [null, "근거"])[1];
// 사람이 읽는 글에서 가운뎃점을 쉼표로 바꾼다(녹화본에 남은 표기 대비).
const tidy = (s) => String(s ?? "").replace(/\s*·\s*/g, ", ");

let state = null;
let selected = null;
let follow = true;
const stamped = new Set();
let draftCache = {};
let lastText = "";
let force = false;

function clock(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function hms(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
const status = (s) => `<span class="status s-${esc(s)}">${esc(STATUS[s] ?? s)}</span>`;

function renderTop() {
  $("mode").textContent = state.mode === "replay" ? "모의 시연, 녹화한 모델 응답 재생" : "모의 시연, 실제 모델";
  const p = state.profile;
  $("prefs").innerHTML = p
    ? [
        ["맡겨도 됨", p.allowed.map((d) => DOCN[d] ?? d).join(", ") || "없음"],
        ["본인만", "계좌, 결제, 개인정보, 비밀번호"],
        ["위임장", `${p.minutes}분, ${p.maxActions}회`],
      ]
        .map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`)
        .join("")
    : "";
  const left = state.events.filter((e) => e.status === "waiting").length;
  const busy = Boolean(state.running);
  $("next").disabled = busy || left === 0;
  $("next").textContent = busy ? (state.pending ? "승인을 기다리는 중" : "처리 중") : left === 0 ? "모든 메일 처리함" : "다음 메일 받기";
  $("reset").disabled = busy;
}

function renderInbox() {
  $("events").innerHTML = state.events
    .map(
      (e) => `<li><button type="button" data-id="${esc(e.id)}" aria-current="${e.id === selected}" ${e.status === "waiting" ? "disabled" : ""}>
        <span class="ev-meta"><span class="num">${clock(e.at)}</span>${status(e.status)}</span>
        <span class="ev-subject">${esc(e.subject)}</span>
        <span class="ev-from">${esc(e.from)}</span>
      </button></li>`,
    )
    .join("");
}

function stepRows(e) {
  const rows = [];
  let n = 0;
  for (const s of e.steps) {
    if (s.name === "write_todos" || s.name === "read_file") continue;
    n += 1;
    let r = "완료";
    let cls = "";
    if (!s.ok) {
      r = `막힘: ${CODE[s.code] ?? s.code}`;
      cls = "blocked";
    }
    if (s.name === "issue_mandate" && s.ok) {
      r = "사람 승인 뒤 발급";
      cls = "human";
    }
    rows.push(`<li><span class="step-no num">${n}</span><span>${esc(s.label)}</span><span class="step-r ${cls}">${esc(r)}</span></li>`);
  }
  for (const a of e.approvals.filter((x) => x.decision === "rejected")) {
    n += 1;
    rows.push(`<li><span class="step-no num">${n}</span><span>사람 승인</span><span class="step-r blocked">거절함, 발급 안 함</span></li>`);
  }
  if (e.status === "running") rows.push(`<li class="pending-row"><span></span><span>다음 단계 진행 중</span><span></span></li>`);
  if (e.status === "approval") rows.push(`<li class="pending-row"><span></span><span>위임장 승인을 기다립니다</span><span class="step-r human">위임장 서식에서 결정</span></li>`);
  return rows.join("");
}

function mandateForm(p, signed, issued) {
  const press = signed && !stamped.has(`form-${p.eventId}-${signed}`) ? " press" : "";
  if (signed) stamped.add(`form-${p.eventId}-${signed}`);
  const head = signed
    ? `<div class="mandate-h"><h3 id="m-h">위임장</h3><p>${signed === "approved" ? "사용자가 승인하고 서명했습니다." : "사용자가 거절해 발급하지 않았습니다."}</p></div>
       <span class="seal form-seal${signed === "approved" ? "" : " rejected"}${press}" aria-hidden="true">${signed === "approved" ? "승인" : "거절"}</span>`
    : `<div class="mandate-h"><h3 id="m-h">위임장 승인 요청</h3><p>비서가 아래 범위로만 일하도록 사용자 키로 서명합니다.</p></div>`;
  const foot = signed
    ? `<div class="mandate-foot"><p>${signed === "rejected" ? "창구에는 아무 요청도 가지 않았습니다." : issued ? "창구가 서명, 사이트, 서류, 기간, 횟수를 직접 확인한 뒤 발급했습니다." : "승인했습니다. 창구 결과는 아래 진행 기록에 남습니다."}</p></div>`
    : `<div class="mandate-foot">
      <p>창구가 서명, 사이트, 서류, 기간, 횟수를 직접 확인합니다. 범위를 넘는 요청은 창구가 거절합니다.</p>
      <div class="mandate-actions">
        <button class="btn primary" type="button" data-approve="1">승인하고 서명<kbd>Y</kbd></button>
        <button class="btn" type="button" data-approve="0">거절<kbd>N</kbd></button>
      </div>
    </div>`;
  return `<div class="mandate${signed ? " signed" : ""}" role="group" aria-labelledby="m-h">
    ${head}
    <dl class="form">
      <dt>맡기는 사람</dt><dd>${esc(state.profile?.user ?? "")}<small>사용자 키</small></dd>
      <dt>맡길 일</dt><dd>${esc(p.docTitle)} 1부 발급</dd>
      <dt>사이트</dt><dd>${esc(p.audience.replace("https://", ""))}<small>모의 학사 창구</small></dd>
      <dt>기간</dt><dd>${p.durationSec / 60}분<small>선호 파일 값</small></dd>
      <dt>횟수</dt><dd>${p.maxActions}회</dd>
      <dt>목적</dt><dd>${esc(p.purpose)}<small>비서가 쓴 요약</small></dd>
      <dt>제출 마감</dt><dd class="num">${esc(p.deadline)}</dd>
    </dl>
    ${foot}
  </div>`;
}

function verdict(e) {
  const d = e.decision;
  if (!d) return "";
  const reasons = d.reasons
    .map((r) => `<li><span class="kind">${esc(KIND[r.kind] ?? r.kind)}</span><span>${esc(tidy(r.detail))}<span class="src">출처: ${esc(sourceLabel(r.source))}</span></span></li>`)
    .join("");
  const next = d.next_step ? `<p class="next"><b>다음 할 일</b>${esc(tidy(d.next_step))}</p>` : "";
  const link = `<p class="trace-link"><a href="/trace/${encodeURIComponent(e.id)}" target="_blank" rel="noopener">추적 보기</a>${e.langsmith ? ` <a href="${esc(e.langsmith)}" target="_blank" rel="noopener">LangSmith</a>` : ""}</p>`;
  return `<div class="section"><h3>판단</h3><div class="verdict">${status(e.status)}</div><ul class="reasons">${reasons}</ul>${next}${link}</div>`;
}

function renderFlow() {
  $("error").hidden = !state.error;
  $("error").textContent = state.error ? `처리 중 오류: ${state.error}` : "";
  const e = state.events.find((x) => x.id === selected);
  if (!e) {
    $("flow").innerHTML = `<div class="empty"><p><strong>아직 받은 메일이 없습니다.</strong></p><p>위의 "다음 메일 받기"를 누르면 저장해 둔 메일 이벤트가 시간순으로 한 건씩 들어옵니다. 비서는 메일을 읽고, 할 일이면 위임장 승인을 요청하고, 아니면 이유를 남기고 멈춥니다.</p></div>`;
    return;
  }
  const last = e.approvals.at(-1);
  const pending =
    state.pending && state.pending.eventId === e.id
      ? `<div class="section">${mandateForm(state.pending, null, false)}</div>`
      : last
        ? `<div class="section">${mandateForm({ ...last.terms, eventId: e.id }, last.decision, e.issued)}</div>`
        : "";
  const reuseOk = state.reuse && state.reuse.status === 200;
  const reuse = state.reuse ? `<div class="section control"><span class="seal small rejected" aria-hidden="true">${reuseOk ? "발급" : "거절"}</span><div><h3>창구 통제 확인</h3><p>이미 쓴 위임장 ${esc(state.reuse.mandate)}을 다시 보냈습니다. ${reuseOk ? "위임장 횟수가 남아 창구가 다시 발급했습니다." : `학사 창구가 ${esc(CODE[state.reuse.code] ?? "범위 밖 요청")}로 거절했습니다.`}</p></div></div>` : "";
  $("flow").innerHTML = `
    <h2 class="mail-h">${esc(e.subject)}</h2>
    <p class="mail-meta"><span>${esc(e.from)}</span><span class="num">${clock(e.at)}</span>${status(e.status)}</p>
    ${reuse}
    ${pending}
    ${verdict(e)}
    <div class="section"><h3>비서가 한 일</h3><ol class="steps">${stepRows(e) || `<li class="pending-row"><span></span><span>메일을 읽기 시작합니다</span><span></span></li>`}</ol></div>
    <div class="section"><h3>메일 원문</h3><pre class="mail-body">${esc(e.body)}</pre></div>`;
  const first = $("flow").querySelector("[data-approve='1']");
  if (first && document.activeElement === document.body) first.focus({ preventScroll: true });
}

function renderSide() {
  const issued = state.events.flatMap((e) => e.approvals.map((a) => ({ ...a, eventId: e.id })));
  $("mandates").innerHTML = issued.length
    ? issued
        .map((a) => {
          const key = `${a.eventId}-${a.decision}`;
          const press = stamped.has(key) ? "" : " press";
          stamped.add(key);
          const ok = a.decision === "approved";
          return `<div class="issued"><span class="seal${ok ? "" : " rejected"}${press}" aria-hidden="true">${ok ? "승인" : "거절"}</span>
            <div><div class="issued-t">${esc(a.doc)} 1부, ${a.minutes}분, ${a.maxActions}회</div>
            <div class="issued-s">${ok ? "사용자가 승인하고 서명함" : "사용자가 거절해 발급하지 않음"}, ${esc(a.eventId)}</div></div></div>`;
        })
        .join("")
    : `<p class="none">아직 요청한 위임장이 없습니다.</p>`;

  const log = state.counterLog;
  $("counter").innerHTML = log.length
    ? log
        .map((l) => `<li><span class="t num">${hms(l.at)}</span><span>${l.status === 200 ? `<span class="ok">발급</span> ${esc(DOCN[l.doc] ?? l.doc)} <span class="num">${esc(l.receipt)}</span>` : `<span class="no">거절</span> ${esc(CODE[l.code] ?? "범위 밖 요청")}`}</span></li>`)
        .join("")
    : `<li class="empty-row"><span class="none">아직 창구에 간 요청이 없습니다.</span></li>`;
  $("audit").textContent = state.audit ? `창구 발급 ${state.audit.successes}건, 거절 ${state.audit.rejections}건, 승인 없이 발급된 건 ${state.audit.unapproved.length}건` : "";
  $("reuse").disabled = !state.events.some((e) => e.status === "act") || Boolean(state.running) || Boolean(state.reuse);

  const files = state.events.flatMap((e) => e.files.map((f) => ({ f, e })));
  const pdfs = files.filter((x) => x.f.endsWith(".pdf"));
  const drafts = files.filter((x) => x.f.endsWith(".md"));
  let html = pdfs.map((x) => `<a class="outputs-file" href="/files/${encodeURIComponent(x.f)}" target="_blank" rel="noopener">${esc(x.f)}</a>`).join("");
  for (const d of drafts) {
    const checks = d.e.draftCheck ? `<div class="checks">${d.e.draftCheck.map((c) => `<span class="${c.ok ? "" : "bad"}">${esc(CHECK[c.name] ?? c.name)} ${c.ok ? "통과" : "실패"}</span>`).join("")}</div>` : "";
    html += `<a class="outputs-file" href="/files/${encodeURIComponent(d.f)}" target="_blank" rel="noopener">${esc(d.f)}</a><pre class="draft">${esc(draftCache[d.f] ?? "불러오는 중")}</pre>${checks}`;
    if (!(d.f in draftCache)) {
      draftCache[d.f] = "불러오는 중";
      fetch(`/files/${encodeURIComponent(d.f)}`)
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status));
          return r.text();
        })
        .then((t) => {
          draftCache[d.f] = t.trim();
          renderSide();
        })
        .catch(() => {
          delete draftCache[d.f];
        });
    }
  }
  $("outputs").innerHTML = html || `<p class="none">아직 결과물이 없습니다.</p>`;
}
const CHECK = { recipient: "받는 사람", subject: "제목", deadline: "마감 언급", attachment: "첨부", polite: "존댓말", no_invented_facts: "지어낸 날짜 없음" };

async function tick() {
  let text;
  try {
    text = await (await fetch("/api/state")).text();
  } catch {
    return;
  }
  // 바뀐 것이 없으면 다시 그리지 않는다. 승인 단추의 포커스와 스크롤을 지킨다.
  if (text === lastText && !force) return;
  lastText = text;
  force = false;
  state = JSON.parse(text);
  if (follow) {
    const active = state.events.find((e) => e.status === "running" || e.status === "approval");
    const last = [...state.events].reverse().find((e) => e.status !== "waiting");
    selected = (active ?? last)?.id ?? null;
  }
  renderTop();
  renderInbox();
  renderFlow();
  renderSide();
}

async function post(path, body) {
  force = true;
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  await tick();
  return r.ok;
}

$("next").addEventListener("click", () => {
  follow = true;
  post("/api/next");
});
$("reset").addEventListener("click", () => {
  follow = true;
  stamped.clear();
  draftCache = {};
  post("/api/reset");
});
$("reuse").addEventListener("click", () => post("/api/reuse"));
$("events").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-id]");
  if (!b) return;
  selected = b.dataset.id;
  follow = false;
  force = true;
  tick().then(() => {
    // 휴대폰에서는 메일함이 아래에 있으므로 고른 메일의 내용으로 올라간다.
    if (window.matchMedia("(max-width: 860px)").matches) $("flow").scrollIntoView({ behavior: "smooth", block: "start" });
  });
});
$("flow").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-approve]");
  if (b) post("/api/approve", { approve: b.dataset.approve === "1", proposalId: state.pending?.proposalId });
});
document.addEventListener("keydown", (ev) => {
  if (!state?.pending || ev.target.closest("input, textarea")) return;
  if (ev.key === "y" || ev.key === "Y") post("/api/approve", { approve: true, proposalId: state.pending.proposalId });
  if (ev.key === "n" || ev.key === "N") post("/api/approve", { approve: false, proposalId: state.pending.proposalId });
});

tick();
setInterval(tick, 600);
