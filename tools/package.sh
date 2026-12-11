#!/usr/bin/env bash
# 제출 폴더 만들기: 고정 커밋의 소스 ZIP, 설명서 PDF, 데모 영상(있으면 설명 영상도), 영상 대본, 실행 기록을 한 폴더에 모은다.
# 사용: tools/package.sh <제출 폴더> [영상 폴더, 기본 video2]
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
dest="${1:?제출 폴더를 주세요}"
video_dir="${2:-video2}"
mkdir -p "$dest"
cd "$root"
if [ -n "$(git status --porcelain)" ]; then
  echo "커밋하지 않은 변경이 있습니다. 먼저 커밋하세요." >&2
  exit 1
fi
commit="$(git rev-parse --short HEAD)"
git archive --format=zip --prefix="mandate-admin-agent/" -o "$dest/mandate-admin-agent_${commit}.zip" HEAD
cp "docs/위임장_비서_설명서.pdf" "$dest/"
cp "docs/video-script.md" "$dest/데모영상_대본.md"
cp "$video_dir/위임장_비서_데모.mp4" "$dest/"
explainer="explainer-clone/위임장_비서_설명영상.mp4"
[ -f "$explainer" ] || explainer="explainer-work/위임장_비서_설명영상.mp4"
extra=""
if [ -f "$explainer" ]; then
  cp "$explainer" "$dest/"
  extra="- 기술 설명 영상(선택): 위임장_비서_설명영상.mp4 (three.js, 약 1분 34초). 대회 제출 영상은 3분 이하 하나라 데모 영상을 낸다. 두 영상의 내레이션은 제작자 목소리를 복제한 합성 음성이다"
fi
mkdir -p "$dest/실행기록"
cp docs/records/*.json "$dest/실행기록/"
cat > "$dest/제출안내.md" <<INFO
# 위임장 비서 제출물 (공공 모델과 상업 모델)

- 소스: mandate-admin-agent_${commit}.zip (커밋 ${commit})
- 설명서: 위임장_비서_설명서.pdf (10쪽)
- 데모 영상: 위임장_비서_데모.mp4
- 영상 대본: 데모영상_대본.md
${extra}
- 핵심 실행 기록 14건: 실행기록/ (공공 01~06, 상업 07~14)

실행: ZIP을 풀고 \`npm ci\` 뒤 \`npm run demo -- --replay --approve\` (공공), \`npm run demo -- --replay --approve --scenario commerce\` (상업). 모델 키가 필요 없습니다. 자세한 방법은 README.md.
INFO
ls -la "$dest"
