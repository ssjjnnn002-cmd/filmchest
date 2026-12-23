// 앱 버전을 올린다. 배포하거나 아이폰에 새 코드를 설치하기 전에 늘 먼저 실행한다 (같은 숫자로는 배포가 막힌다: check-version.mjs)
// 규칙 A.B.C (사용자 결정 2026-12-23, 유의적 버전 semver.org 2.0.0과 같은 구조)
//   A 대규모 업데이트   node scripts/bump-version.mjs major   1.6.4 → 2.0.0
//   B 신규 기능 추가    node scripts/bump-version.mjs minor   1.6.4 → 1.7.0
//   C 버그 수정         node scripts/bump-version.mjs patch   1.6.4 → 1.6.5
// 앞자리가 오르면 뒤는 0. 소수가 아니라 따로 세는 숫자 (1.9.0 다음은 1.10.0). 기능과 버그 수정이 같이 있으면 B.
// 한 번 낸 버전은 고쳐 다시 내지 않고 새 숫자로 낸다. 숫자를 직접 적을 수는 없다.
// 그다음 web/src/core/releaseNotes.json 맨 위에 같은 버전의 '새로워진 점'을 적고 다시 sync 한다.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')
const now = JSON.parse(read('galaxy/app.json')).expo
const [a, b, c] = now.version.split('.').map(Number)
const next = { major: `${a + 1}.0.0`, minor: `${a}.${b + 1}.0`, patch: `${a}.${b}.${c + 1}` }[process.argv[2]]
if (!next) {
  console.error('무엇을 바꿨는지 적어 주세요: major(대규모 업데이트) · minor(신규 기능 추가) · patch(버그 수정)')
  process.exit(1)
}
const code = now.android.versionCode + 1

const edit = (p, pairs) => {
  let s = read(p)
  for (const [re, to] of pairs) {
    if (!s.match(re)) throw new Error(`${p}에서 버전을 못 찾음`)
    s = s.replace(re, to)
  }
  writeFileSync(join(root, p), s)
}
edit('web/vite.config.ts', [[/(__APP_VERSION__: JSON\.stringify\(')[^']+/, `$1${next}`]])
edit('galaxy/app.json', [[/("version": ")[^"]+/, `$1${next}`], [/("versionCode": )\d+/, `$1${code}`]])
edit('FilmScan.xcodeproj/project.pbxproj', [[/(MARKETING_VERSION = )[^;]+/g, `$1${next}`]])
edit('galaxy/src/core/version.ts', [[/(APP_VERSION = ')[^']+/, `$1${next}`]])
// 깃에 없는 안드로이드 폴더 (이 컴퓨터에 있을 때만)
if (existsSync(join(root, 'galaxy/android/app/build.gradle')))
  edit('galaxy/android/app/build.gradle', [[/(versionCode )\d+/, `$1${code}`], [/(versionName ")[^"]+/, `$1${next}`]])
console.log(`${now.version} → ${next} (안드로이드 ${code})`)
