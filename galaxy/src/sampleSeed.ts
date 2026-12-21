// 샘플 기록 채우기 (개발자 모드, 웹 sampleSeed.ts와 같음). 샘플 저장소가 비어 있을 때만 넣는다
import { db } from './data'
import { uid } from './core/types'
import { sampleData } from './core/sampleData'
import { b64ToBytes, writeBytes } from './files'
import { thumbOf } from './restore'
import { isSampleMode } from './store'
import { webTool } from './webTools'
import { wipeLocal } from './data'

let running: Promise<void> | undefined

export function seedSampleIfEmpty() {
  running ??= (async () => {
    if (!isSampleMode() || (await db.rolls.count()) > 0) return
    const set = sampleData(Date.now(), uid)
    await db.cameras.bulkAdd(set.cameras)
    await db.lenses.bulkAdd(set.lenses)
    await db.filters.bulkAdd(set.filters)
    await db.filmLots.bulkAdd(set.filmLots)
    await db.rolls.bulkAdd(set.rolls)
    await db.projects.bulkAdd(set.projects)
    // 사진: 컷 번호만 크게 적힌 주황 그림 (숨은 WebView 캔버스로 그린다)
    for (const p of set.photos) {
      for (let i = 1; i <= p.count; i++) {
        if (!isSampleMode()) return
        const bytes = b64ToBytes(await webTool<string>('sampleCard', { n: i, format: p.format }))
        const id = uid()
        const uri = writeBytes('originals', `${id}.jpg`, bytes)
        const { thumb, w, h } = await thumbOf(bytes, 'image/jpeg', id, uri)
        await db.frames.add({ id, rollId: p.rollId, index: i, thumb, takenAt: p.startAt + (i - 1) * 9e5, locationName: p.place, favorite: false, w, h, bytes: bytes.length, name: `${String(i).padStart(2, '0')}.jpg` })
        await db.originals.add({ frameId: id, rollId: p.rollId, blob: uri })
      }
    }
  })().finally(() => { running = undefined })
  return running
}

/** 샘플 기록을 처음 상태로: 샘플 저장소를 비우고 다시 채운다 */
export async function resetSample() {
  if (!isSampleMode()) return
  await running
  await wipeLocal()
  await seedSampleIfEmpty()
}
