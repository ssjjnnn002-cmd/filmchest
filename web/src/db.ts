import { addTomb, type Tombs } from './core/syncMerge'
import { getPref, setPref } from './platform'
import { isSampleMode } from './core/sampleMode'
import Dexie, { type Table } from 'dexie'
import type { Camera, FilmLot, Frame, GearFilter, Lens, Original, Project, Roll } from './core/types'
import type { CustomFilmRow } from './core/films'

/** 브라우저 안(IndexedDB)에만 저장. 서버로 아무것도 보내지 않는다. */
class FilmchestDB extends Dexie {
  cameras!: Table<Camera, string>
  lenses!: Table<Lens, string>
  rolls!: Table<Roll, string>
  frames!: Table<Frame, string>
  originals!: Table<Original, string>
  zipQueue!: Table<ZipQueueRow, string>
  customFilms!: Table<CustomFilmRow, string>
  cameraPhotos!: Table<CameraPhotoRow, string>
  projects!: Table<Project, string>
  filters!: Table<GearFilter, string>
  filmLots!: Table<FilmLot, string>

  constructor() {
    // 샘플 기록(개발자 모드)은 따로 둔 저장소
    super(isSampleMode() ? 'filmchest-sample' : 'filmchest')
    this.version(1).stores({
      cameras: 'id, sortOrder, createdAt',
      lenses: 'id, mount, createdAt',
      rolls: 'id, cameraId, status, loadedAt, filmId',
      frames: 'id, rollId, [rollId+index]',
      originals: 'frameId, rollId',
    })
    this.version(2).stores({
      cameras: 'id, sortOrder, createdAt',
      lenses: 'id, mount, createdAt',
      rolls: 'id, cameraId, status, loadedAt, filmId',
      frames: 'id, rollId, [rollId+index]',
      originals: 'frameId, rollId',
      zipQueue: 'id, addedAt',
    })
    this.version(3).stores({
      cameras: 'id, sortOrder, createdAt',
      lenses: 'id, mount, createdAt',
      rolls: 'id, cameraId, status, loadedAt, filmId',
      frames: 'id, rollId, [rollId+index]',
      originals: 'frameId, rollId',
      zipQueue: 'id, addedAt',
      customFilms: 'id, createdAt',
    })
    this.version(4).stores({
      cameras: 'id, sortOrder, createdAt',
      lenses: 'id, mount, createdAt',
      rolls: 'id, cameraId, status, loadedAt, filmId',
      frames: 'id, rollId, [rollId+index]',
      originals: 'frameId, rollId',
      zipQueue: 'id, addedAt',
      customFilms: 'id, createdAt',
      cameraPhotos: 'id',
    })
    this.version(5).stores({
      cameras: 'id, sortOrder, createdAt',
      lenses: 'id, mount, createdAt',
      rolls: 'id, cameraId, status, loadedAt, filmId',
      frames: 'id, rollId, [rollId+index]',
      originals: 'frameId, rollId',
      zipQueue: 'id, addedAt',
      customFilms: 'id, createdAt',
      cameraPhotos: 'id',
      projects: 'id, createdAt',
    })
    this.version(6).stores({
      cameras: 'id, sortOrder, createdAt',
      lenses: 'id, mount, createdAt',
      rolls: 'id, cameraId, status, loadedAt, filmId',
      frames: 'id, rollId, [rollId+index]',
      originals: 'frameId, rollId',
      zipQueue: 'id, addedAt',
      customFilms: 'id, createdAt',
      cameraPhotos: 'id',
      projects: 'id, createdAt',
      filters: 'id, createdAt',
      filmLots: 'id, filmId, createdAt',
    })
  }
}

/** 기기 파일로 옮기지 못했을 때의 사진 복사본. 카메라 기록과 따로 둔다. */
export interface CameraPhotoRow {
  id: string
  blob: Blob
}

export interface ZipQueueRow {
  id: string
  name: string
  blob: Blob
  index: number
  total: number
  addedAt: number
}

export const db = new FilmchestDB()

// ───── 기기 사이 맞추기 (core/syncMerge): 고친 시각을 붙이고, 지우면 지움 표시를 남긴다.
// 드라이브에서 받은 것을 넣는 동안(applyingRemote)은 받은 시각 그대로 두고 표시도 남기지 않는다
export const SYNC_TABLES = ['cameras', 'lenses', 'filters', 'filmLots', 'customFilms', 'rolls', 'projects'] as const
let remote = 0
export async function applyingRemote<T>(fn: () => Promise<T>): Promise<T> {
  remote += 1
  try { return await fn() } finally { remote -= 1 }
}
export function readTombs(): Tombs {
  try { return JSON.parse(getPref('syncTombs', '{}')) as Tombs } catch { return {} }
}
export const writeTombs = (t: Tombs) => { if (!isSampleMode()) setPref('syncTombs', JSON.stringify(t)) }
for (const name of SYNC_TABLES) {
  const t = db.table(name)
  t.hook('creating', (_pk, obj) => { if (!remote) (obj as { updatedAt?: number }).updatedAt = Date.now() })
  t.hook('updating', () => (remote ? undefined : { updatedAt: Date.now() }))
  t.hook('deleting', (pk) => { if (!remote) writeTombs(addTomb(readTombs(), name, pk)) })
}

export const kept = (r: { deletedAt?: number }) => !r.deletedAt
export const cameraKept = (c: { deletedAt?: number }) => !c.deletedAt
const day = 24 * 60 * 60 * 1000

/** 롤마다 사진이 몇 장인지. 사진(썸네일)은 읽지 않고 색인만 본다 */
export async function frameCounts() {
  const out = new Map<string, number>()
  for (const id of await db.frames.orderBy('rollId').keys()) out.set(String(id), (out.get(String(id)) ?? 0) + 1)
  return out
}
/** 모든 컷의 [롤 id, 컷 번호] (사진은 읽지 않는다) */
export const frameSpots = async () => (await db.frames.orderBy('[rollId+index]').keys()) as unknown as [string, number][]

/** 롤에 카메라 이름과 규격을 남긴다. 장비를 지워도 필름 기록은 이 값을 본다. */
export async function rememberCamera(id: string) {
  const camera = await db.cameras.get(id)
  if (!camera) return
  await db.rolls.where('cameraId').equals(id).modify({
    cameraBrand: camera.brand,
    cameraModel: camera.model,
    cameraFormat: camera.format,
    cameraFixedLens: camera.fixedLens,
  })
}

export async function rememberCameras() {
  const cameras = await db.cameras.toArray()
  for (const camera of cameras) await rememberCamera(camera.id)
}

export async function deleteRoll(id: string, permanent = false) {
  if (!permanent) {
    await db.rolls.update(id, { deletedAt: Date.now() })
    return
  }
  await db.transaction('rw', db.rolls, db.frames, db.originals, async () => {
    await db.frames.where('rollId').equals(id).delete()
    await db.originals.where('rollId').equals(id).delete()
    await db.rolls.delete(id)
  })
}

export async function restoreRoll(id: string) {
  const roll = await db.rolls.get(id)
  if (!roll) return
  delete roll.deletedAt
  await db.rolls.put(roll)
}

export async function purgeOldRolls() {
  const cutoff = Date.now() - day
  const rolls = await db.rolls.toArray()
  for (const roll of rolls) {
    if (roll.deletedAt && roll.deletedAt < cutoff) await deleteRoll(roll.id, true)
  }
}

/** '장착'을 여러 번 눌러 같은 카메라에 같은 필름 롤이 1분 안에 여러 개 생긴 것을 하나만 남긴다.
 *  남는 것은 처음 것, 지우는 것은 사진이 없는 것만 (삭제한 롤로 옮겨 24시간 안에는 되돌릴 수 있다) */
export async function removeDoubleLoads() {
  const loaded = (await db.rolls.toArray()).filter((r) => !r.deletedAt && r.status === 'loaded').sort((a, b) => a.loadedAt - b.loadedAt)
  const firsts: Roll[] = []
  let removed = 0
  for (const roll of loaded) {
    const first = firsts.find((f) => f.cameraId === roll.cameraId && f.filmId === roll.filmId && roll.loadedAt - f.loadedAt < 60_000)
    if (!first) { firsts.push(roll); continue }
    if (await db.frames.where('rollId').equals(roll.id).count()) continue
    await deleteRoll(roll.id)
    removed += 1
  }
  return removed
}

/** 장비 목록에서 빼 둔다. 롤의 카메라 연결은 끊지 않는다. */
export async function deleteCamera(id: string) {
  const camera = await db.cameras.get(id)
  if (!camera || camera.deletedAt) return
  await rememberCamera(id)
  await db.cameras.update(id, { deletedAt: Date.now() })
}

export async function restoreCamera(id: string) {
  const camera = await db.cameras.get(id)
  if (!camera) return
  delete camera.deletedAt
  await db.cameras.put(camera)
}

/** 휴지통에서 카메라를 없앤다. 롤에 적어 둔 이름과 규격은 남긴다. */
export async function purgeCamera(id: string) {
  await rememberCamera(id)
  const { deleteCameraPhoto } = await import('./photoStore')
  await deleteCameraPhoto(id)
  await db.cameras.delete(id)
}

export async function purgeOldCameras() {
  const cutoff = Date.now() - day
  const cameras = await db.cameras.toArray()
  for (const camera of cameras) {
    if (camera.deletedAt && camera.deletedAt < cutoff) await purgeCamera(camera.id)
  }
}

/** 저장 공간 사용량 (브라우저가 알려 주면) */
export async function storageEstimate() {
  try {
    const e = await navigator.storage?.estimate?.()
    return e ? { used: e.usage ?? 0, quota: e.quota ?? 0 } : undefined
  } catch {
    return undefined
  }
}

/** 이 기기의 기록·사진을 모두 지운다 (로그아웃, 모든 기록 지우기) */
export async function wipeLocal() {
  await Promise.all(db.tables.map((t) => t.clear()))
  writeTombs({})
}
