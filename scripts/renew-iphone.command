#!/bin/zsh
# 더블클릭하면 최신 코드를 받아 연결된 아이폰에 필름함을 다시 설치한다 (무료 Apple ID 7일 연장).
# 처음 실행하면 바탕화면에 '필름함 다시 설치' 바로가기를 만든다.
ROOT=${0:A:h:h}   # 함수 안에서는 $0이 바뀌므로 밖에서 구한다
main() {
  cd "$ROOT" || exit 1
  local link=~/Desktop/"필름함 다시 설치.command"
  [[ -e "$link" || -L "$link" ]] || ln -s "$ROOT/scripts/renew-iphone.command" "$link"

  echo "최신 버전 확인 중…"
  git pull --ff-only -q 2>/dev/null || echo "최신 코드를 받지 못했어요. 이 Mac에 있는 버전으로 설치해요."
  ./scripts/install-iphone.sh || echo "\n설치하지 못했어요. 위 안내를 보고 다시 실행해 주세요."
  echo
  read -sk1 "?아무 키나 누르면 끝나요."
  exit
}
main
