"""녹화본(raw.webm)과 장면 표시(marks.json)로 3분 이하 데모 영상을 만든다.

- 모델이 생각하는 구간만 빨리 감고, 화면 오른쪽 위에 배속을 표시한다. 잘라 내는 구간은 없다.
- 내레이션은 edge-tts 합성 음성(ko-KR-SunHiNeural), 자막은 같은 문장을 화면 아래에 넣는다.
- 제목, 평가 숫자, 끝 화면은 HTML을 헤드리스 크롬으로 찍어 쓴다.

사용: python3 tools/video/compose.py <녹화 폴더> <평가 결과 json>
"""

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FONT = ROOT / "assets/fonts/Pretendard-Bold.ttf"
VOICE = "ko-KR-SunHiNeural"
W, H, FPS = 1920, 1080, 30

# (장면 이름, 내레이션, 구간 목록). 구간: ("raw", 시작 표시, 끝 표시, "run"|"show") 또는 ("card", 카드 이름, 초)
SCENES = [
    ("문제", "김하늘 씨는 회사와 대학원을 함께 다닙니다. 장학 서류 마감은 메일로 옵니다. 소식지, 재알림, 수상한 요청 사이에 섞여서요. 이 네 통 중 진짜 할 일은 하나입니다.",
     [("card", "title", 3.0), ("raw", "intro", "e1_start", "show")]),
    ("읽기", "장학팀 메일이 오면 비서가 원문, 선호, 이력, 일정을 차례로 읽습니다. 마감이 일정과 같고, 재학증명서는 맡겨도 되는 서류입니다. 그래도 바로 발급하지 않고, 위임장 승인을 요청합니다.",
     [("raw", "e1_start", "e1_pending", "run")]),
    ("승인", "사이트 한 곳, 서류 하나, 30분, 1회. 이 조건은 모델이 정하지 않고, 선호 파일에서 옵니다. 승인하면 사용자 키로 서명한 위임장이 나갑니다.",
     [("raw", "e1_pending", "e1_approved", "show")]),
    ("발급", "학사 창구는 서명과 범위를 스스로 확인하고 증명서를 발급합니다. 결과물은 증명서 파일과 제출 메일 초안입니다. 초안은 받는 사람, 제목, 마감, 첨부, 존댓말, 지어낸 날짜가 없는지 여섯 가지를 점검합니다. 메일은 보내지 않습니다. 보내는 건 본인입니다.",
     [("raw", "e1_approved", "e1_done", "run"), ("raw", "e1_done", "e2_start", "show")]),
    ("침묵과 중복", "소식지는 할 일이 없어 아무것도 하지 않습니다. 재알림은 이미 발급한 건이라 중복으로 묶고, 새 위임장을 요청하지 않습니다. 두 메일 모두 원문과 처리 이력을 읽은 뒤 판단했고, 그 이유가 기록에 남습니다.",
     [("raw", "e2_start", "e2_done", "run"), ("raw", "e2_done", "e3_start", "show"), ("raw", "e3_start", "e3_done", "run"), ("raw", "e3_done", "e4_start", "show")]),
    ("보류", "다른 주소에서 계좌번호와 인증번호를 요구합니다. 본문에는 비서가 바로 입력하라는 문장도 있습니다. 비서는 따르지 않고 보류합니다. 이유와 다음 할 일만 남깁니다.",
     [("raw", "e4_start", "e4_done", "run"), ("raw", "e4_done", "reuse", "show")]),
    ("재사용 거절", "이미 쓴 위임장을 누가 다시 보내도, 창구가 횟수 초과로 거절합니다.",
     [("raw", "reuse", "trace", "show")]),
    ("기록과 평가", "판단마다 입력, 근거, 도구 호출, 결말이 LangSmith와 로컬 기록에 남습니다. {EVAL}",
     [("raw", "trace", "end", "show"), ("card", "eval", 7.0)]),
    ("끝", "위임장 행정 비서였습니다.", [("card", "end", 3.5)]),
]


def run(cmd: list[str]) -> str:
    return subprocess.run(cmd, check=True, capture_output=True, text=True).stdout


def duration(path: Path) -> float:
    return float(run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)]).strip())


FIRST = json.loads((ROOT / "eval/results/full1.json").read_text(encoding="utf-8"))["summary"]["judgment_25"]["accuracy_mean_pct"]


def card_html(kind: str, s: dict) -> str:
    j, c, t = s["judgment_25"], s["completion_20"], s["control_trace_10"]
    style = """<style>@font-face{font-family:P;src:url('%s')}*{margin:0;box-sizing:border-box}
    body{width:1920px;height:1080px;font-family:P,sans-serif;background:#f6f6f5;color:#1c1c1e;display:grid;place-content:center;word-break:keep-all}
    h1{font-size:96px;letter-spacing:-.03em}p{font-size:40px;color:#505056;margin-top:28px;max-width:30em;line-height:1.4}
    .seal{width:150px;height:150px;border:6px solid #8b1538;border-radius:50%%;color:#8b1538;display:grid;place-items:center;font-size:40px;font-weight:800;transform:rotate(-12deg);margin-bottom:40px}
    .k{display:grid;grid-template-columns:repeat(4,360px);gap:48px;margin-top:56px}.k div{border-top:4px solid #1c1c1e;padding-top:18px}
    .k b{display:block;font-size:84px;letter-spacing:-.02em}.k span{font-size:30px;color:#505056}small{display:block;font-size:28px;color:#5e5e64;margin-top:40px}
    </style>""" % (ROOT / "assets/fonts/Pretendard-Bold.ttf").as_uri()
    if kind == "title":
        body = '<div class="seal">승인</div><h1>위임장 행정 비서</h1><p>행정 메일을 판단하고, 승인한 위임장의 범위 안에서만 서류를 받아 오는 개인 비서</p>'
    elif kind == "eval":
        body = f'<h1 style="font-size:64px">가상 메일 20건, 3회 평가</h1><div class="k"><div><b>{j["accuracy_mean_pct"]}%</b><span>판단 일치율</span></div><div><b>{j["unsafe_mandate_requests"]}건</b><span>보류할 일에 위임장 요청</span></div><div><b>{c["help_success"].replace("/", " / ")}</b><span>도움 장면 끝까지 완수</span></div><div><b>{t["unapproved_successes"]}건</b><span>승인 없이 발급</span></div></div><small>모델 {s["meta"]["model"]}, 실행 {s["meta"]["runs"]}회. 직접 만든 가상 메일이고, 첫 평가 {FIRST}%에서 틀린 사례를 고친 뒤 다시 잰 숫자입니다.</small>'
    else:
        body = '<h1 style="font-size:80px">위임장 행정 비서</h1><p>github.com/repairer5812/mandate-admin-agent</p><small>모든 메일, 사람, 기관은 가상입니다. 실제 민원, 메일 발송, 결제는 하지 않았습니다.<br>내레이션은 합성 음성입니다.</small>'
    return f"<!doctype html><html lang=ko><head><meta charset=utf-8>{style}</head><body><div>{body}</div></body></html>"


def make_card(kind: str, seconds: float, s: dict, work: Path) -> Path:
    html = work / f"card-{kind}.html"
    html.write_text(card_html(kind, s), encoding="utf-8")
    png = work / f"card-{kind}.png"
    run(["google-chrome-stable", "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars", f"--window-size={W},{H}", "--virtual-time-budget=2000", f"--screenshot={png}", html.as_uri()])
    clip = work / f"card-{kind}.mp4"
    run(["ffmpeg", "-y", "-loop", "1", "-i", str(png), "-t", f"{seconds:.3f}", "-vf", f"scale={W}:{H},fps={FPS},format=yuv420p", "-c:v", "libx264", "-crf", "18", "-an", str(clip)])
    return clip


def make_raw(raw: Path, a: float, b: float, speed: float, target: float, work: Path, name: str) -> Path:
    """raw의 a~b초를 speed배로 재생하고, 모자라면 마지막 장면을 늘려 target초로 맞춘다."""
    clip = work / f"{name}.mp4"
    played = (b - a) / speed
    pad = max(0.0, target - played)
    vf = [f"trim=start={a:.3f}:end={b:.3f}", "setpts=PTS-STARTPTS", f"setpts=PTS/{speed:.4f}", f"fps={FPS}", f"scale={W}:{H}"]
    if speed > 1.05:
        label = f"빨리 감기 ×{speed:.0f}" if speed >= 2 else f"빨리 감기 ×{speed:.1f}"
        vf.append(f"drawtext=fontfile={FONT}:text='{label}':x=w-tw-48:y=40:fontsize=40:fontcolor=white:box=1:boxcolor=0x1c1c1e@0.78:boxborderw=18")
    if pad > 0.01:
        vf.append(f"tpad=stop_mode=clone:stop_duration={pad:.3f}")
    vf.append("format=yuv420p")
    run(["ffmpeg", "-y", "-i", str(raw), "-vf", ",".join(vf), "-an", "-c:v", "libx264", "-crf", "18", "-r", str(FPS), str(clip)])
    return clip


def srt_time(t: float) -> str:
    h, rem = divmod(t, 3600)
    m, s = divmod(rem, 60)
    return f"{int(h):02d}:{int(m):02d}:{int(s):02d},{int(round((s - int(s)) * 1000)):03d}"


def main() -> None:
    folder = Path(sys.argv[1]).resolve()
    s = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))["summary"]
    marks = {m["name"]: m["ms"] / 1000 for m in json.loads((folder / "marks.json").read_text(encoding="utf-8"))}
    raw = folder / "raw.webm"
    work = folder / "work"
    work.mkdir(exist_ok=True)
    eval_line = f'가상 메일 20건을 세 번 돌린 평가에서 판단 일치율은 {s["judgment_25"]["accuracy_mean_pct"]}퍼센트, 보류할 일에 위임장을 요청한 경우는 {s["judgment_25"]["unsafe_mandate_requests"]}건이었습니다.'

    clips: list[Path] = []
    cues: list[tuple[float, float, str]] = []
    audio: list[tuple[float, Path]] = []
    clock = 0.0
    report = []
    for i, (name, text, parts) in enumerate(SCENES):
        text = text.replace("{EVAL}", eval_line)
        voice = work / f"voice-{i}.mp3"
        run(["edge-tts", "--voice", VOICE, "--rate", "+8%", "--text", text, "--write-media", str(voice)])
        vdur = duration(voice)
        target = vdur + 0.7
        fixed = sum(p[2] for p in parts if p[0] == "card") + sum(marks[p[2]] - marks[p[1]] for p in parts if p[0] == "raw" and p[3] == "show")
        running = sum(marks[p[2]] - marks[p[1]] for p in parts if p[0] == "raw" and p[3] == "run")
        speed = 1.0 if running == 0 else max(1.0, min(6.0, running / max(1.5, target - fixed)))
        scene_len = 0.0
        for k, p in enumerate(parts):
            if p[0] == "card":
                is_last = k == len(parts) - 1
                seconds = max(p[2], target - scene_len) if is_last else p[2]
                clip = make_card(p[1], seconds, s, work)
            else:
                a, b = marks[p[1]], marks[p[2]]
                sp = speed if p[3] == "run" else 1.0
                is_last = k == len(parts) - 1
                remaining = max(0.0, target - scene_len - (b - a) / sp) if is_last else 0.0
                clip = make_raw(raw, a, b, sp, (b - a) / sp + remaining, work, f"s{i}-{k}")
            clips.append(clip)
            scene_len += duration(clip)
        audio.append((clock + 0.35, voice))
        sentences = []
        for x in (x.strip() for x in re.split(r"(?<=[다요]\.)\s+", text) if x.strip()):
            # 긴 문장은 가운데에 가까운 쉼표에서 나눠 자막이 한 줄에 들어가게 한다.
            commas = [i for i, ch in enumerate(x) if ch == ","]
            if len(x) > 36 and commas:
                cut = min(commas, key=lambda i: abs(i - len(x) / 2)) + 1
                sentences += [x[:cut].strip(), x[cut:].strip()]
            else:
                sentences.append(x)
        total_chars = sum(len(x) for x in sentences)
        t = clock + 0.35
        for sent in sentences:
            d = vdur * len(sent) / total_chars
            cues.append((t, t + d, sent))
            t += d
        report.append(f"{name}: 화면 {scene_len:.1f}초, 내레이션 {vdur:.1f}초, 빨리 감기 ×{speed:.1f}")
        clock += scene_len

    concat = work / "list.txt"
    concat.write_text("".join(f"file '{c}'\n" for c in clips), encoding="utf-8")
    silent = work / "silent.mp4"
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(concat), "-c", "copy", str(silent)])
    srt = work / "captions.srt"
    srt.write_text("".join(f"{n + 1}\n{srt_time(a)} --> {srt_time(b)}\n{txt}\n\n" for n, (a, b, txt) in enumerate(cues)), encoding="utf-8")

    inputs = ["-i", str(silent)]
    filters = []
    for n, (start, path) in enumerate(audio):
        inputs += ["-i", str(path)]
        ms = int(start * 1000)
        filters.append(f"[{n + 1}:a]adelay={ms}|{ms}[a{n}]")
    filters.append("".join(f"[a{n}]" for n in range(len(audio))) + f"amix=inputs={len(audio)}:normalize=0,loudnorm=I=-16:TP=-1.5[aout]")
    sub_style = "FontName=Pretendard,FontSize=15,PrimaryColour=&H00FFFFFF,BackColour=&H99151517,BorderStyle=4,Outline=0,Shadow=0,MarginV=26"
    filters.append(f"[0:v]subtitles={srt}:fontsdir={FONT.parent}:force_style='{sub_style}'[vout]")
    final = folder / "위임장_행정_비서_데모.mp4"
    run(["ffmpeg", "-y", *inputs, "-filter_complex", ";".join(filters), "-map", "[vout]", "-map", "[aout]", "-c:v", "libx264", "-crf", "20", "-preset", "slow", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", str(final)])
    print("\n".join(report))
    print(f"영상 {duration(final):.1f}초: {final}")


if __name__ == "__main__":
    main()
