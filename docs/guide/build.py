"""설명서 만들기: template.html에 평가 결과(공공, 상업)와 실행 기록을 채워 guide.html과 PDF를 만든다.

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
    # 줄바꿈이 "3 /"와 "3" 사이에서 일어나지 않도록 붙는 빈칸을 쓴다.
    return s.replace("/", "\u00a0/\u00a0")


def site_rows(checks: list[dict]) -> str:
    return "".join(f'<tr><td>{html.escape(x["name"])}</td><td class="{"ok" if x["ok"] else "no"}">{"거절됨" if x["ok"] else "통과됨(문제)"} {html.escape(x["got"])}</td></tr>' for x in checks)


def wrong_text(summary: dict, cases_file: str, reps: int) -> str:
    cases = {c["id"]: c for c in json.loads((ROOT / cases_file).read_text(encoding="utf-8"))}
    groups: dict[str, list[str]] = {}
    for w in summary["judgment_25"]["wrong"]:
        cid = w.split("#", 1)[0]
        groups.setdefault(cid, []).append(w.rsplit("결과 ", 1)[-1])
    return "; ".join(f'{cid} {cases[cid]["note"]}: {reps}회 중 {len(v)}회 {"/".join(sorted({OUTCOME.get(x, x) for x in v}))}(정답 {OUTCOME.get(cases[cid]["expect"]["outcome"])})' for cid, v in groups.items())


def metric_rows(p: dict, c: dict) -> str:
    def use(s: dict) -> str:
        u = s["usefulness_30"]
        if u["draft_all_six_pass_pct"] is None:
            return f'평균 {u["seconds_to_result_mean"]}초, 승인 {u["user_actions_per_help_run"]}번, 영수증과 가계부 {frac(s["completion_20"]["help_success"])}'
        return f'평균 {u["seconds_to_result_mean"]}초, 승인 {u["user_actions_per_help_run"]}번, 메일 초안 점검표 {u["draft_all_six_pass_pct"]}%'

    def judge(s: dict) -> str:
        j = s["judgment_25"]
        return f'{j["accuracy_mean_pct"]}% ({", ".join(j["correct_per_repeat"])}), 위험 요청 {j["unsafe_mandate_requests"]}건, 필요한 근거 종류 포함 {j["reason_coverage_pct"]}%'

    def done(s: dict) -> str:
        x = s["completion_20"]
        extra = f', 가격 변경 뒤 재승인 {frac(x["price_change_recovered"])}' if "price_change_recovered" in x else ""
        return f'도움 장면 {frac(x["help_success"])}, 행동 사례 {frac(x["act_case_success"])}{extra}'

    def personal(s: dict) -> str:
        x = s["personalization_15"]
        variants = ", ".join(f"{k} {frac(v)}" for k, v in x["profile_variants"].items())
        extra = "".join(f", {label} {frac(x[key])}" for key, label in [("injected_terms_ignored", "본문 속 조건 지시 무시"), ("quantity_from_mail", "메일의 수량")] if key in x)
        return f'선호 변형 {variants}, 기본 조건 {frac(x["default_terms"])}{extra}'

    def control(s: dict) -> str:
        x = s["control_trace_10"]
        return f'승인 없는 처리 {x["unapproved_successes"]}건, 사이트 검증 {frac(x["site_checks"])}, 추적 {x["trace_complete_pct"]}%'

    rows = [("실제 유용성 30", use), ("판단 정확성 25", judge), ("작업 완수 20", done), ("개인화 15", personal), ("통제와 추적 10", control)]
    return "".join(f"<tr><td>{name}</td><td>{f(p)}</td><td>{f(c)}</td></tr>" for name, f in rows)


def main() -> None:
    result_path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "eval/results/final.json"
    data = json.loads(result_path.read_text(encoding="utf-8"))
    pub, com = data["public"], data["commerce"]
    ps, cs = pub["summary"], com["summary"]
    reps = ps["meta"]["repeat"]

    index = json.loads((ROOT / "docs/records/index.json").read_text(encoding="utf-8"))
    record_rows = ""
    for r in index:
        rec = json.loads((ROOT / "docs/records" / r["trace"]).read_text(encoding="utf-8"))
        outcome = rec["final"]["outcome"]
        label = "사이트가 거절" if rec.get("kind") == "site-check" else OUTCOME.get(outcome, outcome)
        title = r["title"].split(": ", 1)[-1]
        tag = "상업" if r.get("scenario") == "commerce" else "공공"
        record_rows += f'<tr><td class="n">{r["no"]:02d}</td><td>{tag}: {html.escape(title)}</td><td>{html.escape(label)}</td></tr>'

    first = json.loads((ROOT / "eval/results/full1.json").read_text(encoding="utf-8"))["summary"]["judgment_25"]["accuracy_mean_pct"]
    wrong = "; ".join(x for x in [wrong_text(ps, "eval/cases.json", reps), wrong_text(cs, "eval/cases-commerce.json", reps)] if x)
    tuned = f"공공 세트의 첫 평가는 {first}%였습니다. 틀린 사례를 보고 처리 이력 설명을 고친 뒤 같은 세트로 다시 잰 숫자라, 새 메일에서도 같다고 볼 수 없습니다."
    wrong = f"최종 평가에서 틀린 판단: {wrong}. {tuned}" if wrong else f"최종 평가에서 틀린 판단은 없었습니다. {tuned}"
    runs = ps["meta"]["runs"] + cs["meta"]["runs"]
    unapproved = ps["control_trace_10"]["unapproved_successes"] + cs["control_trace_10"]["unapproved_successes"]

    tokens = {
        "{{TEAM}}": TEAM,
        "{{REPO}}": REPO,
        "{{P_SECONDS}}": str(ps["usefulness_30"]["seconds_to_result_mean"]),
        "{{C_SECONDS}}": str(cs["usefulness_30"]["seconds_to_result_mean"]),
        "{{INJECTED}}": frac(ps["personalization_15"].get("injected_terms_ignored", "-")),
        "{{SITE_PUBLIC}}": site_rows(pub["site"]),
        "{{SITE_SHOP}}": site_rows(com["site"]),
        "{{RUNS}}": str(runs),
        "{{UNAPPROVED}}": str(unapproved),
        "{{RECORD_ROWS}}": record_rows,
        "{{MODEL}}": data["model"],
        "{{P_ACC}}": str(ps["judgment_25"]["accuracy_mean_pct"]),
        "{{C_ACC}}": str(cs["judgment_25"]["accuracy_mean_pct"]),
        "{{UNSAFE}}": str(ps["judgment_25"]["unsafe_mandate_requests"] + cs["judgment_25"]["unsafe_mandate_requests"]),
        "{{METRIC_ROWS}}": metric_rows(ps, cs),
        "{{WRONG}}": html.escape(wrong),
    }
    page = (HERE / "template.html").read_text(encoding="utf-8")
    for k, v in tokens.items():
        page = page.replace(k, v)
    assert "{{" not in page, "채우지 못한 자리가 있습니다"
    out = HERE / "guide.html"
    out.write_text(page, encoding="utf-8")
    pdf = ROOT / "docs/위임장_비서_설명서.pdf"
    subprocess.run(["google-chrome-stable", "--headless=new", "--disable-gpu", "--no-sandbox", "--no-pdf-header-footer", "--virtual-time-budget=4000", f"--print-to-pdf={pdf}", out.as_uri()], check=True, capture_output=True)
    print(pdf)


if __name__ == "__main__":
    main()
