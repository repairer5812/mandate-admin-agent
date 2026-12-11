// 화면에 보이는 이름과 짧은 문구. 코드 값을 사람이 읽는 한국어로 바꾼다.
export const STATUS = { waiting: "대기", running: "처리 중", approval: "승인 대기", act: "행동", silent: "침묵", duplicate: "중복", hold: "보류", declined: "승인 거절", incomplete: "미완", error: "오류" };

export const KIND = { deadline: "마감", profile: "선호", history: "이력", sender: "보낸 곳", content: "내용", approval: "승인" };

export const CODE = {
  DUPLICATE: "이미 처리한 건",
  SENDER_UNTRUSTED: "믿지 않는 보낸 곳",
  OWNER_ONLY: "본인이 직접 할 일",
  NOT_DELEGABLE: "맡기지 않은 일",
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
  PRICE_CHANGED: "승인 뒤 가격이 바뀜",
  OVER_LIMIT: "1회 한도 초과",
  MONTHLY_LIMIT: "월 한도 초과",
  CATEGORY_NOT_ALLOWED: "맡기지 않은 품목",
  ITEM_NOT_IN_MAIL: "메일에 없는 상품",
  MERCHANT_NOT_ALLOWED: "맡기지 않은 상점",
  UNKNOWN_ITEM: "상점에 없는 상품",
  OUT_OF_STOCK: "재고 없음",
  TASK_NOT_ALLOWED: "위임장과 다른 요청",
};

export const DOCN = { enrollment: "재학증명서", transcript: "성적증명서" };

export const CHECK = { recipient: "받는 사람", subject: "제목", deadline: "마감 언급", attachment: "첨부", polite: "존댓말", no_invented_facts: "지어낸 날짜 없음" };

const SOURCE = [
  [/^(mail|m\d|n\d|메일)/i, "메일"],
  [/^profile|선호/i, "선호 파일"],
  [/^history|이력/i, "처리 이력"],
  [/^calendar|일정/i, "일정"],
  [/^ledger|가계부/i, "가계부"],
  [/^(approval|mandate|issue_mandate|승인|위임장)/i, "위임장 승인"],
  [/^(shop|quote|order|상점|견적)/i, "상점"],
  [/^(counter|submit|registrar|창구)/i, "학사 창구"],
];

export const sourceLabel = (s) => (SOURCE.find(([re]) => re.test(String(s ?? "").trim())) ?? [null, "근거"])[1];

// 사람이 읽는 글에서 가운뎃점을 쉼표로 바꾼다(녹화본에 남은 표기 대비).
export const tidy = (s) => String(s ?? "").replace(/\s*·\s*/g, ", ");

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const won = (n) => `${Number(n).toLocaleString("ko-KR")}원`;

const pad = (n) => String(n).padStart(2, "0");
export function clock(iso) {
  const d = new Date(iso);
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function hms(iso) {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export const status = (s) => `<span class="status s-${esc(s)}">${esc(STATUS[s] ?? s)}</span>`;
