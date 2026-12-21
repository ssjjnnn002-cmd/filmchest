// 샘플 기록 채우기 (개발자 모드). 샘플 저장소가 비어 있을 때만 넣는다
import { db } from './db'
import { uid } from './core/types'
import { sampleData } from './core/sampleData'
import { sampleCardBlob } from './core/sampleCard'
import { thumbnail } from './core/importer'
import { isSampleMode } from './core/sampleMode'

export async function seedSampleIfEmpty() {
  if (!isSampleMode() || (await db.rolls.count()) > 0) return
  const set = sampleData(Date.now(), uid)
  await db.transaction('rw', [db.cameras, db.lenses, db.filters, db.filmLots, db.rolls, db.projects], async () => {
    await db.cameras.bulkAdd(set.cameras)
    await db.lenses.bulkAdd(set.lenses)
    await db.filters.bulkAdd(set.filters)
    await db.filmLots.bulkAdd(set.filmLots)
    await db.rolls.bulkAdd(set.rolls)
    await db.projects.bulkAdd(set.projects)
  })
  // 사진: 컷 번호만 크게 적힌 주황 그림
  for (const p of set.photos) {
    for (let i = 1; i <= p.count; i++) {
      const blob = await sampleCardBlob(i, p.format)
      const { thumb, w, h } = await thumbnail(blob)
      const id = uid()
      await db.frames.add({ id, rollId: p.rollId, index: i, thumb, takenAt: p.startAt + (i - 1) * 9e5, locationName: p.place, favorite: false, w, h, bytes: blob.size, name: `${String(i).padStart(2, '0')}.jpg` })
      await db.originals.add({ frameId: id, rollId: p.rollId, blob })
    }
  }
}

/** 샘플 기록을 처음 상태로: 샘플 저장소를 비우고 다시 채운다 */
export async function resetSample() {
  if (!isSampleMode()) return
  await Promise.all(db.tables.map((t) => t.clear()))
  await seedSampleIfEmpty()
}
