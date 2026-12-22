import { stableId } from './stableId'
import { db, restoreRoll } from '../db'
import { guessRollFromMeta, readFilmchestMark, readPhotoInfo, rollPatchFromPhotos } from './exif'
import { allFilms, filmDisplayName } from './films'
import { uid } from './types'
import { thumbnail } from './importer'
import type { Roll } from './types'

/** 이 앱이 저장한 사진의 표식으로 롤을 다시 만든다. */
export async function restorePhotos(files: File[]) {
  const known = new Map((await db.rolls.toArray()).map((r) => [r.id.toLowerCase(), r.id]))
  const groups = new Map<string, { frame: number; blob: Blob; info: ReturnType<typeof readPhotoInfo> }[]>()
  // 표식이 없는 사진: 사진 정보로 짐작한 롤 (같은 카메라·필름·날짜끼리)
  const guessed = new Map<string, Partial<Roll>>()
  const hash = (s: string) => { let h = 5381; for (const c of s) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36) }
  for (const file of files) {
    const data = new Uint8Array(await file.arrayBuffer())
    const blob = new Blob([data], { type: file.type || 'image/jpeg' })
    const mark = readFilmchestMark(data)
    // 아이폰은 롤 id를 대문자로 적는다: 이 기기에 있는 같은 롤(소문자 id)에 붙인다
    let rollId = mark ? (known.get(mark.rollId.toLowerCase()) ?? mark.rollId) : undefined
    let frame = mark?.frame
    if (!mark) {
      const g = guessRollFromMeta(data)
      if (!g) continue
      rollId = stableId(`meta-${hash(g.key)}`)
      if (!guessed.has(rollId)) {
        const film = g.film ? allFilms().find((f) => filmDisplayName(f) === g.film) : undefined
        guessed.set(rollId, {
          filmId: film?.id ?? '', cameraBrand: g.make, cameraModel: g.model, frameCount: g.frameCount,
          loadedAt: g.date ?? Date.now(), days: g.date ? [{ id: uid(), startedAt: g.date, startFrame: 1 }] : [],
        })
      }
      frame = g.frame ?? (groups.get(rollId)?.length ?? 0) + 1
    }
    const list = groups.get(rollId!) ?? []
    list.push({ frame: frame!, blob, info: readPhotoInfo(data) })
    groups.set(rollId!, list)
  }
  let rolls = 0
  let frames = 0
  for (const [rollId, items] of groups) {
    let roll = await db.rolls.get(rollId)
    if (roll?.deletedAt) await restoreRoll(rollId)
    if (!roll) {
      const created: Roll = {
        id: rollId, filmId: '', status: 'imported', loadedAt: Date.now(),
        days: [], locations: [], favorite: false, isArchive: true, frameCount: items.length,
        ...guessed.get(rollId),
      }
      await db.rolls.add(created)
      roll = created
      rolls += 1
    }
    const existing = new Set((await db.frames.where('rollId').equals(rollId).toArray()).map((f) => f.index))
    const added: Parameters<typeof rollPatchFromPhotos>[1] = []
    for (const item of items) {
      if (existing.has(item.frame)) continue
      const id = uid()
      const { thumb, w, h } = await thumbnail(item.blob)
      await db.frames.add({
        id, rollId, index: item.frame, thumb, favorite: false, w, h, bytes: item.blob.size,
        takenAt: item.info.date, locationName: item.info.place,
      })
      added.push({ frame: item.frame, info: item.info, w, h, bytes: item.blob.size })
      await db.originals.add({ frameId: id, rollId, blob: item.blob })
      frames += 1
    }
    const count = Math.max(roll.frameCount ?? 0, ...items.map((item) => item.frame))
    await db.rolls.update(rollId, { ...rollPatchFromPhotos(roll, added), frameCount: count, status: 'imported' })
  }
  return { rolls, frames }
}

/** 미리보기가 비어 있는 컷: 보관한 원본으로 다시 만든다 (예전에 아이폰 Safari에서 만들지 못한 것) */
let repaired: Promise<number> | undefined
/** 켠 뒤 한 번만 (모든 사진을 훑는 일이라 1분마다 하면 끊긴다) */
export function repairThumbs() {
  return (repaired ??= repairAll().catch((e) => { repaired = undefined; throw e }))
}
async function repairAll() {
  let fixed = 0
  for (const f of await db.frames.filter((x) => !x.thumb).toArray()) {
    const original = await db.originals.get(f.id)
    if (!original) continue
    const { thumb, w, h } = await thumbnail(original.blob)
    if (!thumb) continue
    await db.frames.update(f.id, { thumb, w: f.w ?? w, h: f.h ?? h })
    fixed += 1
  }
  return fixed
}
