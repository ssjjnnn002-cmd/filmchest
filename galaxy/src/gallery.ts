// 갤러리 저장: 웹은 공유 창을 거치지만 갤럭시 앱은 사진 앱에 바로 넣는다
import * as MediaLibrary from 'expo-media-library'
import { File } from 'expo-file-system'
import { folder } from './files'
import { getPref, setPref } from './store'
import { db } from './data'
import { quickGallery } from './unzip'

// 저장한 사진 기억: 컷 id → 갤러리 사진 id·앨범 (롤 정보를 고치면 그 사진을 새 정보로 바꿔 넣으려고)
type Saved = Record<string, { id: string; album: string }>
const savedMap = (): Saved => { try { return JSON.parse(getPref('galleryAssets', '{}')) as Saved } catch { return {} } }

const galleryOk = (name: string) => /\.(jpe?g|png|heic|heif|webp)$/i.test(name)

/** 앨범 이름에 쓸 수 있는 글자만 (저장 도구가 글자·숫자·빈칸·-·_ 말고는 거절한다) */
const albumSafe = (name: string) => name.replace(/(\d)\.(?=\d)/g, '$1-').replace(/\s*[·/\\:]\s*/g, ' - ').replace(/[^\p{L}\p{N}_ -]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim() || '필름함'

const assetNo = (a: MediaLibrary.Asset) => Number(a.id.split('/').pop()) || 0

export interface GalleryResult { saved: number; denied: boolean; error?: string }

/** 이름(01.jpg …)을 붙인 복사본을 사진 앱의 앨범에 바로 넣는다 (아이폰 앱처럼 앨범으로 정리) */
export async function saveImagesToGallery(items: { uri: string; name: string; key?: string }[], album = '필름함', onProgress?: (done: number, total: number) => void): Promise<GalleryResult> {
  const perm = await MediaLibrary.requestPermissionsAsync(true)
  if (!perm.granted) return { saved: 0, denied: true }
  const dir = folder('gallery-out')
  const title = albumSafe(album)
  const list = items.filter((x) => galleryOk(x.name))
  const map = savedMap()
  let saved = 0
  let error: string | undefined = list.length < items.length ? '갤러리에 넣을 수 없는 형식(TIFF 등)의 사진이 있어요' : undefined
  let target = await MediaLibrary.Album.get(title).catch(() => null)
  for (const it of list) {
    const out = new File(dir, it.name.replace(/[/\\:]/g, '-'))
    try {
      const quick = await quickGallery(it.uri, out.name, title)
      if (quick) {
        if (it.key) map[it.key] = { id: quick, album }
        saved += 1
        onProgress?.(saved, items.length)
        continue
      }
      if (out.exists) out.delete()
      new File(it.uri).copySync(out)
      let asset: MediaLibrary.Asset | undefined
      if (target) asset = await MediaLibrary.Asset.create(out.uri, target)
      else {
        // 새 앨범은 첫 사진과 함께 만든다. 방금 넣은 사진 = 번호가 가장 큰 것
        target = await MediaLibrary.Album.create(title, [out.uri])
        asset = (await target.getAssets()).sort((a, b) => assetNo(b) - assetNo(a))[0]
      }
      if (it.key && asset) map[it.key] = { id: asset.id, album }
      saved += 1
    } catch (e) {
      const why = (e as Error).message
      console.warn('갤러리 저장', why)
      // 자리가 없으면 나머지도 못 넣는다
      if (/ENOSPC|No space/i.test(why)) { error = '휴대폰 저장 공간이 부족해요'; break }
      error = why
    }
    try { if (out.exists) out.delete() } catch { /* 다음에 덮어쓴다 */ }
    onProgress?.(saved, items.length)
  }
  setPref('galleryAssets', JSON.stringify(map))
  return { saved, denied: false, error: saved < items.length ? error : undefined }
}

/** 갤러리에 아직 남아 있는 사진만 (직접 지운 사진은 뺀다) */
async function alive(ids: string[]) {
  const out: MediaLibrary.Asset[] = []
  for (const id of ids) {
    const a = new MediaLibrary.Asset(id)
    if (await a.getFilename().then((n) => !!n, () => false)) out.push(a)
  }
  return out
}

/** 갤러리 사진 지우기 (안드로이드가 한 번 묻는다). 지웠거나 이미 없으면 true */
export async function removeFromGallery(ids: string[]) {
  const assets = await alive(ids)
  if (!assets.length) return true
  return MediaLibrary.Asset.delete(assets).then(() => true, () => false)
}

/** 갤러리에 저장해 둔 컷을 새 파일로 바꿔 넣는다 (예전 사진은 지운다 — 안드로이드가 한 번 묻는다). 바꾼 장 수 */
export async function replaceInGallery(items: { uri: string; name: string; key: string }[]) {
  const map = savedMap()
  const live = new Set((await alive(items.map((it) => map[it.key]?.id).filter((id): id is string => !!id))).map((a) => a.id))
  const todo = items.filter((it) => map[it.key] && live.has(map[it.key].id))
  if (!todo.length) return 0
  if (!(await removeFromGallery([...live]))) return 0
  let n = 0
  for (const album of [...new Set(todo.map((it) => map[it.key].album))]) {
    const r = await saveImagesToGallery(todo.filter((it) => map[it.key].album === album), album)
    n += r.saved
  }
  return n
}

// 롤마다 앨범: 롤 id → 앨범 이름. 이름(날짜·필름·카메라)이 같은 다른 롤과 한 앨범에 섞이지 않게
type RollAlbums = Record<string, string>
const rollAlbums = (): RollAlbums => { try { return JSON.parse(getPref('galleryRollAlbums', '{}')) as RollAlbums } catch { return {} } }

/** 이 롤의 갤러리 앨범 이름. 처음이면 같은 이름 앨범이 있을 때 "2"처럼 번호를 붙여 새로 정한다 */
/** 이미 정해 둔 이 롤의 앨범 이름 (없으면 undefined) */
export const savedAlbumName = (rollId: string): string | undefined => rollAlbums()[rollId]

export async function rollAlbumName(rollId: string, base: string) {
  const map = rollAlbums()
  if (map[rollId]) return map[rollId]
  const taken = new Set(Object.values(map))
  base = albumSafe(base)
  const exists = async (name: string) => taken.has(name) || !!(await MediaLibrary.Album.get(name).catch(() => null))
  let name = base
  for (let n = 2; await exists(name); n++) name = `${base} ${n}`
  map[rollId] = name
  setPref('galleryRollAlbums', JSON.stringify(map))
  return name
}

/** 이 롤 컷 중 갤러리에 저장해 둔 사진 id */
export async function rollGalleryIds(rollId: string) {
  const map = savedMap()
  const frames = await db.frames.where('rollId').equals(rollId).toArray()
  return frames.map((f) => map[f.id]?.id).filter((id): id is string => !!id)
}

/** 롤을 지울 때 갤러리에 저장한 사진도 지운다 (안드로이드가 한 번 묻는다). 지웠으면 true */
export async function deleteRollFromGallery(rollId: string) {
  const ids = await rollGalleryIds(rollId)
  if (!ids.length) return true
  if (!(await removeFromGallery(ids))) return false
  const map = savedMap()
  const gone = new Set(ids)
  for (const k of Object.keys(map)) if (gone.has(map[k].id)) delete map[k]
  setPref('galleryAssets', JSON.stringify(map))
  const albums = rollAlbums()
  delete albums[rollId]
  setPref('galleryRollAlbums', JSON.stringify(albums))
  return true
}
