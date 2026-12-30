#!/bin/zsh
# 필름함을 USB(또는 같은 와이파이)로 연결한 아이폰에 설치한다.
#
#   ./scripts/install-iphone.sh          무료 Apple ID (7일마다 다시 설치, 앱 그룹 없음)
#   ./scripts/install-iphone.sh --paid   유료 개발자 계정 (앱 그룹 사용: '필름함으로 가져오기'가 앱을 바로 연다)
#
# 처음 한 번만: Xcode > Settings > Accounts 에서 Apple ID를 추가해 두어야 한다.
set -e
cd "$(dirname "$0")/.."

PAID=0
[[ "$1" == "--paid" ]] && PAID=1

# 0. Xcode 준비 확인
if ! xcodebuild -version >/dev/null 2>&1; then
  echo "Xcode를 쓸 수 없어요. App Store에서 Xcode를 설치하고 한 번 연 뒤, 터미널에서 아래를 실행해 주세요."
  echo "  sudo xcode-select -s /Applications/Xcode.app && sudo xcodebuild -license accept"
  exit 1
fi

# 1. 연결된 아이폰 (연결 기록만 남은 폰은 빼고, 케이블로 꽂은 폰을 먼저 고른다)
JSON=$(mktemp)
json() { osascript -l JavaScript -e "ObjC.import('Foundation'); function run(a) { const d = JSON.parse(\$.NSString.stringWithContentsOfFileEncodingError(a[0], 4, null).js); $1 }" "$JSON" 2>/dev/null }
xcrun devicectl list devices --json-output "$JSON" >/dev/null 2>&1 || true
DEVICE=$(json '
  const l = (d.result?.devices ?? []).filter((x) => x.hardwareProperties?.platform === "iOS"
    && x.hardwareProperties?.reality === "physical" && x.connectionProperties?.tunnelState !== "unavailable")
  const p = l.find((x) => x.connectionProperties?.transportType === "wired") ?? l[0]
  return p ? p.hardwareProperties.udid + " " + (p.deviceProperties?.name ?? "iPhone") : ""' || true)
if [[ -z "$DEVICE" ]]; then
  rm -f "$JSON"
  echo "연결된 아이폰을 찾지 못했어요. 케이블로 연결하고 잠금을 푼 뒤, 아이폰에서 '이 컴퓨터를 신뢰'를 눌러 주세요."
  echo "(설정 > 개인정보 보호 및 보안 > 개발자 모드 도 켜져 있어야 해요)"
  exit 1
fi
UDID=${DEVICE%% *}
NAME=${DEVICE#* }

# 2. 서명 팀 (이 Mac의 개발 인증서와 Xcode에 로그인한 Apple ID에서 찾는다)
# 인증서가 아직 없어도 된다 (빌드할 때 Xcode가 만든다)
TEAMS=($(
  security find-certificate -a -c "Apple Development" -p 2>/dev/null | awk '/BEGIN/{c=""} {c=c $0 "\n"} /END/{print c | "openssl x509 -noout -subject 2>/dev/null"; close("openssl x509 -noout -subject 2>/dev/null")}' \
    | sed -n 's/.*OU *= *\([A-Z0-9]\{10\}\).*/\1/p'
  defaults read com.apple.dt.Xcode IDEProvisioningTeamByIdentifier 2>/dev/null | sed -n 's/.*teamID = "\{0,1\}\([A-Z0-9]\{10\}\)"\{0,1\};.*/\1/p'
))
if [[ -z "$TEAM" && ${#TEAMS} -eq 0 ]]; then
  rm -f "$JSON"
  echo "Xcode에 로그인한 Apple ID를 찾지 못했어요."
  echo "Xcode > Settings > Accounts 에서 Apple ID를 추가하고, 'Manage Certificates…'에서 Apple Development 인증서를 만든 뒤 다시 실행해 주세요."
  exit 1
fi

# 폰에 이미 깔린 필름함과 같은 Apple ID로 서명해야 기록이 이어진다.
# 다른 Apple ID면 기록이 빈 앱이 하나 더 생기므로 멈춘다 (그래도 설치하려면 TEAM=팀ID 를 붙여 실행)
if [[ -z "$TEAM" && -z "$BUNDLE_ID_PREFIX" ]]; then
  : > "$JSON"
  if ! xcrun devicectl device info apps --device "$UDID" --json-output "$JSON" >/dev/null 2>&1; then
    rm -f "$JSON"
    echo "아이폰에 깔린 앱을 확인하지 못했어요. 아이폰 잠금을 풀고 다시 실행해 주세요."
    exit 1
  fi
  ON_PHONE=($(json 'return (d.result?.apps ?? []).map((x) => /^kr\.filmchest\.([a-z0-9]{10})$/.exec(x.bundleIdentifier ?? "")?.[1]?.toUpperCase()).filter(Boolean).join(" ")' || true))
  for t in $ON_PHONE; do (( ${TEAMS[(Ie)$t]} )) && { TEAM=$t; break; }; done
  if [[ -z "$TEAM" && ${#ON_PHONE} -gt 0 ]]; then
    rm -f "$JSON"
    echo "멈췄어요: 폰의 필름함은 다른 Apple ID로 설치한 앱이에요."
    echo "이대로 설치하면 기록이 빈 필름함이 하나 더 생겨요."
    echo "Xcode > Settings > Accounts 에 처음 설치할 때 쓴 Apple ID를 추가하고 다시 실행해 주세요."
    exit 1
  fi
fi
rm -f "$JSON"
[[ -z "$TEAM" ]] && TEAM=${TEAMS[1]}

# 3. 번들 ID: 다른 사람과 겹치지 않게 팀 ID를 붙인다 (한 번 정하면 계속 같은 값)
PREFIX=${BUNDLE_ID_PREFIX:-kr.filmchest.$(echo "$TEAM" | tr 'A-Z' 'a-z')}
if (( PAID )); then
  ENT_APP="App/Config/FilmScan-iOS.entitlements"; ENT_SHARE="App/Config/FilmScanShare.entitlements"
else
  ENT_APP="App/Config/Free.entitlements"; ENT_SHARE="App/Config/Free.entitlements"
fi

# 무료 계정 프로필은 7일짜리인데, Xcode는 아직 남은 프로필을 그대로 다시 쓴다.
# 6일 안에 끝나는 이 앱 프로필은 치워서 새로 받게 한다 (안 그러면 설치 다음 날 만료될 수 있다)
PROFILES=~/Library/Developer/Xcode/UserData/Provisioning\ Profiles
SOON=$(( $(date +%s) + 6 * 86400 ))
for f in $PROFILES/*.mobileprovision(N); do
  P=$(security cms -D -i "$f" 2>/dev/null) || continue
  [[ "$(plutil -extract Name raw -o - - <<< "$P")" == *"$PREFIX"* ]] || continue
  END=$(date -j -u -f "%Y-%m-%dT%H:%M:%SZ" "$(plutil -extract ExpirationDate raw -o - - <<< "$P")" +%s 2>/dev/null) || continue
  (( END < SOON )) && rm -f "$f"
done

# 예전에 빌드한 앱이 남아 있으면 빌드가 실패해도 그게 설치되므로 먼저 치운다
rm -rf .build/device/Build/Products/Release-iphoneos/Filmchest.app

echo "→ $NAME 에 설치합니다 (팀 $TEAM, 번들 $PREFIX$( (( PAID )) || echo ', 무료 계정'))"
xcodebuild -project FilmScan.xcodeproj -scheme FilmScan -configuration Release \
  -destination "id=$UDID" -derivedDataPath .build/device \
  -allowProvisioningUpdates -allowProvisioningDeviceRegistration \
  DEVELOPMENT_TEAM="$TEAM" BUNDLE_ID_PREFIX="$PREFIX" \
  APP_ENTITLEMENTS="$ENT_APP" SHARE_ENTITLEMENTS="$ENT_SHARE" \
  build | grep -E "error:|warning: .*[Ss]ign|BUILD" || true

APP=.build/device/Build/Products/Release-iphoneos/Filmchest.app
[[ -d "$APP" ]] || { echo "빌드에 실패했어요. 위 오류를 확인해 주세요."; exit 1; }

xcrun devicectl device install app --device "$UDID" "$APP"
xcrun devicectl device process launch --device "$UDID" "$PREFIX" >/dev/null 2>&1 || \
  echo "설치는 됐어요. 처음 실행이 막히면 아이폰 설정 > 일반 > VPN 및 기기 관리 에서 개발자 앱을 '신뢰'해 주세요."
END=$(security cms -D -i "$APP/embedded.mobileprovision" 2>/dev/null | plutil -extract ExpirationDate raw -o - - 2>/dev/null) || true
[[ -n "$END" ]] && END=$(date -j -r "$(date -j -u -f "%Y-%m-%dT%H:%M:%SZ" "$END" +%s)" "+%-m월 %-d일 %H:%M") || true
echo "✓ 설치 완료${END:+ · $END 까지 쓸 수 있어요}"
