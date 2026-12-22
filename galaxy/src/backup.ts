// 웹 core/backup.ts와 같은 파일 형식 (웹 ↔ 갤럭시 서로 불러오기 가능). 스캔 사진은 빠진다.
import { AppState, Linking } from 'react-native'
import * as Sharing from 'expo-sharing'
import { File } from 'expo-file-system'
import JSZip from 'jszip'
import { db, deleteRoll, purgeCamera } from './data'
import type { Frame } from './core/types'
import { rollFolderName } from './core/driveApi'
import { rollTitle } from './core/display'
import { rotatedFile } from './scan'
import { restorePhotos } from './restore'
import type { PickedFile } from './pick'
import { b64ToBytes, bytesToB64, cameraPhotoBytes, cameraPhotoUri, folder, readBytes, saveCameraPhoto, writeBytes } from './files'
import { importGear } from './gear'
import { dedupeCaseIds, idCanon, remapRow } from './core/backupMerge'
import { applyingRemote, getPref, readTombs, setPref, subscribe, writeTombs } from './store'
import { mergeTombs, pruneTombs, remoteWins, replaceRow, tombKills, type Tombs } from './core/syncMerge'

const tables = ['cameras', 'lenses', 'filters', 'filmLots', 'customFilms', 'rolls', 'projects'] as const
export const backupFileName = '필름함 백업.json'
type Table = { toArray(): Promise<Record<string, unknown>[]>; get(id: string): Promise<Record<string, unknown> | undefined>; put(row: unknown): Promise<unknown>; delete(id: string): Promise<unknown> }
const table = (t: typeof tables[number]) => (db as unknown as Record<string, Table>)[t]

// 카메라 사진 글자(base64)는 파일이 바뀔 때만 다시 만든다 (기록을 고칠 때마다 다시 만들면 화면이 멈춘다)
const photoTexts = new Map<string, { stamp: string; text: string }>()
async function photoText(id: string) {
  const stamp = cameraPhotoUri(id)
  if (!stamp) return undefined
  const hit = photoTexts.get(id)
  if (hit?.stamp === stamp) return hit.text
  const bytes = await cameraPhotoBytes(id)
  if (!bytes) return undefined
  const text = bytesToB64(bytes)
  photoTexts.set(id, { stamp, text })
  return text
}

export async function exportAll(): Promise<Uint8Array> { return new TextEncoder().encode(await exportText()) }

/** 기록 전체를 글자로 */
export async function exportText(): Promise<string> {
  const data: Record<string, unknown[]> = {}
  for (const t of tables) {
    // 휴지통 줄도 함께 보낸다 (다른 기기에서도 휴지통에 들어가게)
    data[t] = await table(t).toArray()
  }
  const photos: Record<string, string> = {}
  for (const t of ['cameras', 'lenses', 'filters'] as const) {
    for (const row of data[t] as { id: string; hasPhoto?: boolean; deletedAt?: number }[]) {
      if (!row.hasPhoto || row.deletedAt) continue
      const text = await photoText(row.id).catch(() => undefined)
      if (text) photos[row.id] = text
    }
  }
  const deleted = pruneTombs(readTombs())
  const file = { kind: 'filmchest-backup-web', version: 2, savedAt: new Date().toISOString(), data, photos, deleted }
  return JSON.stringify(file)
}

/** 받은 기록을 합친다 (core/syncMerge 규칙, 웹과 같음): 더 최근에 고친 줄이 이기고, 지움 표시가 있으면 지운다.
 *  sync가 아니면(백업 파일 불러오기) 지움 표시는 쓰지 않는다 */
export async function importAll(uri: string, opts: { sync?: boolean } = {}): Promise<{ cameras: number; rolls: number }> {
  const json = JSON.parse(new TextDecoder().decode(await readBytes(uri)))
  if (json?.kind !== 'filmchest-backup-web') {
    const gear = await importGear(uri)
    return { cameras: gear.cameras, rolls: 0 }
  }
  return applyingRemote(async () => {
    // 대소문자만 다른 id(아이폰은 대문자)는 같은 장비·롤로 본다
    const canon = idCanon(await Promise.all(tables.map((t) => table(t).toArray())))
    const tombs: Tombs = opts.sync ? mergeTombs(readTombs(), (json.deleted ?? {}) as Tombs) : {}
    for (const t of tables) {
      const rows = json.data?.[t]
      if (!Array.isArray(rows)) continue
      for (const raw of rows) {
        const row = remapRow(raw, canon) as Record<string, unknown> & { id: string }
        if (tombKills(tombs, t, row)) continue
        const old = await table(t).get(row.id)
        if (!remoteWins(old, row)) continue
        await table(t).put(replaceRow(old, row, () => false))
      }
    }
    for (const [id, b64] of Object.entries((json.photos ?? {}) as Record<string, string>)) {
      await saveCameraPhoto(String(canon(id)), b64ToBytes(b64)).catch(() => {})
    }
    if (opts.sync) {
      // 다른 기기에서 지운 것: 지운 뒤로 이 기기에서 고치지 않았으면 여기서도 지운다
      for (const t of tables) {
        for (const row of await table(t).toArray()) {
          if (!tombKills(tombs, t, row)) continue
          const id = String(row.id)
          if (t === 'rolls') await deleteRoll(id, true)
          else if (t === 'cameras') await purgeCamera(id)
          else await table(t).delete(id)
        }
      }
      writeTombs(pruneTombs(tombs))
    }
    await dedupeCaseIds(db as unknown as Parameters<typeof dedupeCaseIds>[0])
    return { cameras: json.data?.cameras?.length ?? 0, rolls: json.data?.rolls?.length ?? 0 }
  })
}

// 안드로이드 자동 백업(구글 드라이브)은 backup 폴더만 올린다 (android/backup_rules). 앱이 뒤로 갈 때 하루 한 번 새로 쓴다.
const localFile = () => new File(folder('backup'), backupFileName)
export const localBackupAt = () => Number(getPref('localBackupAt', '0')) || undefined

export async function writeLocalBackup() {
  writeBytes('backup', backupFileName, await exportAll())
  setPref('localBackupAt', String(Date.now()))
}

export function startLocalAutoBackup() {
  // 연결한 클라우드 파일: 기록이 바뀌면 잠깐 기다렸다가 덮어쓴다
  let timer: ReturnType<typeof setTimeout> | undefined
  subscribe(() => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { if (cloudUri()) void writeCloud().catch(() => {}) }, 4000)
  })
  AppState.addEventListener('change', (s) => {
    if (s !== 'background') return
    if (cloudDue()) void writeCloud().catch(() => {})
    void import('./drive').then((d) => { if (d.driveDue()) void d.backupToDrive(false, false).catch(() => {}) })
    if (Date.now() - (localBackupAt() ?? 0) < 20 * 3_600_000) return
    void writeLocalBackup().catch(() => {})
  })
}

// --- 클라우드 백업 파일 연결
// 안드로이드는 구글 드라이브 폴더를 직접 고를 수 없어서: 백업 파일을 클라우드 앱에 한 번 올리고 → 그 파일을 골라 연결한다.
// 이후에는 그 파일(사용자가 준 권한)에 덮어쓴다.
export const cloudName = () => getPref('cloudName', '' as string) || undefined
export const cloudUri = () => getPref('cloudUri', '' as string) || undefined
export const cloudLast = () => Number(getPref('cloudLast', '0')) || undefined
export const cloudDays = () => Number(getPref('cloudDays', '1'))
export function cloudDue() {
  const days = cloudDays()
  return !!cloudUri() && days > 0 && Date.now() - (cloudLast() ?? 0) > days * 86_400_000 - 3_600_000
}

/** 1단계: 백업 파일을 공유 창으로 넘겨 클라우드 앱(드라이브 등)에 저장하게 한다 */
export async function shareForCloud() {
  await writeLocalBackup()
  await Sharing.shareAsync(localFile().uri, { mimeType: 'application/json', dialogTitle: backupFileName })
}

/** 2단계: 클라우드에 올린 백업 파일을 골라 연결 */
export async function linkCloudFile(name: string) {
  const picked = await File.pickFileAsync({ mimeTypes: ['application/json', 'text/plain', 'application/octet-stream', '*/*'] })
  if (picked.canceled || !picked.result) return false
  setPref('cloudUri', picked.result.uri)
  setPref('cloudName', name)
  setPref('cloudLen', '0')
  return true
}

/** 연결한 파일에 덮어쓴다. 일부 클라우드는 덮어쓸 때 뒤를 자르지 않아서 이전 길이만큼 공백으로 채운다 */
/** 내용 열쇠 (저장 시각은 빼고) */
function bodyKey(body: Uint8Array) {
  const text = new TextDecoder().decode(body).replace(/"savedAt":"[^"]*",?/, '')
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0
  return `${text.length}-${h.toString(36)}`
}

/** force가 아니면 지난번과 내용이 같을 때 올리지 않는다 (같은 파일에 덮어쓰기) */
export async function writeCloud(force = false) {
  const uri = cloudUri()
  if (!uri) throw new Error('연결된 파일이 없어요')
  const body = await exportAll()
  const key = bodyKey(body)
  if (!force && key === getPref('cloudKey', '' as string)) { setPref('cloudLast', String(Date.now())); return }
  const prev = Number(getPref('cloudLen', '0')) || 0
  const out = new Uint8Array(Math.max(body.length, prev)).fill(0x20)
  out.set(body)
  try { new File(uri).write(out) } catch { throw new Error('파일에 쓸 수 없어요. 파일을 다시 골라 주세요.') }
  setPref('cloudLen', String(body.length))
  setPref('cloudKey', key)
  setPref('cloudLast', String(Date.now()))
}

/** 연결 확인: 덮어쓴 뒤 다시 읽어서 같은지 본다 */
export async function verifyCloud(): Promise<string | undefined> {
  try {
    await writeCloud(true)
    const text = new TextDecoder().decode(await new File(cloudUri()!).bytes())
    const json = JSON.parse(text)
    return json?.kind === 'filmchest-backup-web' ? undefined : '저장한 내용을 다시 읽지 못했어요.'
  } catch (e) {
    return (e as Error).message || '연결을 확인하지 못했어요.'
  }
}

export function disconnectCloud() { setPref('cloudUri', ''); setPref('cloudName', ''); setPref('cloudLen', '0') }

/** 휴대폰 설정 > 애플리케이션 > 필름함 */
export const openAppSettings = () => Linking.openSettings()

/** 새로 설치한 뒤 기록이 비어 있고 복원된 백업이 있으면 그 경로 */
export async function restoredBackupUri() {
  const f = localFile()
  if (!f.exists) return undefined
  const cams = await db.cameras.toArray()
  const rolls = await db.rolls.toArray()
  return cams.length === 0 && rolls.length === 0 ? f.uri : undefined
}

export const photoBackupFileName = '필름함 백업 (사진 포함).zip'

/** 기록 + 스캔 사진을 zip 하나로 (웹과 같은 모양). 불러올 때 사진 속 표식으로 다시 롤에 붙인다 */
export async function exportWithPhotos(onProgress?: (done: number, total: number) => void): Promise<Uint8Array> {
  const zip = new JSZip()
  zip.file(backupFileName, await exportAll())
  const rolls = (await db.rolls.toArray()).filter((r) => !r.deletedAt)
  const todo: { folder: string; frame: Frame }[] = []
  for (const roll of rolls) {
    const camera = roll.cameraId ? await db.cameras.get(roll.cameraId) : undefined
    const name = rollFolderName(rollTitle(roll, camera), roll.days[0]?.startedAt ?? roll.loadedAt)
    for (const frame of await db.frames.where('rollId').equals(roll.id).toArray()) todo.push({ folder: name, frame })
  }
  onProgress?.(0, todo.length)
  for (const [i, { folder: name, frame }] of todo.entries()) {
    const original = await db.originals.get(frame.id)
    if (original) {
      const ext = (frame.name?.split('.').pop() ?? 'jpg').toLowerCase().replace('jpeg', 'jpg')
      const uri = await rotatedFile(original.blob, frame.rotation, frame.id)
      zip.file(`사진/${name}/${String(frame.index).padStart(2, '0')}.${ext}`, await readBytes(uri))
    }
    onProgress?.(i + 1, todo.length)
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'STORE' })
}

/** 백업 파일 불러오기: 기록만 있는 .json, 사진까지 든 .zip 둘 다 */
export async function importBackupFile(uri: string): Promise<{ cameras: number; rolls: number; photos: number }> {
  const bytes = await readBytes(uri)
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return { ...(await importAll(uri)), photos: 0 }   // PK = zip
  const zip = await JSZip.loadAsync(bytes)
  const json = zip.file(backupFileName)
  let counts = { cameras: 0, rolls: 0 }
  if (json) counts = await importAll(writeBytes('restore', backupFileName, await json.async('uint8array')))
  const images = zip.file(/^사진\/.+\.(jpe?g|png|tiff?|heic)$/i)
  const files: PickedFile[] = []
  for (const [i, f] of images.entries()) {
    const name = `${i}-${f.name.split('/').pop() ?? 'scan.jpg'}`
    files.push({ uri: writeBytes('restore', name, await f.async('uint8array')), name, mimeType: name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg' })
  }
  const restored = files.length ? await restorePhotos(files) : undefined
  for (const f of files) { try { new File(f.uri).delete() } catch { /* 이미 없음 */ } }
  return { ...counts, photos: restored?.frames ?? 0 }
}
