// 배포 전 확인: 세 앱 버전이 같은지, 새로워진 점을 적었는지, 이미 올라간 숫자보다 큰지. 하나라도 어긋나면 멈춘다.
//   node scripts/check-version.mjs web | galaxy
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')
const stop = (m) => { console.error(`✗ ${m}`); process.exit(1) }
const num = (v) => v.split('.').reduce((n, x) => n * 1000 + Number(x), 0)
const target = process.argv[2]
if (target !== 'web' && target !== 'galaxy') stop('web 또는 galaxy를 적어 주세요')

const v = JSON.parse(read('galaxy/app.json')).expo.version
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(v)) stop(`버전은 A.B.C 숫자 세 개여야 해요: ${v}`)
const all = {
  웹: read('web/vite.config.ts').match(/__APP_VERSION__: JSON\.stringify\('([^']+)/)?.[1],
  갤럭시: read('galaxy/src/core/version.ts').match(/APP_VERSION = '([^']+)/)?.[1],
}
for (const m of read('FilmScan.xcodeproj/project.pbxproj').matchAll(/MARKETING_VERSION = ([^;]+)/g)) if (m[1] !== v) all['아이폰'] = m[1]
if (existsSync(join(root, 'galaxy/android/app/build.gradle'))) all['안드로이드'] = read('galaxy/android/app/build.gradle').match(/versionName "([^"]+)/)?.[1]
for (const [k, x] of Object.entries(all)) if (x !== v) stop(`버전이 서로 달라요: ${k} ${x}, 기준 ${v}`)

const notes = read('web/src/core/releaseNotes.json')
if (JSON.parse(notes)[0].version !== v) stop(`releaseNotes.json 맨 위에 ${v} 내용을 적어 주세요`)
for (const p of ['galaxy/src/core/releaseNotes.json', 'App/FilmScan/Resources/release-notes.json'])
  if (read(p) !== notes) stop('node scripts/sync-galaxy-core.mjs를 먼저 실행해 주세요')

// 지금 올라가 있는 버전 (version.json이 생기기 전 배포는 apk.json으로)
const live = async (file) => {
  const res = await fetch(`https://filmchest.pages.dev/${file}?t=${Date.now()}`)
  if (!res.ok) throw new Error(`${file} ${res.status}`)
  try { return JSON.parse(await res.text()).version } catch { return undefined }
}
let up
try { up = (target === 'web' ? await live('version.json') : undefined) ?? await live('apk.json') } catch (e) { stop(`올라간 버전을 확인하지 못했어요 (${e.message})`) }
if (!up) stop('올라간 버전을 알 수 없어요')
if (num(v) <= num(up)) stop(`${v}은 이미 올라간 버전(${up})보다 크지 않아요. node scripts/bump-version.mjs major|minor|patch로 올려 주세요`)
console.log(`✓ 버전 ${up} → ${v}`)
