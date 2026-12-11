"""설명 영상 합치기: 프레임(jpg) → 영상, 장면마다 내레이션, 자막.

사용: python3 tools/explainer/compose.py <작업 폴더> <출력 mp4>
"""

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FONT_DIR = ROOT / "assets/fonts"


def srt_time(t: float) -> str:
    h, rem = divmod(t, 3600)
    m, s = divmod(rem, 60)
    return f"{int(h):02d}:{int(m):02d}:{int(s):02d},{int(round((s - int(s)) * 1000)):03d}"


def main() -> None:
    work = Path(sys.argv[1]).resolve()
    out = Path(sys.argv[2]).resolve()
    scenes = json.loads((work / "scenes.json").read_text(encoding="utf-8"))
    narration = {n["key"]: n for n in json.loads((work / "narration.json").read_text(encoding="utf-8"))}
    silent = work / "silent.mp4"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-framerate", "30", "-i", str(work / "frames/f%05d.jpg"), "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", str(silent)], check=True)
    cues = []
    inputs = ["-i", str(silent)]
    filters = []
    for i, sc in enumerate(scenes):
        n = narration[sc["key"]]
        start = sc["start"] + 0.35
        inputs += ["-i", str(work / n["file"])]
        ms = int(start * 1000)
        filters.append(f"[{i + 1}:a]adelay={ms}|{ms}[a{i}]")
        sentences = []
        for x in (x.strip() for x in re.split(r"(?<=[다요]\.)\s+", n["text"]) if x.strip()):
            commas = [k for k, ch in enumerate(x) if ch == ","]
            if len(x) > 34 and commas:
                cut = min(commas, key=lambda k: abs(k - len(x) / 2)) + 1
                sentences += [x[:cut].strip(), x[cut:].strip()]
            else:
                sentences.append(x)
        total = sum(len(x) for x in sentences)
        t = start
        for x in sentences:
            d = n["dur"] * len(x) / total
            cues.append((t, t + d, x))
            t += d
    srt = work / "captions.srt"
    srt.write_text("".join(f"{k + 1}\n{srt_time(a)} --> {srt_time(b)}\n{x}\n\n" for k, (a, b, x) in enumerate(cues)), encoding="utf-8")
    filters.append("".join(f"[a{i}]" for i in range(len(scenes))) + f"amix=inputs={len(scenes)}:normalize=0,loudnorm=I=-16:TP=-1.5[aout]")
    style = "FontName=Pretendard,FontSize=15,PrimaryColour=&H00FFFFFF,BackColour=&H99151517,BorderStyle=4,Outline=0,Shadow=0,MarginV=26"
    filters.append(f"[0:v]subtitles={srt}:fontsdir={FONT_DIR}:force_style='{style}'[vout]")
    subprocess.run(["ffmpeg", "-y", "-v", "error", *inputs, "-filter_complex", ";".join(filters), "-map", "[vout]", "-map", "[aout]", "-c:v", "libx264", "-crf", "20", "-preset", "slow", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", str(out)], check=True)
    print(out)


if __name__ == "__main__":
    main()
