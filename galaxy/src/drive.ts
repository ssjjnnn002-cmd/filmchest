// 갤럭시: 구글 계정으로 로그인해 드라이브 '필름함' 폴더에 기록 백업과 롤별 사진 폴더를 올린다 (웹 core/drive.ts와 같은 구조)
import { GoogleSignin } from '@react-native-google-signin/google-signin'
import { notifyBackup } from './core/backupNudge'
import * as FS from 'expo-file-system/legacy'
import { AppState, Linking } from 'react-native'
import { db, wipeLocal } from './data'
import type { Frame, Roll } from './core/types'
import { FOLDER, aliveIn, rootFolderId, createFile, downloadUrl, ensureFolder, findByName, listChildren, mediaUrl, rollFolderName } from './core/driveApi'
import { rollTitle } from './core/display'
import { backupFileName, exportText, importAll } from './backup'
import { folder, readBytes, writeBytes } from './files'
import { readFilmchestMark } from './core/exif'
import { rotatedFile } from './scan'
import { restorePhotos } from './restore'
import { getPref, isSampleMode, setPref, storeRevision, subscribe } from './store'

/** 구글 클라우드에 등록한 웹용 클라이언트 ID (안드로이드용은 패키지 이름·서명으로 구글이 알아본다) */
const WEB_CLIENT_ID = '940262391554-kgu48knnnogdglo9h3qp8pbc5qi4s8en.apps.googleusercontent.com'
const SCOPE = 'https://www.googleapis.com/auth/drive.file'
let configured = false

export const driveConnected = () => getPref('driveConnected', '' as string) === '1'
export const driveAccount = () => getPref('driveAccount', '' as string) || undefined
export const driveLast = () => Number(getPref('driveLast', '0')) || undefined
export const driveDays = () => Number(getPref('driveDays', '1'))
/** 스캔 사진도 늘 함께 올린다 */
export const drivePhotosOn = () => true

async function token(interactive: boolean) {
  // 샘플 기록을 보는 동안은 드라이브와 주고받지 않는다
  if (isSampleMode()) throw new Error('샘플 기록에서는 드라이브를 쓰지 않아요')
  if (!configured) { GoogleSignin.configure({ webClientId: WEB_CLIENT_ID, scopes: [SCOPE] }); configured = true }
  const silent = await GoogleSignin.signInSilently().catch(() => undefined)
  if (!silent || silent.type !== 'success') {
    if (!interactive) throw new Error('구글 연결이 끊겼어요. 다시 연결해 주세요.')
    await GoogleSignin.hasPlayServices()
    const r = await GoogleSignin.signIn()
    if (r.type !== 'success') throw new Error('구글 로그인을 하지 않았어요')
    setPref('driveAccount', r.data.user.email)
  } else {
    setPref('driveAccount', silent.data.user.email)
  }
  const { accessToken } = await GoogleSignin.getTokens()
  setPref('driveConnected', '1')
  return accessToken
}

/** 드라이브 안 '필름함' 폴더 (지웠으면 다시 만든다). 예전에 다른 폴더를 쓰고 있었으면 새 폴더 기준으로 처음부터 맞춘다 */
async function rootFolder(t: string) {
  const id = await rootFolderId(t)
  const before = getPref('driveRoot', '' as string)
  if (before && before !== id) {
    for (const k of ['driveFileId', 'driveModified', 'drivePulledAt', 'driveKey']) setPref(k, '')
    setPref('driveRollFolders', '{}'); setPref('driveFrames', '{}')
  }
  setPref('driveRoot', id)
  return id
}

/** 드라이브에서 '필름함' 폴더 열기 (드라이브 앱이 있으면 앱으로) */
export const openDriveFolder = () => {
  const id = getPref('driveRoot', '' as string)
  return Linking.openURL(id ? `https://drive.google.com/drive/folders/${id}` : 'https://drive.google.com/drive/my-drive')
}

async function put(t: string, id: string, uri: string, mime: string) {
  const r = await FS.uploadAsync(mediaUrl(id), uri, {
    httpMethod: 'PATCH', uploadType: FS.FileSystemUploadType.BINARY_CONTENT,
    headers: { Authorization: `Bearer ${t}`, 'Content-Type': mime },
  })
  return r.status
}

/** 처음 연결 (버튼에서) */
export async function connectDrive() { await token(true); await backupToDrive(true) }

/** 연결 끊기. keep이면 드라이브 파일·올린 사진 표시는 남긴다 (같은 계정으로 다시 들어오면 바뀐 것만 맞추게) */
export async function disconnectDrive(keep = false) {
  await GoogleSignin.signOut().catch(() => {})
  for (const k of keep ? ['driveConnected', 'driveAccount'] : ['driveConnected', 'driveAccount', 'driveFileId', 'driveModified', 'driveKey', 'driveRoot', 'drivePulledAt', 'keptAccount']) setPref(k, '')
  if (!keep) { setPref('driveRollFolders', '{}'); setPref('driveFrames', '{}'); setPref('drivePulledPhotos', '{}') }
}

/** 로그아웃한 뒤에도 이 기기에 남겨 둔 기록의 계정 (같은 계정으로 다시 들어오면 그대로 이어진다) */
export const keptAccount = () => getPref('keptAccount', '' as string) || undefined
const signedOutListeners = new Set<() => void>()
/** 로그아웃하면 시작 화면을 띄우게 (App) */
export function onSignedOut(fn: () => void) { signedOutListeners.add(fn); return () => { signedOutListeners.delete(fn) } }

async function key(body: string) {
  const text = body.replace(/"savedAt":"[^"]*",?/, '')
  let h = 5381
  for (let i = 0; i < text.length; i++) {
    h = ((h * 33) ^ text.charCodeAt(i)) >>> 0
    // 긴 기록이면 사이사이 화면이 움직일 틈을 준다
    if (i % 200_000 === 199_999) await new Promise((r) => setTimeout(r, 0))
  }
  return `${text.length}-${h.toString(36)}`
}

/** 기록 백업 파일 id. 기억해 둔 파일이 휴지통·다른 폴더에 있으면 '필름함' 폴더의 파일을 다시 찾는다 (웹과 같음) */
let checkedFile = ''
async function backupFileId(t: string, root: string, create: boolean): Promise<string | undefined> {
  const cached = getPref('driveFileId', '' as string)
  if (cached && (cached === checkedFile || await aliveIn(t, cached, root))) { checkedFile = cached; return cached }
  const id = (await findByName(t, backupFileName, root)) ?? (create ? await createFile(t, backupFileName, root, 'application/json') : undefined)
  // 바뀌면 처음부터 받아 합치고, 이 기기 기록도 그 파일에 다시 올린다 (웹과 같음)
  if (id !== cached) { setPref('driveFileId', id ?? ''); setPref('driveModified', ''); setPref('drivePulledAt', '0'); setPref('driveKey', '') }
  checkedFile = id ?? ''
  return id
}

/** 기록 백업: '필름함/필름함 백업.json' 하나에 덮어쓴다. force가 아니면 바뀐 게 없을 때 건너뛴다 */
export async function backupToDrive(force = false, interactive = true) {
  const t = await token(interactive)
  // 다른 기기에서 고친 것을 먼저 받아 합친다 (웹과 같음)
  await pullFromDrive(false, false).catch(() => {})
  const body = await exportText()
  const k = await key(body)
  let id = getPref('driveFileId', '' as string)
  if (force || !id || k !== getPref('driveKey', '' as string)) {
    const root = await rootFolder(t)
    id = (await backupFileId(t, root, true))!
    const uri = writeBytes('backup', 'drive-upload.json', new TextEncoder().encode(body))
    let status = await put(t, id, uri, 'application/json')
    if (status === 404) { id = await createFile(t, backupFileName, root, 'application/json'); status = await put(t, id, uri, 'application/json') }
    if (status >= 300) throw new Error(`드라이브에 올리지 못했어요 (${status})`)
    setPref('driveFileId', id)
    const mod = await modifiedTime(t, id)
    if (mod) setPref('driveModified', mod)
    setPref('driveKey', k)
    setPref('drivePulledAt', String(Date.now()))
  }
  setPref('driveLast', String(Date.now())); notifyBackup()
  void syncPhotosToDrive(undefined, interactive).catch(() => {})
}

type Progress = (done: number, total: number) => void
let syncing: Promise<number> | undefined

/** 스캔 사진: '필름함/날짜 롤 이름/01.jpg'. 올린 사진은 건너뛰고, 돌렸으면 다시 올린다 */
export function syncPhotosToDrive(onProgress?: Progress, interactive = true): Promise<number> {
  if (!drivePhotosOn()) return Promise.resolve(0)
  syncing ??= (async () => {
    try {
      const t = await token(interactive)
      const root = await rootFolder(t)
      const folders: Record<string, string> = JSON.parse(getPref('driveRollFolders', '{}'))
      const sent: Record<string, string> = JSON.parse(getPref('driveFrames', '{}'))
      const todo: { roll: Roll; frame: Frame }[] = []
      for (const roll of (await db.rolls.toArray()).filter((r) => !r.deletedAt)) {
        for (const frame of await db.frames.where('rollId').equals(roll.id).toArray()) {
          const [, turn, meta = '0'] = sent[frame.id]?.split(':') ?? []
          // 돌렸거나, 촬영일·장소를 고쳐 사진 속 정보를 다시 썼으면 다시 올린다
          if (turn !== String(frame.rotation ?? 0) || meta !== String(frame.metaAt ?? 0)) todo.push({ roll, frame })
        }
      }
      onProgress?.(0, todo.length)
      let done = 0
      for (const { roll, frame } of todo) {
        const original = await db.originals.get(frame.id)
        if (original) {
          let dir = folders[roll.id]
          if (!dir) {
            const camera = roll.cameraId ? await db.cameras.get(roll.cameraId) : undefined
            dir = await ensureFolder(t, rollFolderName(rollTitle(roll, camera), roll.days[0]?.startedAt ?? roll.loadedAt), root)
            folders[roll.id] = dir
            setPref('driveRollFolders', JSON.stringify(folders))
          }
          const ext = (frame.name?.split('.').pop() ?? 'jpg').toLowerCase().replace('jpeg', 'jpg')
          const name = `${String(frame.index).padStart(2, '0')}.${ext}`
          const mime = ext === 'png' ? 'image/png' : ext.startsWith('tif') ? 'image/tiff' : 'image/jpeg'
          const uri = await rotatedFile(original.blob, frame.rotation, frame.id)
          let id = sent[frame.id]?.split(':')[0]
          if (!id) id = (await findByName(t, name, dir)) ?? (await createFile(t, name, dir, mime))
          const status = await put(t, id, uri, mime)
          if (status === 404) { delete folders[roll.id]; setPref('driveRollFolders', JSON.stringify(folders)); throw new Error('드라이브에서 폴더가 지워졌어요. 다시 올려 주세요.') }
          if (status >= 300) throw new Error(`사진을 올리지 못했어요 (${status})`)
          sent[frame.id] = `${id}:${frame.rotation ?? 0}:${frame.metaAt ?? 0}`
          setPref('driveFrames', JSON.stringify(sent))
        }
        done += 1
        onProgress?.(done, todo.length)
      }
      return todo.length
    } finally {
      syncing = undefined
    }
  })()
  return syncing
}

/** 드라이브 파일이 마지막으로 바뀐 시각 (내용은 받지 않는다. 웹과 같음) */
async function modifiedTime(t: string, id: string): Promise<string | undefined> {
  try {
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?fields=modifiedTime`, { headers: { Authorization: `Bearer ${t}` } })
    return r.ok ? (await r.json())?.modifiedTime : undefined
  } catch { return undefined }
}

// 맞추기 규칙이 바뀌면(아이디 비교 방식 등) 한 번은 파일이 안 바뀌었어도 다시 받아 합친다
const SYNC_RULE = '3'

/** 다른 기기(아이폰·웹)가 올린 최신 기록이면 받아서 합친다. force면 늘 받는다 */
export async function pullFromDrive(force = false, interactive = true) {
  const ruleChanged = getPref('driveSyncRule', '' as string) !== SYNC_RULE
  force ||= ruleChanged
  // 규칙이 바뀌면 이 기기 기록도 한 번은 꼭 다시 올린다 (웹과 같음)
  if (ruleChanged) setPref('driveKey', '')
  const t = await token(interactive)
  const root = await rootFolder(t)
  const id = await backupFileId(t, root, false)
  if (!id) return undefined
  // 파일이 바뀌지 않았으면 받지 않는다 (웹·아이폰과 같음)
  const mod = await modifiedTime(t, id)
  if (!force && mod && mod === getPref('driveModified', '' as string)) return undefined
  const dest = `${folder('backup').uri.replace(/\/?$/, '/')}drive-download.json`
  const r = await FS.downloadAsync(downloadUrl(id), dest, { headers: { Authorization: `Bearer ${t}` } })
  if (r.status >= 300) return undefined
  if (mod) setPref('driveModified', mod)
  const text = await FS.readAsStringAsync(r.uri)
  const saved = Date.parse(JSON.parse(text)?.savedAt ?? '') || 0
  if (!force && saved <= Number(getPref('drivePulledAt', '0'))) return undefined
  // 받기 전에 이 기기에 아직 안 올린 수정이 있었으면, 합친 뒤에도 올려야 한다 (올렸다고 표시하지 않는다. 웹·아이폰과 같음)
  const localUnpushed = (await key(await exportText())) !== getPref('driveKey', '' as string)
  const counts = await importAll(r.uri, { sync: true })
  setPref('drivePulledAt', String(saved))
  setPref('driveSyncRule', SYNC_RULE)
  if (!localUnpushed) setPref('driveKey', await key(await exportText()))
  else if (ruleChanged) void backupToDrive(false, false).catch(() => {})
  return counts
}

/** 이 기기에 아직 안 올린 기록이 있으면 올린다 (앱을 닫느라 끊긴 올리기를 다음에 열 때 이어 간다) */
// 마지막으로 확인한 뒤 바뀐 것이 없으면 기록 전체를 다시 묶어 보지 않는다 (1분마다 하면 화면이 멈칫한다. 웹과 같음)
let checked = { at: -1, key: '' }
async function pushIfPending() {
  const saved = getPref('driveKey', '' as string)
  if (saved && checked.at === storeRevision() && checked.key === saved) return
  const at = storeRevision()
  if ((await key(await exportText())) === saved) { checked = { at, key: saved }; return }
  await backupToDrive(false, false)
}

/** 앱을 열거나 다시 볼 때 (로그인 창 없이, 실패는 조용히) */
export function startDrivePull() {
  // 열 때·다시 볼 때: 받아 합치고, 지난번에 닫느라 못 올린 기록이 있으면 이어서 올린다
  const pull = () => { if (driveConnected() && !isSampleMode() && AppState.currentState === 'active') void pullFromDrive(false, false).catch(() => {}).then(() => pushIfPending()).then(() => pullPhotosFromDrive()).catch(() => {}) }
  // 켜자마자 하면 첫 화면이 버벅여서 시작 화면이 지나간 뒤에
  setTimeout(pull, 1800)
  AppState.addEventListener('change', (s) => { if (s === 'active') pull() })
  // 보고 있는 동안 1분마다 다른 기기(아이폰·웹)에서 고친 기록을 받아 온다
  setInterval(pull, 60_000)
  // 기록이 바뀌면 잠깐 기다렸다가 기록과 사진을 올린다 (바뀐 게 없으면 건너뛴다)
  let timer: ReturnType<typeof setTimeout> | undefined
  subscribe(() => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { if (driveConnected() && !isSampleMode()) void backupToDrive(false, false).catch(() => {}) }, 4000)
  })
}

export async function restoreFromDrive() {
  const t = await token(true)
  const root = await rootFolder(t)
  const id = await backupFileId(t, root, false)
  if (!id) throw new Error('드라이브에 백업이 없어요')
  const dest = `${folder('backup').uri.replace(/\/?$/, '/')}drive-download.json`
  const r = await FS.downloadAsync(downloadUrl(id), dest, { headers: { Authorization: `Bearer ${t}` } })
  if (r.status >= 300) throw new Error('백업을 받지 못했어요')
  return importAll(r.uri)
}

export async function restorePhotosFromDrive(onProgress?: Progress) {
  const t = await token(true)
  const root = await rootFolder(t)
  const items: { id: string; name: string; mimeType: string }[] = []
  for (const f of (await listChildren(t, root)).filter((x) => x.mimeType === FOLDER)) {
    items.push(...(await listChildren(t, f.id)).filter((x) => x.mimeType.startsWith('image/')))
  }
  const dir = folder('drive-restore').uri.replace(/\/?$/, '/')
  const files: { uri: string; name: string; mimeType: string }[] = []
  onProgress?.(0, items.length)
  for (const [i, it] of items.entries()) {
    const r = await FS.downloadAsync(downloadUrl(it.id), `${dir}${it.id}-${it.name}`, { headers: { Authorization: `Bearer ${t}` } })
    if (r.status < 300) files.push({ uri: r.uri, name: it.name, mimeType: it.mimeType })
    onProgress?.(i + 1, items.length)
  }
  return restorePhotos(files)
}

/** 앱이 뒤로 갈 때: 주기가 지났으면 (로그인 창 없이) 올린다 */
export function driveDue() {
  const days = driveDays()
  return driveConnected() && days > 0 && Date.now() - (driveLast() ?? 0) > days * 86_400_000 - 3_600_000
}

/** 구글로 시작하기: 연결 → 드라이브의 기록 받기 → (이 기기에 사진이 없으면) 사진 받기 → 이 기기 기록 올리기 */
export async function signInWithGoogle(onStep?: (text: string) => void, confirmSwitch?: (old: string, next: string) => Promise<boolean>) {
  await token(true)
  const kept = keptAccount()
  if (kept) {
    const now = driveAccount()
    if (now && kept !== now) {
      if (!(await (confirmSwitch?.(kept, now) ?? Promise.resolve(false)))) { await disconnectDrive(true); setPref('keptAccount', kept); throw new Error('로그인을 취소했어요. 기록은 그대로 있어요.') }
      onStep?.('이 기기 기록 지우는 중…')
      await wipeLocal()
      for (const k of ['driveFileId', 'driveKey', 'driveRoot', 'drivePulledAt']) setPref(k, '')
      setPref('driveRollFolders', '{}'); setPref('driveFrames', '{}'); setPref('drivePulledPhotos', '{}')
    }
    setPref('keptAccount', '')
  }
  onStep?.('기록 받는 중…')
  const counts = await pullFromDrive(true, true)
  let photos = 0
  if (counts?.rolls && (await db.frames.count()) === 0) {
    const r = await restorePhotosFromDrive((done, total) => onStep?.(total ? `사진 ${done}/${total} 받는 중…` : '사진 찾는 중…'))
    photos = r.frames
  }
  onStep?.('올리는 중…')
  await backupToDrive(true)
  return { cameras: counts?.cameras ?? 0, rolls: counts?.rolls ?? 0, photos }
}

let pullingPhotos: Promise<number> | undefined
/** 다른 기기(아이폰·웹)가 드라이브에 올린 스캔 사진을 받아 롤에 붙인다 (웹과 같은 규칙).
 *  이 기기가 올린 폴더와 이미 받은 파일은 건너뛴다. 사진이 비어 있는 롤이 있을 때만 찾아본다. */
export function pullPhotosFromDrive(): Promise<number> {
  pullingPhotos ??= (async () => {
    try {
      const rolls = (await db.rolls.toArray()).filter((r) => !r.deletedAt && r.status === 'imported')
      let empty = 0
      for (const r of rolls) if ((await db.frames.where('rollId').equals(r.id).count()) === 0) empty += 1
      if (!empty) return 0
      const t = await token(false)
      const root = await rootFolder(t)
      // 받을 필요 없는 파일: 이 기기에 그 컷이 아직 있는 내 사진, 이미 받아서 그 컷이 남아 있는 사진 (웹과 같음)
      const all = db.frames.all()
      const have = new Set(all.map((f) => `${f.rollId.toLowerCase()}:${f.index}`))
      const ids = new Set(all.map((f) => f.id))
      const sent: Record<string, string> = JSON.parse(getPref('driveFrames', '{}'))
      const mine = new Set(Object.entries(sent).filter(([frame]) => ids.has(frame)).map(([, v]) => v.split(':')[0]))
      const got: Record<string, string | 1> = JSON.parse(getPref('drivePulledPhotos', '{}'))
      const skip = (id: string) => mine.has(id) || (typeof got[id] === 'string' && (got[id] === '-' || have.has(got[id] as string)))
      const items: { id: string; name: string; mimeType: string }[] = []
      for (const f of (await listChildren(t, root)).filter((x) => x.mimeType === FOLDER)) {
        items.push(...(await listChildren(t, f.id)).filter((x) => x.mimeType.startsWith('image/') && !skip(x.id)))
      }
      const dir = folder('drive-restore').uri.replace(/\/?$/, '/')
      const files: { uri: string; name: string; mimeType: string }[] = []
      for (const it of items) {
        const r = await FS.downloadAsync(downloadUrl(it.id), `${dir}${it.id}-${it.name}`, { headers: { Authorization: `Bearer ${t}` } })
        if (r.status >= 300) continue
        const mark = readFilmchestMark(await readBytes(r.uri))
        const key = mark ? `${mark.rollId.toLowerCase()}:${mark.frame}` : '-'
        got[it.id] = key
        if (key === '-' || !have.has(key)) files.push({ uri: r.uri, name: it.name, mimeType: it.mimeType })
        else void FS.deleteAsync(r.uri, { idempotent: true })
      }
      if (files.length) await restorePhotos(files)
      setPref('drivePulledPhotos', JSON.stringify(got))
      return files.length
    } finally {
      pullingPhotos = undefined
    }
  })()
  return pullingPhotos
}

/** 로그아웃: 이 기기의 기록과 사진을 드라이브에 다 올린 뒤 이 기기에서 지운다. 올리지 못하면 지우지 않는다 (웹과 같음) */
/** 로그아웃: 기록만 짧게 올리고(못 올려도 기기에 남아 있으니 괜찮다) 연결을 끊는다.
 *  기록·사진은 이 기기에 그대로 두고 시작 화면만 보인다. 같은 계정으로 다시 들어오면 바뀐 것만 맞춘다 (웹·아이폰과 같음) */
export async function signOutKeep(onStep?: (text: string) => void) {
  onStep?.('기록 올리는 중…')
  await Promise.race([backupToDrive(true).catch(() => {}), new Promise((r) => setTimeout(r, 8000))])
  setPref('keptAccount', driveAccount() ?? '이전 계정')
  await disconnectDrive(true)
  signedOutListeners.forEach((fn) => fn())
}

/** 남겨 둔 다른 계정 기록을 지우고 로그인 없이 새로 시작 */
export async function clearKept() {
  await wipeLocal()
  await disconnectDrive()
}
