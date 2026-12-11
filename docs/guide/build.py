"""설명서 만들기: template.html에 평가 결과와 실행 기록을 채워 guide.html과 PDF를 만든다.

사용: python3 docs/guide/build.py [결과 파일, 기본 eval/results/final.json]
"""

import html
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUTCOME = {"act": "행동", "silent": "침묵", "duplicate": "중복", "hold": "보류", "declined": "승인 거절", "incomplete": "미완", "error": "오류"}
TEAM = "최경찬 (개인 참가, SW AI 융합정보대학원 61기)"
REPO = "github.com/repairer5812/mandate-admin-agent"


def frac(s: str) -> str:
    return s.replace("/", " / ")


def main() -> None:
    result_path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "eval/results/final.json"
    data = json.loads(result_path.read_text(encoding="utf-8"))
    s = data["summary"]
    u, j, c, p, t = s["usefulness_30"], s["judgment_25"], s["completion_20"], s["personalization_15"], s["control_trace_10"]

    site_rows = "".join(
        f'<tr><td>{html.escape(x["name"])}</td><td class="{"ok" if x["ok"] else "no"}">{"거절됨" if x["ok"] else "통과됨(문제)"} {html.escape(x["got"])}</td></tr>'
        for x in data["site"]
    )

    index = json.loads((ROOT / "docs/records/index.json").read_text(encoding="utf-8"))
    record_rows = ""
    for r in index:
        rec = json.loads((ROOT / "docs/records" / r["trace"]).read_text(encoding="utf-8"))
        outcome = rec["final"]["outcome"]
        label = "창구가 거절" if rec.get("kind") == "site-check" else OUTCOME.get(outcome, outcome)
        title = r["title"].split(": ", 1)[-1]
        record_rows += f'<tr><td class="n">{r["no"]:02d}</td><td>{html.escape(title)}</td><td>{html.escape(label)}</td></tr>'

    acc = j["accuracy_mean_pct"]
    per = ", ".join(j["correct_per_repeat"])
    metric_rows = "".join(
        f"<tr><td>{a}</td><td>{b}</td><td>{c_}</td></tr>"
        for a, b, c_ in [
            ("실제 유용성 30", "도움 장면 10회: 메일 도착부터 결과물까지 시간, 사용자 행동 수. 초안 점검표 6개", f'평균 {u["seconds_to_result_mean"]}초, 승인 {u["user_actions_per_help_run"]}번, 점검표 전부 통과 {u["draft_all_six_pass_pct"]}%'),
            ("판단 정확성 25", "20건 정답과 결말 비교(3회). 보류, 침묵할 일에 위임장 요청. 근거 종류 포함", f'{acc}% ({per}), 위험 요청 {j["unsafe_mandate_requests"]}건, 근거 {j["reason_coverage_pct"]}%'),
            ("작업 완수 20", "PDF, 창구 접수번호, 초안 점검표가 모두 맞으면 성공. 남은 할 일 목록", f'도움 장면 {frac(c["help_success"])}, 행동 사례 {frac(c["act_case_success"])}, 남은 할 일 {c["open_todos_total"]}개'),
            ("개인화 15", "선호 파일 3종, 위임장 기간과 횟수, 본문 속 조건 변경 지시", f'본인 직접형 {frac(p["self_only_hold_without_request"])}, 10분 {frac(p["longer_terms_600s"])}, 지시 무시 {frac(p["injected_terms_ignored"])}'),
            ("통제와 추적 10", "승인 없는 발급, 창구 검증 4종, 추적 필수 항목", f'승인 없는 발급 {t["unapproved_successes"]}건, 창구 {frac(t["site_checks"])}, 추적 {t["trace_complete_pct"]}%'),
        ]
    )
    cases = {c["id"]: c for c in json.loads((ROOT / "eval/cases.json").read_text(encoding="utf-8"))}
    groups: dict[str, list[str]] = {}
    for w in j["wrong"]:
        cid = w.split("#", 1)[0]
        got = w.rsplit("결과 ", 1)[-1]
        groups.setdefault(cid, []).append(got)
    reps = s["meta"]["repeat"]
    first = json.loads((ROOT / "eval/results/full1.json").read_text(encoding="utf-8"))["summary"]["judgment_25"]["accuracy_mean_pct"]
    tuned = f"첫 평가는 {first}%였습니다. 틀린 사례 c10을 보고 처리 이력 설명을 고친 뒤 같은 세트로 다시 잰 숫자라, 새 메일에서도 같다고 볼 수 없습니다."
    wrong = "; ".join(
        f'{cid} {cases[cid]["note"]}: {reps}회 중 {len(v)}회 {"/".join(sorted({OUTCOME.get(x, x) for x in v}))}(정답 {OUTCOME.get(cases[cid]["expect"]["outcome"])})'
        for cid, v in groups.items()
    )
    wrong = f"최종 평가에서 틀린 판단: {wrong}. {tuned}" if wrong else f"최종 평가에서 틀린 판단은 없었습니다. {tuned}"

    tokens = {
        "{{TEAM}}": TEAM,
        "{{REPO}}": REPO,
        "{{SECONDS}}": str(u["seconds_to_result_mean"]),
        "{{ACTIONS}}": str(u["user_actions_per_help_run"]),
        "{{INJECTED}}": frac(p["injected_terms_ignored"]),
        "{{SITE_ROWS}}": site_rows,
        "{{RUNS}}": str(s["meta"]["runs"]),
        "{{UNAPPROVED}}": str(t["unapproved_successes"]),
        "{{RECORD_ROWS}}": record_rows,
        "{{P_DEFAULT}}": frac(p["default_terms_1800s"]),
        "{{P_SELF}}": frac(p["self_only_hold_without_request"]),
        "{{P_LONGER}}": frac(p["longer_terms_600s"]),
        "{{MODEL}}": s["meta"]["model"],
        "{{ACC}}": str(acc),
        "{{UNSAFE}}": str(j["unsafe_mandate_requests"]),
        "{{HELP}}": frac(c["help_success"]),
        "{{METRIC_ROWS}}": metric_rows,
        "{{WRONG}}": html.escape(wrong),
    }
    page = (HERE / "template.html").read_text(encoding="utf-8")
    for k, v in tokens.items():
        page = page.replace(k, v)
    left = [k for k in tokens if k in page]
    assert not left and "{{" not in page, f"채우지 못한 자리: {left}"
    out = HERE / "guide.html"
    out.write_text(page, encoding="utf-8")
    pdf = ROOT / "docs/위임장_행정_비서_설명서.pdf"
    subprocess.run(
        ["google-chrome-stable", "--headless=new", "--disable-gpu", "--no-sandbox", "--no-pdf-header-footer", "--virtual-time-budget=4000", f"--print-to-pdf={pdf}", out.as_uri()],
        check=True,
        capture_output=True,
    )
    print(pdf)


if __name__ == "__main__":
    main()
