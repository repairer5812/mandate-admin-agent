#!/usr/bin/env bash
# 제출 폴더 만들기: 고정 커밋의 소스 ZIP, 설명서 PDF, 데모 영상, 영상 대본, 실행 기록을 한 폴더에 모은다.
# 사용: tools/package.sh <제출 폴더>
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
dest="${1:?제출 폴더를 주세요}"
mkdir -p "$dest"
cd "$root"
if [ -n "$(git status --porcelain)" ]; then
  echo "커밋하지 않은 변경이 있습니다. 먼저 커밋하세요." >&2
  exit 1
fi
commit="$(git rev-parse --short HEAD)"
git archive --format=zip --prefix="mandate-admin-agent/" -o "$dest/mandate-admin-agent_${commit}.zip" HEAD
cp "docs/위임장_행정_비서_설명서.pdf" "$dest/"
cp "docs/video-script.md" "$dest/데모영상_대본.md"
cp "video-work/위임장_행정_비서_데모.mp4" "$dest/"
mkdir -p "$dest/실행기록"
cp docs/records/*.json "$dest/실행기록/"
cat > "$dest/제출안내.md" <<EOF
# 위임장 행정 비서 제출물

- 소스: mandate-admin-agent_${commit}.zip (커밋 ${commit})
- 설명서: 위임장_행정_비서_설명서.pdf (10쪽)
- 데모 영상: 위임장_행정_비서_데모.mp4
- 영상 대본: 데모영상_대본.md
- 핵심 실행 기록 6건: 실행기록/ (01 행동, 02 침묵, 03 중복, 04 보류, 05 승인 거절, 06 재사용 거절)

실행: ZIP을 풀고 \`npm ci\` 뒤 \`npm run demo -- --replay --approve\` (모델 키 없이). 자세한 방법은 README.md.
EOF
ls -la "$dest"
