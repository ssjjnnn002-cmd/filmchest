import Dexie from 'dexie'
// 구글 드라이브에 백업 파일 하나를 올리고 덮어쓴다 (drive.file 권한: 이 앱이 만든 파일만 본다)
import { getPref, setPref } from '../platform'
import { db, frameSpots, wipeLocal } from '../db'
import type { Frame, Roll } from './types'
import { backupFileName, backupKey, exportAll, importAll } from './backup'
import { FOLDER, aliveIn, rootFolderId, createFile, downloadUrl, ensureFolder, findByName, listChildren, mediaUrl, rollFolderName } from './driveApi'
import { rotatedBlob } from './importer'
import { repairThumbs, restorePhotos } from './restore'
import { readFilmchestMark } from './exif'
import { isSampleMode } from './sampleMode'
import { rollTitle } from '../ui/common'
import { notifyBackup } from './backupNudge'

const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined
export const driveAvailable = !!clientId

type TokenClient = { requestAccessToken(o?: { prompt?: string }): void; callback: (r: { access_token?: string; expires_in?: number; error?: string }) => void }
type CodeClient = { requestCode(): void }
declare global { interface Window { google?: { accounts: { oauth2: {
  initTokenClient(o: Record<string, unknown>): TokenClient
  initCodeClient(o: Record<string, unknown>): CodeClient
} } } } }

const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const TOKEN_API = '/api/google-token'
// 오래 쓰는 허가: 이 브라우저에만 둔다. 있으면 1시간마다 창 없이 새 허가를 받는다 (서버는 저장하지 않고 바꿔 주기만 한다)
const refreshToken = () => getPref('driveRefresh', '' as string)
// 서버에 앱 비밀번호가 들어 있는지. 없으면 예전 방식(1시간마다 '다시 연결')으로 동작한다
const serverReady = driveAvailable ? fetch(TOKEN_API).then((r) => r.ok).catch(() => false) : Promise.resolve(false)

// 받은 구글 허가는 만료 전까지 기억해 둔다 (새로 고쳐도 다시 묻지 않게)
let token: { value: string; until: number } | undefined = (() => {
  try { const t = JSON.parse(sessionStorage.getItem('driveToken') ?? 'null'); return t && t.until > Date.now() ? t : undefined } catch { return undefined }
})()
let client: TokenClient | undefined

function loadScript() {
  if (window.google?.accounts) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('구글 로그인을 불러오지 못했어요'))
    document.head.appendChild(s)
  })
}

/** 받은 허가를 기억하고 연결됨으로 표시 */
function remember(access: string, expiresIn?: number) {
  token = { value: access, until: Date.now() + (expiresIn ?? 3600) * 1000 }
  try { sessionStorage.setItem('driveToken', JSON.stringify(token)) } catch { /* 저장 못 함 */ }
  setPref('driveConnected', '1')
  // 로그인한 계정 이름 (드라이브 권한만으로 읽을 수 있다)
  if (!driveAccount()) void fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers: { Authorization: `Bearer ${access}` } })
    .then((x) => x.json()).then((j) => { if (j?.user?.emailAddress) { setPref('driveAccount', j.user.emailAddress); notifyBackup() } }).catch(() => {})
  return access
}

async function askServer(body: Record<string, string>) {
  const res = await fetch(TOKEN_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: clientId, ...body }) })
  return (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; refresh_token?: string; error?: string; scope?: string }
}

let renewing: Promise<string | undefined> | undefined
/** 오래 쓰는 허가로 창 없이 새 허가를 받는다. 구글이 허가를 취소했으면 잊고 다시 로그인하게 한다 */
function renew() {
  renewing ??= (async () => {
    try {
      if (!refreshToken()) return undefined
      const j = await askServer({ refresh_token: refreshToken() })
      if (j.access_token) return remember(j.access_token, j.expires_in)
      if (j.error === 'invalid_grant') { setPref('driveRefresh', ''); notifyBackup(); return undefined }
      throw new Error('드라이브에 연결하지 못했어요')
    } finally {
      renewing = undefined
    }
  })()
  return renewing
}

export const scopeMessage = "드라이브 권한이 꺼져 있어요. 다시 연결할 때 구글 화면에서 드라이브 항목에 체크해 주세요."

/** 로그인 창을 한 번 띄워 오래 쓰는 허가까지 받는다 */
function signInForRefresh() {
  return new Promise<string>((resolve, reject) => {
    window.google!.accounts.oauth2.initCodeClient({
      client_id: clientId, scope: SCOPE, ux_mode: 'popup',
      callback: (r: { code?: string; error?: string }) => {
        if (!r.code) return reject(new Error(r.error ?? '연결하지 못했어요'))
        void askServer({ code: r.code }).then((j) => {
          if (!j.access_token) return reject(new Error(j.error ?? '연결하지 못했어요'))
          // 구글 화면에서 드라이브 항목 체크를 끄면 로그인만 되고 드라이브는 못 쓴다 (아이폰과 같음)
          if (j.scope && !j.scope.includes('drive.file')) return reject(new Error(scopeMessage))
          if (j.refresh_token) setPref('driveRefresh', j.refresh_token)
          resolve(remember(j.access_token, j.expires_in))
        }, reject)
      },
      error_callback: (e: { message?: string }) => reject(new Error(e.message ?? '연결하지 못했어요')),
    }).requestCode()
  })
}

/** 오래 쓰는 허가가 있으면 창 없이 받는다. 없으면 창을 띄우므로 버튼을 누를 때 불러야 팝업이 막히지 않는다 */
export async function driveToken(prompt = ''): Promise<string> {
  // 샘플 기록을 보는 동안은 드라이브와 주고받지 않는다
  if (isSampleMode()) throw new Error('샘플 기록에서는 드라이브를 쓰지 않아요')
  if (token && token.until > Date.now() + 60_000) return token.value
  const renewed = await renew()
  if (renewed) return renewed
  await loadScript()
  if (await serverReady) return signInForRefresh()
  return new Promise((resolve, reject) => {
    client = window.google!.accounts.oauth2.initTokenClient({ client_id: clientId, scope: SCOPE, callback: () => {} })
    client.callback = (r) => {
      if (!r.access_token) return reject(new Error(r.error ?? '연결하지 못했어요'))
      if ((r as { scope?: string }).scope && !(r as { scope?: string }).scope!.includes('drive.file')) return reject(new Error(scopeMessage))
      resolve(remember(r.access_token, r.expires_in))
    }
    client.requestAccessToken({ prompt })
  })
}

export const driveConnected = () => getPref('driveConnected', '' as string) === '1'
export const driveAccount = () => getPref('driveAccount', '' as string) || undefined
export const driveLastBackup = () => Number(getPref('driveLast', '0')) || undefined
export const driveIntervalDays = () => Number(getPref('driveDays', '1'))
/** 연결 끊기. keep이면 드라이브 파일·올린 사진 표시는 남긴다 (같은 계정으로 다시 들어오면 바뀐 것만 맞추게) */
export function disconnectDrive(keep = false) {
  for (const k of keep ? ['driveConnected', 'driveAccount'] : ['driveConnected', 'driveAccount', 'driveFileId', 'driveRoot', 'driveKey', 'drivePulledAt', 'keptAccount']) setPref(k, '')
  if (!keep) { setPref('drivePulledPhotos', '{}'); setPref('driveRollFolders', '{}'); setPref('driveFrames', '{}') }
  notifyBackup()
  token = undefined
  try { sessionStorage.removeItem('driveToken') } catch { /* 없음 */ }
  // 오래 쓰는 허가도 구글에서 취소하고 지운다
  const refresh = refreshToken()
  if (refresh) void fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refresh)}`, { method: 'POST' }).catch(() => {})
  setPref('driveRefresh', '')
}
/** 지금 창 없이 드라이브를 쓸 수 있는지 (유효한 허가가 있거나, 오래 쓰는 허가로 새로 받을 수 있거나) */
export const hasDriveToken = () => (!!token && token.until > Date.now() + 60_000) || !!refreshToken()

type Fetchable = { status: number; ok: boolean }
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
async function putBlob(t: string, id: string, blob: Blob): Promise<Fetchable> {
  return fetch(mediaUrl(id), { method: 'PATCH', headers: { Authorization: `Bearer ${t}`, 'Content-Type': blob.type || 'application/octet-stream' }, body: blob })
}

/** 기록 백업 파일 id. 기억해 둔 파일이 휴지통·다른 폴더에 있으면 '필름함' 폴더의 파일을 다시 찾는다
 *  (예전 파일에 계속 쓰면 다른 기기와 서로 다른 파일을 보게 된다). 바뀌면 처음부터 받아 합친다 */
let checkedFile = ''
async function backupFileId(t: string, root: string, create: boolean): Promise<string | undefined> {
  const cached = getPref('driveFileId', '' as string)
  if (cached && (cached === checkedFile || await aliveIn(t, cached, root))) { checkedFile = cached; return cached }
  const id = (await findByName(t, backupFileName, root)) ?? (create ? await createFile(t, backupFileName, root, 'application/json') : undefined)
  // 바뀌면 처음부터 받아 합치고, 이 기기 기록도 그 파일에 다시 올린다 ('올렸음' 표시는 예전 파일 기준이라 지운다)
  if (id !== cached) { setPref('driveFileId', id ?? ''); setPref('driveModified', ''); setPref('drivePulledAt', '0'); setPref('driveKey', '') }
  checkedFile = id ?? ''
  return id
}

/** 기록 백업 파일: 드라이브 '필름함' 폴더 안 하나에 덮어쓴다. force가 아니면 바뀐 게 없을 때 건너뛴다 */
export async function backupToDrive(force = false) {
  const t = await driveToken()
  // 다른 기기에서 고친 것을 먼저 받아 합친다 (안 받고 올리면 그 기기의 수정을 덮어쓴다)
  await pullFromDrive().catch(() => {})
  const blob = await exportAll()
  const key = await backupKey(blob)
  let id = getPref('driveFileId', '' as string)
  if (!force && id && key === getPref('driveKey', '' as string)) { setPref('driveLast', String(Date.now())); notifyBackup(); void syncPhotosToDrive().catch(() => {}); return }
  const root = await rootFolder(t)
  id = (await backupFileId(t, root, true))!
  let res = await putBlob(t, id, blob)
  if (res.status === 404) {   // 드라이브에서 지운 경우 새로 만든다
    id = await createFile(t, backupFileName, root, 'application/json')
    res = await putBlob(t, id, blob)
  }
  if (!res.ok) throw new Error(`드라이브에 올리지 못했어요 (${res.status})`)
  setPref('driveFileId', id)
  const mod = await modifiedTime(t, id)
  if (mod) setPref('driveModified', mod)
  setPref('driveKey', key)
  setPref('drivePulledAt', String(Date.now()))
  setPref('driveLast', String(Date.now())); notifyBackup()
  void syncPhotosToDrive().catch(() => {})
}

/** 드라이브 웹에서 '필름함' 폴더 (아직 모르면 내 드라이브) */
export const driveFolderUrl = () => { const id = getPref('driveRoot', '' as string); return id ? `https://drive.google.com/drive/folders/${id}` : 'https://drive.google.com/drive/my-drive' }

/** 스캔 사진도 늘 함께 올린다 */
export const drivePhotosOn = () => true
type Progress = (done: number, total: number) => void
let syncing: Promise<number> | undefined

/** 스캔 사진: '필름함/날짜 롤 이름/01.jpg' 로 올린다. 이미 올린 사진은 건너뛰고, 돌렸으면 다시 올린다 */
export function syncPhotosToDrive(onProgress?: Progress): Promise<number> {
  if (!drivePhotosOn()) return Promise.resolve(0)
  syncing ??= (async () => {
    try {
      const t = await driveToken()
      const root = await rootFolder(t)
      const folders: Record<string, string> = JSON.parse(getPref('driveRollFolders', '{}'))
      const sent: Record<string, string> = JSON.parse(getPref('driveFrames', '{}'))
      const rolls = (await db.rolls.toArray()).filter((r) => !r.deletedAt)
      const todo: { roll: Roll; frame: Frame }[] = []
      for (const roll of rolls) {
        for (const frame of await db.frames.where('rollId').equals(roll.id).toArray()) {
          const [, turn, meta = '0'] = sent[frame.id]?.split(':') ?? []
          // 돌렸거나, 촬영일·장소를 고쳐 사진 속 정보를 다시 썼으면 다시 올린다
          if (turn !== String(frame.rotation ?? 0) || meta !== String(frame.metaAt ?? 0)) todo.push({ roll, frame })
        }
      }
      let done = 0
      onProgress?.(0, todo.length)
      for (const { roll, frame } of todo) {
        const original = await db.originals.get(frame.id)
        if (!original) { done += 1; continue }
        let folder = folders[roll.id]
        if (!folder) {
          const camera = roll.cameraId ? await db.cameras.get(roll.cameraId) : undefined
          folder = await ensureFolder(t, rollFolderName(rollTitle(roll, camera), roll.days[0]?.startedAt ?? roll.loadedAt), root)
          folders[roll.id] = folder
          setPref('driveRollFolders', JSON.stringify(folders))
        }
        const ext = (frame.name?.split('.').pop() ?? 'jpg').toLowerCase().replace('jpeg', 'jpg')
        const blob = await rotatedBlob(original.blob, frame.rotation)
        const name = `${String(frame.index).padStart(2, '0')}.${ext}`
        let id = sent[frame.id]?.split(':')[0]
        if (!id) id = (await findByName(t, name, folder)) ?? (await createFile(t, name, folder, blob.type || 'image/jpeg'))
        const res = await putBlob(t, id, blob)
        if (res.status === 404) {
          delete folders[roll.id]
          throw new Error('드라이브에서 폴더가 지워졌어요. 다시 올려 주세요.')
        }
        if (!res.ok) throw new Error(`사진을 올리지 못했어요 (${res.status})`)
        sent[frame.id] = `${id}:${frame.rotation ?? 0}:${frame.metaAt ?? 0}`
        setPref('driveFrames', JSON.stringify(sent))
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

/** 드라이브 파일이 마지막으로 바뀐 시각 (내용은 받지 않는다) */
async function modifiedTime(t: string, id: string): Promise<string | undefined> {
  try {
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?fields=modifiedTime`, { headers: { Authorization: `Bearer ${t}` } })
    return r.ok ? (await r.json())?.modifiedTime : undefined
  } catch { return undefined }
}

// 맞추기 규칙이 바뀌면(아이디 비교 방식 등) 한 번은 파일이 안 바뀌었어도 다시 받아 합친다
const SYNC_RULE = '3'

/** 다른 기기(아이폰·갤럭시)가 올린 최신 기록이면 받아서 합친다. force면 늘 받는다 */
export async function pullFromDrive(force = false) {
  const ruleChanged = getPref('driveSyncRule', '' as string) !== SYNC_RULE
  force ||= ruleChanged
  // 규칙이 바뀌면 이 기기 기록도 한 번은 꼭 다시 올린다 (예전 파일에만 올라가 있던 수정이 빠지지 않게)
  if (ruleChanged) setPref('driveKey', '')
  const t = await driveToken()
  const root = await rootFolder(t)
  const id = await backupFileId(t, root, false)
  if (!id) return undefined
  // 파일이 바뀌지 않았으면 받지 않는다 (몇 초마다 확인해도 가볍게, 아이폰과 같음)
  const mod = await modifiedTime(t, id)
  if (!force && mod && mod === getPref('driveModified', '' as string)) return undefined
  const res = await fetch(downloadUrl(id), { headers: { Authorization: `Bearer ${t}` } })
  if (!res.ok) return undefined
  if (mod) setPref('driveModified', mod)
  const blob = await res.blob()
  const saved = Date.parse(JSON.parse(await blob.text())?.savedAt ?? '') || 0
  if (!force && saved <= Number(getPref('drivePulledAt', '0'))) return undefined
  // 받기 전에 이 기기에 아직 안 올린 수정이 있었으면, 합친 뒤에도 올려야 한다 (올렸다고 표시하지 않는다. 아이폰과 같음)
  const localUnpushed = (await backupKey(await exportAll())) !== getPref('driveKey', '' as string)
  const counts = await importAll(blob, { sync: true })
  setPref('drivePulledAt', String(saved))
  setPref('driveSyncRule', SYNC_RULE)
  if (!localUnpushed) setPref('driveKey', await backupKey(await exportAll()))
  else if (ruleChanged) void backupToDrive().catch(() => {})
  return counts
}

/** 이 기기에 아직 안 올린 기록이 있으면 올린다 (앱을 닫느라 끊긴 올리기를 다음에 열 때 이어 간다) */
// 마지막으로 확인한 뒤 바뀐 것이 없으면 기록 전체를 다시 묶어 보지 않는다 (1분마다 하면 화면이 끊긴다)
let changes = 1
let checked = { at: 0, key: '' }
async function pushIfPending() {
  const saved = getPref('driveKey', '' as string)
  if (saved && checked.at === changes && checked.key === saved) return
  const at = changes
  if ((await backupKey(await exportAll())) === saved) { checked = { at, key: saved }; return }
  await backupToDrive()
}

/** 드라이브의 기록 백업으로 되살린다 */
export async function restoreFromDrive() {
  const t = await driveToken()
  const root = await rootFolder(t)
  const id = await backupFileId(t, root, false)
  if (!id) throw new Error('드라이브에 백업이 없어요')
  const res = await fetch(downloadUrl(id), { headers: { Authorization: `Bearer ${t}` } })
  if (!res.ok) throw new Error('백업을 받지 못했어요')
  return importAll(await res.blob())
}

/** 드라이브 '필름함' 폴더의 사진을 내려받아 롤에 다시 붙인다 (사진 속 표식·정보로) */
export async function restorePhotosFromDrive(onProgress?: Progress) {
  await repairThumbs()
  const t = await driveToken()
  const root = await rootFolder(t)
  const folders = (await listChildren(t, root)).filter((f) => f.mimeType === FOLDER)
  const items: { id: string; name: string }[] = []
  for (const f of folders) items.push(...(await listChildren(t, f.id)).filter((x) => x.mimeType.startsWith('image/')))
  const have = new Set((await frameSpots()).map(([roll, index]) => `${roll.toLowerCase()}:${index}`))
  const total = { rolls: 0, frames: 0 }
  // 몇 장씩 받아 바로 붙인다 (한꺼번에 받으면 휴대폰 브라우저가 메모리가 모자라 멈춘다)
  let batch: File[] = []
  const flush = async () => {
    if (!batch.length) return
    const r = await restorePhotos(batch)
    total.rolls += r.rolls; total.frames += r.frames
    batch = []
  }
  onProgress?.(0, items.length)
  for (const [i, it] of items.entries()) {
    const res = await fetch(downloadUrl(it.id), { headers: { Authorization: `Bearer ${t}` } })
    if (res.ok) {
      const b = await res.blob()
      const mark = readFilmchestMark(new Uint8Array(await b.arrayBuffer()))
      if (!mark || !have.has(`${mark.rollId.toLowerCase()}:${mark.frame}`)) batch.push(new File([b], it.name, { type: b.type || 'image/jpeg' }))
      if (batch.length >= 6) await flush()
    }
    onProgress?.(i + 1, items.length)
  }
  await flush()
  return total
}

export function driveDue() {
  const days = driveIntervalDays()
  if (!driveAvailable || !driveConnected() || days <= 0) return false
  return Date.now() - (driveLastBackup() ?? 0) > days * 86_400_000 - 3_600_000
}

/** 연결해 둔 구글 허가가 살아 있는 동안(최대 1시간) 창 없이 맞춘다.
 *  로그인 창은 사용자가 버튼을 누를 때만 연다 (자동으로 열면 브라우저가 팝업 차단을 묻는다). */
const START_WAIT = 1_800
export function startDriveAutoBackup() {
  if (!driveAvailable || isSampleMode()) return
  // 구글 로그인 도구를 미리 받아 둔다: 버튼을 누른 순간 바로 창을 열어야 팝업으로 막히지 않는다
  if (driveConnected()) window.setTimeout(() => void loadScript().catch(() => {}), START_WAIT)
  const live = () => driveConnected() && hasDriveToken()
  // 열 때·다시 볼 때: 받아 합치고, 지난번에 닫느라 못 올린 기록이 있으면 이어서 올린다
  const pull = () => { if (live() && document.visibilityState === 'visible') void pullFromDrive().catch(() => {}).then(() => pushIfPending()).then(() => pullPhotosFromDrive()).catch(() => {}) }
  // 켜자마자 하면 첫 화면이 버벅여서 시작 화면이 지나간 뒤에
  window.setTimeout(pull, START_WAIT)
  // 보고 있는 동안 5초마다 다른 기기(아이폰·갤럭시)에서 고친 기록을 받아 온다 (파일이 바뀌었을 때만), 사진은 1분마다
  // 인터넷이 약해 오래 걸리거나 실패하면 그만큼 쉬었다가 (최대 1분)
  const quick = async () => {
    let wait = 5_000
    if (live() && document.visibilityState === 'visible' && navigator.onLine) {
      const t = performance.now()
      const ok = await pullFromDrive().then(() => true, () => false)
      wait = ok ? Math.min(60_000, Math.max(5_000, (performance.now() - t) * 5)) : 30_000
    }
    window.setTimeout(() => void quick(), wait)
  }
  window.setTimeout(() => void quick(), START_WAIT + 5_000)
  window.setInterval(pull, 60_000)
  // 기록이 바뀌면 잠깐 기다렸다가 기록과 사진을 올린다 (바뀐 게 없으면 건너뛴다)
  let timer: number | undefined
  Dexie.on('storagemutated', () => {
    changes += 1
    window.clearTimeout(timer)
    timer = window.setTimeout(() => { if (live()) void backupToDrive().catch(() => {}) }, 1500)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pull()
    else if (live()) void backupToDrive().catch(() => {})
  })
}

/** 로그아웃한 뒤에도 이 기기에 남겨 둔 기록의 계정 (같은 계정으로 다시 들어오면 그대로 이어진다) */
export const keptAccount = () => getPref('keptAccount', '' as string) || undefined

async function accountOf(t: string): Promise<string | undefined> {
  try {
    const j = await (await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers: { Authorization: `Bearer ${t}` } })).json()
    const email = j?.user?.emailAddress as string | undefined
    if (email) setPref('driveAccount', email)
    return email
  } catch { return undefined }
}

/** 구글로 시작하기: 연결 → (다른 계정 기록이 남아 있으면 지울지 묻기) → 드라이브의 기록 받기(바뀐 것만 합침)
 *  → (이 기기에 사진이 없으면) 사진 받기 → 이 기기 기록 올리기 */
export async function signInWithGoogle(onStep?: (text: string) => void, confirmSwitch?: (old: string, next: string) => Promise<boolean>) {
  const t = await driveToken('consent')
  const kept = keptAccount()
  if (kept) {
    const now = await accountOf(t)
    if (now && kept !== now) {
      if (!(await (confirmSwitch?.(kept, now) ?? Promise.resolve(false)))) { disconnectDrive(true); setPref('keptAccount', kept); throw new Error('로그인을 취소했어요. 기록은 그대로 있어요.') }
      onStep?.('이 기기 기록 지우는 중…')
      await wipeLocal()
      for (const k of ['driveFileId', 'driveRoot', 'driveKey', 'drivePulledAt']) setPref(k, '')
      setPref('drivePulledPhotos', '{}'); setPref('driveRollFolders', '{}'); setPref('driveFrames', '{}')
      await driveToken()
    }
    setPref('keptAccount', '')
  }
  onStep?.('기록 받는 중…')
  const counts = await pullFromDrive(true)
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
/** 다른 기기(아이폰·갤럭시)가 드라이브에 올린 스캔 사진을 받아 롤에 붙인다.
 *  이 기기가 올린 폴더와 이미 받은 파일은 건너뛴다. 사진이 비어 있는 롤이 있을 때만 찾아본다. */
export function pullPhotosFromDrive(onProgress?: Progress): Promise<number> {
  pullingPhotos ??= (async () => {
    try {
      await repairThumbs()
      const rolls = (await db.rolls.toArray()).filter((r) => !r.deletedAt && r.status === 'imported')
      let empty = 0
      for (const r of rolls) if ((await db.frames.where('rollId').equals(r.id).count()) === 0) empty += 1
      if (!empty) return 0
      const t = await driveToken()
      const root = await rootFolder(t)
      // 받을 필요 없는 파일: 이 기기에 그 컷이 아직 있는 내 사진, 이미 받아서 그 컷이 남아 있는 사진.
      // (기기에서 사진이 지워졌으면 다시 받는다. 폴더 단위로 건너뛰지 않는다: 같은 이름 폴더를 다른 기기와 함께 쓸 수 있다)
      const have = new Set((await frameSpots()).map(([roll, index]) => `${roll.toLowerCase()}:${index}`))
      const ids = new Set(await db.frames.toCollection().primaryKeys())
      const sent: Record<string, string> = JSON.parse(getPref('driveFrames', '{}'))
      const mine = new Set(Object.entries(sent).filter(([frame]) => ids.has(frame)).map(([, v]) => v.split(':')[0]))
      const got: Record<string, string | 1> = JSON.parse(getPref('drivePulledPhotos', '{}'))
      const skip = (id: string) => mine.has(id) || (typeof got[id] === 'string' && (got[id] === '-' || have.has(got[id] as string)))
      const items: { id: string; name: string; mimeType: string }[] = []
      for (const f of (await listChildren(t, root)).filter((x) => x.mimeType === FOLDER)) {
        items.push(...(await listChildren(t, f.id)).filter((x) => x.mimeType.startsWith('image/') && !skip(x.id)))
      }
      onProgress?.(0, items.length)
      let files: File[] = []
      let count = 0
      for (const [i, it] of items.entries()) {
        const res = await fetch(downloadUrl(it.id), { headers: { Authorization: `Bearer ${t}` } })
        if (res.ok) {
          const b = await res.blob()
          const mark = readFilmchestMark(new Uint8Array(await b.arrayBuffer()))
          const key = mark ? `${mark.rollId.toLowerCase()}:${mark.frame}` : '-'
          got[it.id] = key
          if (key === '-' || !have.has(key)) files.push(new File([b], it.name, { type: b.type || 'image/jpeg' }))
          // 몇 장씩 바로 붙인다 (휴대폰 브라우저 메모리)
          if (files.length >= 6) { await restorePhotos(files); count += files.length; files = []; setPref('drivePulledPhotos', JSON.stringify(got)) }
        }
        onProgress?.(i + 1, items.length)
      }
      if (files.length) { await restorePhotos(files); count += files.length }
      setPref('drivePulledPhotos', JSON.stringify(got))
      return count
    } finally {
      pullingPhotos = undefined
    }
  })()
  return pullingPhotos
}

/** 로그아웃: 기록만 짧게 올리고(못 올려도 기기에 남아 있으니 괜찮다) 연결을 끊는다.
 *  기록·사진은 이 기기에 그대로 두고 시작 화면만 보인다. 같은 계정으로 다시 들어오면 바뀐 것만 맞춘다 */
export async function signOutKeep(onStep?: (text: string) => void) {
  onStep?.('기록 올리는 중…')
  await Promise.race([backupToDrive(true).catch(() => {}), new Promise((r) => setTimeout(r, 8000))])
  setPref('keptAccount', driveAccount() ?? '이전 계정')
  disconnectDrive(true)
}

/** 남겨 둔 다른 계정 기록을 지우고 로그인 없이 새로 시작 */
export async function clearKept() {
  await wipeLocal()
  disconnectDrive()
}
