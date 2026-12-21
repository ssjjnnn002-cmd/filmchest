// 아이폰 샘플 기록: 웹 core/sampleData.ts로 웹 백업 형식 JSON을 만든다 (App/FilmScan/Resources/sample.json).
// 아이폰은 넣을 때 날짜를 오늘 기준으로 옮긴다 (generatedAt과의 차이만큼).
//   node scripts/make-sample-json.mjs
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { sampleData } from '../web/src/core/sampleData.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const now = Date.now()
const set = sampleData(now, randomUUID)
const { photos, ...data } = set
const file = { kind: 'filmchest-backup-web', version: 1, from: 'sample', generatedAt: now, data, samplePhotos: photos }
writeFileSync(join(root, 'App/FilmScan/Resources/sample.json'), JSON.stringify(file, null, 1) + '\n')
console.log(`sample.json: 롤 ${data.rolls.length}개, 사진 ${photos.reduce((n, p) => n + p.count, 0)}장`)
