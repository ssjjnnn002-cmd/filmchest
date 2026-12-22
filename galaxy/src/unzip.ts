// zip 풀기 (갤럭시 전용). 안드로이드 기능으로 풀고, 그 기능이 못 여는 zip만 예전처럼 JSZip으로 연다
import { requireOptionalNativeModule } from 'expo'
import { decodeFileName, extOf, formatFamily, group, isScanImage, naturalCompare, previewZip, readZip, type ReadProgress, type ScanResult, type Unpacked } from './core/zip'
import { headEnd, isJpeg, writeMeta } from './core/exif'
import { clearFolder, filePath, readBytes, readHead, writeBytes } from './files'

interface NativeZip {
  list(uri: string): Promise<string[]>
  extract(uri: string, name: string, to: string): Promise<number>
  join(head: Uint8Array, from: string, skip: number, to: string): Promise<number>
  toGallery(from: string, name: string, album: string): Promise<string | null>
  thumb(from: string, to: string, max: number): Promise<{ w: number; h: number }>
}
const native = requireOptionalNativeModule<NativeZip>('FilmchestZip')

/** 안드로이드가 바이트 그대로 준 이름을 한글로 (UTF-8 표시가 있던 이름은 이미 풀려 있다) */
function realName(raw: string) {
  for (let i = 0; i < raw.length; i++) if (raw.charCodeAt(i) > 255) return raw
  return decodeFileName(Uint8Array.from(raw, (ch) => ch.charCodeAt(0)))
}

async function images(uri: string) {
  if (!native || !uri.startsWith('file:')) return undefined
  try {
    return (await native.list(uri)).map((raw) => ({ raw, name: realName(raw) })).filter((e) => isScanImage(e.name))
  } catch { return undefined }
}

export async function openZip(uri: string, onProgress?: ReadProgress): Promise<ScanResult> {
  const entries = await images(uri)
  if (!entries) return readZip(await readBytes(uri), onProgress)
  clearFolder('scan-tmp')
  const run = Date.now().toString(36)
  const files: Unpacked[] = []
  onProgress?.({ done: 0, total: entries.length })
  for (const [i, e] of entries.entries()) {
    const to = filePath('scan-tmp', `${run}-${i}.${extOf(e.name)}`)
    const size = await native!.extract(uri, e.raw, to)
    files.push({ name: e.name, uri: to, head: readHead(to), size })
    onProgress?.({ done: i + 1, total: entries.length })
  }
  return group(files)
}

/** 가져오기 전에 보여줄 사진. 가능하면 JPG 묶음에서 고른다 (core/zip.ts previewZip과 같은 규칙) */
export async function peekZip(uri: string, limit?: number): Promise<{ paths: string[]; thumbs: string[] }> {
  const entries = await images(uri)
  if (!entries) return previewZip(await readBytes(uri), limit)
  const groups = new Map<string, typeof entries>()
  for (const e of entries) {
    const key = `${e.name.includes('/') ? e.name.slice(0, e.name.lastIndexOf('/')) : ''}|${formatFamily(e.name)}`
    groups.set(key, [...(groups.get(key) ?? []), e])
  }
  const bySize = [...groups.entries()].sort((a, b) => b[1].length - a[1].length)
  const chosen = ((bySize.find(([k]) => k.endsWith('|JPG')) ?? bySize[0])?.[1] ?? [])
    .slice().sort((a, b) => naturalCompare(a.name, b.name)).slice(0, limit ?? Infinity)
  const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  const thumbs: string[] = []
  for (const [i, e] of chosen.entries()) {
    const to = filePath('zip-preview', `${run}-${i}.${extOf(e.name) === 'png' ? 'png' : 'jpg'}`)
    await native!.extract(uri, e.raw, to)
    thumbs.push(to)
  }
  return { paths: entries.map((e) => e.name), thumbs }
}

/** 촬영 정보를 넣은 사본. 앞부분만 읽어 고치고 그림은 안드로이드가 그대로 이어 붙인다 */
export async function writeTagged(from: string, dir: string, name: string, meta: Parameters<typeof writeMeta>[1]) {
  const head = readHead(from)
  // 앞부분 안에서 그림이 시작해야 나눠 쓸 수 있다
  if (native && isJpeg(head) && headEnd(head) < head.length) {
    try {
      const uri = filePath(dir, name)
      return { uri, size: await native.join(writeMeta(head, meta), from, head.length, uri) }
    } catch { /* 아래 방법으로 */ }
  }
  const data = writeMeta(await readBytes(from), meta)
  return { uri: writeBytes(dir, name, data), size: data.byteLength }
}

/** 갤러리 앨범에 바로 쓴다. 이 방법을 못 쓰는 기기면 undefined, 저장에 실패하면 던진다 */
export async function quickGallery(from: string, name: string, album: string) {
  return (await native?.toGallery(from, name, album)) ?? undefined
}

/** 작은 사진(긴 쪽 1200)과 원본 크기. 안드로이드가 못 여는 형식이면 undefined */
export async function quickThumb(from: string, name: string) {
  if (!native) return undefined
  try {
    const thumb = filePath('thumbs', `${name}.jpg`)
    return { thumb, ...(await native.thumb(from, thumb, 1200)) }
  } catch { return undefined }
}
