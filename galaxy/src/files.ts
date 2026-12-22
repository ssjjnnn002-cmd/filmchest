// 기기 파일 (웹의 Blob·OPFS 자리). 카메라 사진, 스캔 원본, 썸네일을 앱 문서 폴더에 둔다.
import { Directory, File, Paths } from 'expo-file-system'
import { readAsStringAsync } from 'expo-file-system/legacy'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { getPref, isSampleMode, setPref } from './store'

/** 샘플 기록(개발자 모드)의 사진은 'sample/' 아래 따로 둔다 */
export function folder(name: string) {
  const dir = isSampleMode() ? new Directory(Paths.document, 'sample', name) : new Directory(Paths.document, name)
  if (!dir.exists) dir.create({ intermediates: true })
  return dir
}

/** 앱 폴더 안 파일 자리 (폴더는 만들어 둔다) */
export const filePath = (dir: string, name: string) => new File(folder(dir), name).uri

/** 바이트를 파일로 쓰고 경로(uri)를 돌려준다 */
export function writeBytes(dir: string, name: string, bytes: Uint8Array) {
  const file = new File(folder(dir), name)
  if (file.exists) file.delete()
  file.create()
  file.write(bytes)
  return file.uri
}

/** 임시 폴더 비우기 (샘플 기록 쪽까지). 기록이 든 폴더에는 쓰지 말 것 */
export function clearFolder(name: 'scan-tmp' | 'picked' | 'zip-preview' | 'incoming' | 'gallery-out') {
  for (const base of [[], ['sample']]) {
    try { const dir = new Directory(Paths.document, ...base, name); if (dir.exists) dir.delete() } catch { /* 다음에 다시 */ }
  }
}

// 가져오다 남은 임시 사진은 앱을 켤 때 비운다
for (const name of ['scan-tmp', 'picked', 'zip-preview', 'incoming', 'gallery-out'] as const) clearFolder(name)

const CHUNK = 8 * 1024 * 1024

/** 큰 파일(현상소 zip)은 나눠 읽는다. 한 번에 읽으면 앱 메모리 한도(기기마다 200~500MB)를 넘어 열리지 않는다 */
export async function readBytes(uri: string): Promise<Uint8Array<ArrayBuffer>> {
  const file = new File(uri)
  const size = file.size ?? 0
  if (size <= CHUNK) return file.bytes()
  const out = new Uint8Array(size)
  const handle = file.open()
  try {
    let at = 0
    while (at < size) {
      const part = handle.readBytes(Math.min(CHUNK, size - at))
      if (!part.length) throw new Error('파일을 끝까지 읽지 못했어요.')
      out.set(part, at)
      at += part.length
      await new Promise((r) => setTimeout(r, 0))
    }
  } finally { handle.close() }
  return out
}

/** 파일 앞부분만 (스캐너·촬영 정보는 앞쪽에 있다). 사진 수십 장을 통째로 읽으면 메모리가 모자라다 */
export function readHead(uri: string, length = 256 * 1024): Uint8Array {
  const handle = new File(uri).open()
  try { return handle.readBytes(length) } finally { handle.close() }
}

export function removeFile(uri?: string) {
  if (!uri) return
  try { const f = new File(uri); if (f.exists) f.delete() } catch { /* 이미 없음 */ }
}

export function fileSize(uri?: string) {
  if (!uri) return 0
  try { return new File(uri).size ?? 0 } catch { return 0 }
}

/** 다른 앱이 준 파일(content://)을 앱 폴더로 복사 */
export async function copyIn(uri: string, dir: string, name: string) {
  const out = new File(folder(dir), name)
  if (out.exists) out.delete()
  await new File(uri).copy(out)
  return out.uri
}

/** 대기열 zip은 앱을 다시 켜도 남도록 앱 폴더로 옮겨 둔다 (웹은 IndexedDB에 넣는다) */
export async function keepZips<T extends { uri: string }>(files: T[]): Promise<T[]> {
  const id = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
  const out: T[] = []
  for (const f of files) out.push({ ...f, uri: await copyIn(f.uri, 'zip-queue', `${id()}.zip`) })
  return out
}

// --- 카메라 사진 (웹 photoStore와 같은 역할)

let revision = 0
const listeners = new Set<() => void>()
const emit = () => { revision += 1; listeners.forEach((fn) => fn()) }
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }

const photoFile = (id: string) => new File(folder('camera-photos'), `${id}.png`)

export function cameraPhotoUri(id: string) {
  const f = photoFile(id)
  // 같은 이름으로 다시 저장해도 새로 그리도록 버전을 붙인다
  return f.exists ? `${f.uri}?v=${f.modificationTime ?? revision}` : undefined
}

export async function saveCameraPhoto(id: string, bytes: Uint8Array) {
  writeBytes('camera-photos', `${id}.png`, bytes)
  emit()
}

export async function deleteCameraPhoto(id: string) {
  removeFile(photoFile(id).uri)
  emit()
}

export async function cameraPhotoBytes(id: string) {
  const f = photoFile(id)
  return f.exists ? f.bytes() : undefined
}

/** 카메라 사진 경로 (없으면 undefined) */
export function useCameraPhoto(id: string, enabled = true) {
  useSyncExternalStore(subscribe, () => revision, () => revision)
  useEffect(() => {}, [id])
  return enabled ? cameraPhotoUri(id) : undefined
}

// --- base64 (웹 도구 WebView와 주고받기)

export function bytesToB64(bytes: Uint8Array) {
  let s = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk))
  return btoa(s)
}

/** 파일을 바로 base64로. 바이트를 하나씩 글자로 바꾸면 사진 수십 장에 몇 초가 걸린다 */
export const readB64 = (uri: string) => readAsStringAsync(uri, { encoding: 'base64' })

export function b64ToBytes(b64: string) {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** 사진이 바뀌었는지 보는 표시 (?v= 뒤) */
const stamp = (uri: string) => uri.split('?v=')[1] ?? ''

// 배경을 지운 PNG인지 (그냥 사진이면 바둑판 카드 위쪽·양옆을 꽉 채운다)
const cutoutCache = new Map<string, boolean>()
export function usePhotoIsCutout(id: string, enabled: boolean) {
  const uri = enabled ? cameraPhotoUri(id) : undefined
  const key = uri ?? id
  if (uri && !cutoutCache.has(key)) { const saved = getPref(`cutout:${id}`, '').split('|'); if (saved[0] === stamp(uri)) cutoutCache.set(key, saved[1] === '1') }
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!enabled || cutoutCache.has(key)) return
    void cameraPhotoBytes(id).then(async (b) => {
      const png = !!b && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
      // PNG로 저장돼도 배경이 그대로일 수 있어 가장자리가 투명한지 본다 (웹 도구)
      let cut = png
      if (png && b) {
        const { webTool } = await import('./webTools')
        cut = await webTool<boolean>('isCutout', { data: bytesToB64(b), type: 'image/png' }).catch(() => true)
      }
      cutoutCache.set(key, cut)
      setPref(`cutout:${id}`, `${stamp(key)}|${cut ? 1 : 0}`)
      setTick((n) => n + 1)
    }).catch(() => {})
  }, [key, id, enabled])
  return cutoutCache.get(key)
}
