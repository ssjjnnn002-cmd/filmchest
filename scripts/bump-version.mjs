// 앱 버전을 올린다. 배포하거나 아이폰에 새 코드를 설치하기 전에 늘 먼저 실행한다 (같은 숫자로는 배포가 막힌다: check-version.mjs)
//   node scripts/bump-version.mjs          끝자리 +1 (고침)
//   node scripts/bump-version.mjs 1.7.0    숫자 지정 (새 기능)
// 그다음 web/src/core/releaseNotes.json 맨 위에 같은 버전의 '새로워진 점'을 적고 다시 sync 한다.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')
const now = JSON.parse(read('galaxy/app.json')).expo
const [a, b, c] = now.version.split('.').map(Number)
const next = process.argv[2] ?? `${a}.${b}.${c + 1}`
if (!/^\d+\.\d+\.\d+$/.test(next)) throw new Error('버전은 1.6.0처럼 적어요')
const num = (v) => v.split('.').reduce((n, x) => n * 1000 + Number(x), 0)
if (num(next) <= num(now.version)) throw new Error(`지금(${now.version})보다 큰 숫자여야 해요`)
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
