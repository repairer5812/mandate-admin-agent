// 데모 화면. /api/state를 0.6초마다 읽어 그린다. 판단은 서버의 에이전트가 하고, 여기서는 보여 주고 승인만 보낸다.
import { CHECK, CODE, clock, DOCN, esc, hms, KIND, sourceLabel, status, tidy, won } from "./labels.js";

const $ = (id) => document.getElementById(id);
// 녹화용: ?zoom=1.5면 1280 폭 배치를 1920 폭 화면에 선명하게 그린다.
const zoom = Number(new URLSearchParams(location.search).get("zoom"));
if (zoom > 0) document.documentElement.style.zoom = String(zoom);

let state = null;
let selected = null;
let follow = true;
const stamped = new Set();
let fileCache = {};
let lastText = "";
let force = false;

const shopMode = () => state?.scenario === "commerce";
const site = () => (shopMode() ? { name: "상점", subj: "상점이", topic: "상점에", ok: "주문" } : { name: "학사 창구", subj: "창구가", topic: "창구에", ok: "발급" });

function renderTop() {
  for (const b of document.querySelectorAll("[data-scenario]")) {
    b.setAttribute("aria-pressed", String(b.dataset.scenario === state.scenario));
    b.disabled = Boolean(state.running);
  }
  $("mode").textContent = state.mode === "replay" ? "모의 시연, 녹화한 모델 응답 재생" : "모의 시연, 실제 모델";
  const p = state.profile;
  const rows = !p
    ? []
    : shopMode() && p.purchase
      ? [
          ["맡긴 품목", p.purchase.categories.join(", ")],
          ["한도", `1회 ${won(p.purchase.per_order_max)}, 월 ${won(p.purchase.monthly_max)}`],
          ["위임장", `${p.minutes}분, ${p.maxActions}회`],
        ]
      : [
          ["맡겨도 됨", p.allowed.map((d) => DOCN[d] ?? d).join(", ") || "없음"],
          ["본인만", "계좌, 결제, 개인정보, 비밀번호"],
          ["위임장", `${p.minutes}분, ${p.maxActions}회`],
        ];
  $("prefs").innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("");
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
  const s = site();
  const order = p.kind === "order" ? p.order : null;
  const key = `form-${p.eventId}-${p.proposalId ?? ""}-${signed}`;
  const press = signed && !stamped.has(key) ? " press" : "";
  if (signed) stamped.add(key);
  const head = signed
    ? `<div class="mandate-h"><h3 id="m-h">위임장</h3><p>${signed === "approved" ? "사용자가 승인하고 서명했습니다." : "사용자가 거절해 발급하지 않았습니다."}</p></div>
       <span class="seal form-seal${signed === "approved" ? "" : " rejected"}${press}" aria-hidden="true">${signed === "approved" ? "승인" : "거절"}</span>`
    : `<div class="mandate-h"><h3 id="m-h">위임장 승인 요청</h3><p>비서가 아래 범위로만 일하도록 사용자 키로 서명합니다.</p></div>`;
  const checks = order ? "서명, 상품, 수량, 금액, 기간, 횟수" : "서명, 사이트, 서류, 기간, 횟수";
  const foot = signed
    ? `<div class="mandate-foot"><p>${signed === "rejected" ? `${s.topic}는 아무 요청도 가지 않았습니다.` : issued ? `${s.subj} ${checks}를 직접 확인한 뒤 ${order ? "주문을 받았습니다" : "발급했습니다"}.` : "승인했습니다. 결과는 아래 진행 기록에 남습니다."}</p></div>`
    : `<div class="mandate-foot">
      <p>${s.subj} ${checks}를 직접 확인합니다. 범위를 넘는 요청은 ${s.subj} 거절합니다.</p>
      <div class="mandate-actions">
        <button class="btn primary" type="button" data-approve="1">승인하고 서명<kbd>Y</kbd></button>
        <button class="btn" type="button" data-approve="0">거절<kbd>N</kbd></button>
      </div>
    </div>`;
  const rows = [
    ["맡기는 사람", `${esc(state.profile?.user ?? "")}<small>사용자 키</small>`],
    ["맡길 일", esc(p.title)],
    ["사이트", `${esc(p.audience.replace("https://", ""))}<small>${esc(p.siteLabel)}</small>`],
    ...(order ? [["상품번호", `<span class="num">${esc(order.sku)}</span><small>${esc(order.category)}</small>`], ["배송지", esc(order.shipTo)]] : []),
    ["기간", `${p.durationSec / 60}분<small>선호 파일 값</small>`],
    ["횟수", `${p.maxActions}회`],
    ["목적", `${esc(p.purpose)}<small>비서가 쓴 요약</small>`],
    ...(p.deadline ? [["제출 마감", `<span class="num">${esc(p.deadline)}</span>`]] : []),
  ];
  return `<div class="mandate${signed ? " signed" : ""}" role="group" aria-labelledby="m-h">
    ${head}
    <dl class="form">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
    ${foot}
  </div>`;
}

function verdict(e) {
  const d = e.decision;
  if (!d) return "";
  const kinds = { ...KIND, counter: shopMode() ? "상점" : "창구" };
  const reasons = d.reasons
    .map((r) => `<li><span class="kind">${esc(kinds[r.kind] ?? r.kind)}</span><span>${esc(tidy(r.detail))}<span class="src">출처: ${esc(sourceLabel(r.source))}</span></span></li>`)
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
  const s = site();
  const last = e.approvals.at(-1);
  const pending =
    state.pending && state.pending.eventId === e.id
      ? `<div class="section">${mandateForm(state.pending, null, false)}</div>`
      : last
        ? `<div class="section">${mandateForm({ ...last.terms, eventId: e.id, proposalId: last.proposalId }, last.decision, e.issued)}</div>`
        : "";
  const reuseOk = state.reuse && state.reuse.status === 200;
  const reuse = state.reuse ? `<div class="section control"><span class="seal small rejected" aria-hidden="true">${reuseOk ? s.ok : "거절"}</span><div><h3>${s.name} 통제 확인</h3><p>이미 쓴 위임장 ${esc(state.reuse.mandate)}을 다시 보냈습니다. ${reuseOk ? `위임장 횟수가 남아 ${s.subj} 다시 처리했습니다.` : `${s.subj} ${esc(CODE[state.reuse.code] ?? "범위 밖 요청")}로 거절했습니다.`}</p></div></div>` : "";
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

function fetchText(name) {
  if (name in fileCache) return fileCache[name];
  fileCache[name] = null;
  fetch(`/files/${encodeURIComponent(name)}`)
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.text();
    })
    .then((t) => {
      fileCache[name] = t.trim();
      renderSide();
    })
    .catch(() => {
      delete fileCache[name];
    });
  return null;
}

function renderSide() {
  const s = site();
  const issued = state.events.flatMap((e) => e.approvals.map((a) => ({ ...a, eventId: e.id })));
  $("mandates").innerHTML = issued.length
    ? issued
        .map((a) => {
          const key = `${a.eventId}-${a.proposalId}-${a.decision}`;
          const press = stamped.has(key) ? "" : " press";
          stamped.add(key);
          const ok = a.decision === "approved";
          return `<div class="issued"><span class="seal${ok ? "" : " rejected"}${press}" aria-hidden="true">${ok ? "승인" : "거절"}</span>
            <div><div class="issued-t">${esc(a.title)}, ${a.minutes}분, ${a.maxActions}회</div>
            <div class="issued-s">${ok ? "사용자가 승인하고 서명함" : "사용자가 거절해 발급하지 않음"}${a.site ? (a.site.status === 200 ? `, ${s.name} ${s.ok}` : `, ${s.name} 거절: ${esc(CODE[a.site.code] ?? a.site.code ?? "")}`) : ""}, ${esc(a.eventId)}</div></div></div>`;
        })
        .join("")
    : `<p class="none">아직 요청한 위임장이 없습니다.</p>`;

  $("site-h").textContent = shopMode() ? "모의 상점 기록 (한빛마트)" : "모의 학사 창구 기록";
  const log = state.siteLog;
  const note = state.priceNote ? `<li class="empty-row"><span class="note-test">${esc(state.priceNote)}</span></li>` : "";
  $("counter").innerHTML =
    (log.length
      ? log.map((l) => `<li><span class="t num">${hms(l.at)}</span><span>${l.status === 200 ? `<span class="ok">${s.ok}</span> ${esc(l.label)} <span class="num">${esc(l.ref ?? "")}</span>` : `<span class="no">거절</span> ${esc(CODE[l.code] ?? "범위 밖 요청")}`}</span></li>`).join("")
      : `<li class="empty-row"><span class="none">아직 ${s.topic} 간 요청이 없습니다.</span></li>`) + note;
  $("audit").textContent = state.audit ? `${s.name} ${s.ok} ${state.audit.successes}건, 거절 ${state.audit.rejections}건, 승인 없이 ${s.ok}된 건 ${state.audit.unapproved.length}건` : "";
  $("reuse").disabled = !state.events.some((e) => e.status === "act") || Boolean(state.running) || Boolean(state.reuse);
  $("pricebox").hidden = !shopMode();
  $("price").checked = Boolean(state.priceChange);
  $("price").disabled = Boolean(state.running);

  const files = state.events.flatMap((e) => e.files.map((f) => ({ f, e })));
  let html = files.filter((x) => x.f.endsWith(".pdf")).map((x) => `<a class="outputs-file" href="/files/${encodeURIComponent(x.f)}" target="_blank" rel="noopener">${esc(x.f)}</a>`).join("");
  const csv = files.find((x) => x.f.endsWith(".csv"));
  if (csv) {
    const text = fetchText(csv.f);
    const rows = (text ?? "").split("\n").slice(1).slice(-4).map((l) => l.split(","));
    html += `<a class="outputs-file" href="/files/${encodeURIComponent(csv.f)}" target="_blank" rel="noopener">${esc(csv.f)}</a>`;
    html += text === null ? `<p class="none">불러오는 중</p>` : `<table class="ledger"><tbody>${rows.map((r) => `<tr><td class="num">${esc(r[0]?.slice(5))}</td><td>${esc(r[2])}</td><td class="num">${won(r[3])}</td></tr>`).join("")}</tbody></table>`;
  }
  for (const d of files.filter((x) => x.f.endsWith(".md"))) {
    const checks = d.e.draftCheck ? `<div class="checks">${d.e.draftCheck.map((c) => `<span class="${c.ok ? "" : "bad"}">${esc(CHECK[c.name] ?? c.name)} ${c.ok ? "통과" : "실패"}</span>`).join("")}</div>` : "";
    html += `<a class="outputs-file" href="/files/${encodeURIComponent(d.f)}" target="_blank" rel="noopener">${esc(d.f)}</a><pre class="draft">${esc(fetchText(d.f) ?? "불러오는 중")}</pre>${checks}`;
  }
  $("outputs").innerHTML = html || `<p class="none">아직 결과물이 없습니다.</p>`;
}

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

const restart = () => {
  follow = true;
  stamped.clear();
  fileCache = {};
};
$("next").addEventListener("click", () => {
  follow = true;
  post("/api/next");
});
$("reset").addEventListener("click", () => {
  restart();
  post("/api/reset");
});
for (const b of document.querySelectorAll("[data-scenario]")) {
  b.addEventListener("click", () => {
    if (b.dataset.scenario === state?.scenario) return;
    restart();
    post("/api/scenario", { scenario: b.dataset.scenario });
  });
}
$("price").addEventListener("change", (ev) => post("/api/test/price-change", { on: ev.target.checked }));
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
  if (b) post("/api/approve", { approve: b.dataset.approve === "1", proposalId: state.pending?.proposalId, nonce: state.pending?.nonce });
});
document.addEventListener("keydown", (ev) => {
  if (!state?.pending || ev.target.closest("input, textarea")) return;
  if (ev.key === "y" || ev.key === "Y") post("/api/approve", { approve: true, proposalId: state.pending.proposalId, nonce: state.pending.nonce });
  if (ev.key === "n" || ev.key === "N") post("/api/approve", { approve: false, proposalId: state.pending.proposalId, nonce: state.pending.nonce });
});

tick();
setInterval(tick, 600);
