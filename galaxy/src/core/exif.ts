// 자동 복사: web/src/core/exif.ts (node scripts/sync-galaxy-core.mjs). 여기서 고치지 말 것.
import piexif from 'piexifjs'
import type { FilmStock } from './films'
import { filmDisplayName } from './films'
import type { GeoPoint, LocationSegment, MeterShot, Roll } from './types'
import { uid } from './types'

// JPEG의 EXIF만 바꾼다 (이미지 데이터는 그대로 → 화질 손실 없음).
// TIFF 등은 메타데이터를 쓰지 않고 원본 그대로 둔다.

export interface FrameMeta {
  frame: number
  frameCount: number
  date?: number // 없으면 원본 날짜 유지
  locationName?: string
  memo?: string
  point?: GeoPoint
  cameraBrand?: string // 없으면 원본 기기 정보 유지
  cameraModel?: string
  lens?: string
  film?: FilmStock
  iso?: number
  lab?: string
  scanner?: string
  /** 사진 앱에서 다시 찾을 표식. 캡션에는 넣지 않는다. */
  rollId?: string
  /** 노출계에서 이 칸에 남겨 둔 설정. 칸 번호가 같은 장에만 넣는다. */
  exposure?: Pick<MeterShot, 'aperture' | 'shutter' | 'comp' | 'flash' | 'mode'>
  /** 다시 쓸 때: 새 기록에 위치가 없으면 예전 GPS를 지운다 */
  replace?: boolean
}

export function caption(m: FrameMeta) {
  return [m.film ? filmDisplayName(m.film) : undefined, `${m.frame}/${m.frameCount}`, m.locationName, m.memo, m.lab, m.scanner]
    .filter((x): x is string => !!x && x.length > 0)
    .join(' · ')
}

export function keywords(m: FrameMeta) {
  const k = ['필름']
  if (m.cameraBrand) k.push(`${m.cameraBrand} ${m.cameraModel ?? ''}`.trim())
  if (m.film) k.push(filmDisplayName(m.film), m.film.process)
  if (m.lens) k.push(m.lens)
  if (m.locationName) k.push(m.locationName)
  if (m.lab) k.push(m.lab)
  if (m.scanner) k.push(m.scanner)
  if (m.rollId) k.push(`filmchest:${m.rollId}:${m.frame}`)
  return k
}

// --- 바이너리 문자열 도우미 (piexif는 바이너리 문자열을 쓴다)

function bytesToBinary(bytes: Uint8Array) {
  let s = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk))
  return s
}

function binaryToBytes(s: string) {
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff
  return out
}

/** 촬영 정보가 든 앞부분의 끝 (그림 데이터가 시작하는 자리). 모양이 다르면 파일 끝.
 *  그림 데이터까지 글자로 바꾸면 갤럭시에선 사진 한 장에 몇 초씩 걸린다 */
export function headEnd(data: Uint8Array) {
  let at = 2
  while (at + 4 <= data.length && data[at] === 0xff) {
    if (data[at + 1] === 0xda) return at + 2
    at += ((data[at + 2] << 8) | data[at + 3]) + 2
  }
  return data.length
}
const headBinary = (data: Uint8Array) => bytesToBinary(data.subarray(0, headEnd(data)))

const POINTERS = [0x8769, 0x8825, 0xa005] // 촬영 정보·위치·호환 칸이 있는 자리를 가리키는 태그
const TYPE_BYTES: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 }

/** piexif가 만든 촬영 정보를 표준 모양으로 다시 짠다.
 *  piexif는 촬영 정보·위치 칸 끝에 있어야 할 '다음 칸 주소'(4바이트 0)를 빠뜨리고, 태그 순서와 짝수 자리도 지키지 않는다.
 *  그러면 엄격하게 읽는 갤러리는 끝 표시 자리의 엉뚱한 숫자를 주소로 알고 위치를 버릴 수 있다 */
function standardExif(exif: string) {
  const src = binaryToBytes(exif).subarray(6) // "Exif\0\0" 다음부터가 기준 자리
  const v = new DataView(src.buffer, src.byteOffset, src.byteLength)
  interface Row { tag: number; type: number; count: number; data: Uint8Array; sub?: Row[] }
  const read = (at: number): Row[] => Array.from({ length: v.getUint16(at) }, (_, i) => {
    const e = at + 2 + i * 12
    const tag = v.getUint16(e), type = v.getUint16(e + 2), count = v.getUint32(e + 4)
    const size = count * (TYPE_BYTES[type] ?? 1)
    const from = size > 4 ? v.getUint32(e + 8) : e + 8
    return { tag, type, count, data: src.slice(from, from + size), sub: POINTERS.includes(tag) ? read(v.getUint32(e + 8)) : undefined }
  }).sort((x, y) => x.tag - y.tag)
  const even = (n: number) => n + (n % 2)
  const size = (rows: Row[]): number => 2 + rows.length * 12 + 4
    + rows.reduce((n, r) => n + (r.sub ? size(r.sub) : r.data.length > 4 ? even(r.data.length) : 0), 0)
  const root = read(v.getUint32(4))
  const out = new Uint8Array(8 + size(root))
  const o = new DataView(out.buffer)
  out.set([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8])
  /** 칸 하나를 at에 쓰고 그 뒤 빈 자리를 돌려준다. '다음 칸 주소'는 0으로 남는다 */
  const write = (rows: Row[], at: number): number => {
    o.setUint16(at, rows.length)
    let free = at + 2 + rows.length * 12 + 4
    rows.forEach((r, i) => {
      const e = at + 2 + i * 12
      o.setUint16(e, r.tag); o.setUint16(e + 2, r.type); o.setUint32(e + 4, r.count)
      if (r.sub) { o.setUint32(e + 8, free); free = write(r.sub, free) }
      else if (r.data.length > 4) { o.setUint32(e + 8, free); out.set(r.data, free); free += even(r.data.length) }
      else out.set(r.data, e + 8)
    })
    return free
  }
  write(root, 8)
  return 'Exif\0\0' + bytesToBinary(out)
}

/** 앞부분만 새 촬영 정보로 바꾸고 그림 데이터는 그대로 붙인다 */
function insertExif(exif: string, data: Uint8Array) {
  const end = headEnd(data)
  const head = binaryToBytes(piexif.insert(standardExif(exif), bytesToBinary(data.subarray(0, end))))
  const out = new Uint8Array(head.length + data.length - end)
  out.set(head)
  out.set(data.subarray(end), head.length)
  return out
}

/** UTF-8로 인코딩한 바이트를 바이너리 문자열로 (한글 캡션용) */
const utf8Binary = (s: string) => bytesToBinary(new TextEncoder().encode(s))
const binaryUtf8 = (s: string) => new TextDecoder().decode(binaryToBytes(s))

/** 윈도우 XP* 태그: UCS-2LE 바이트 배열 */
function ucs2(s: string) {
  const out: number[] = []
  for (const ch of s + '\0') {
    const c = ch.charCodeAt(0)
    out.push(c & 0xff, c >> 8)
  }
  return out
}

const pad = (n: number) => String(n).padStart(2, '0')

/** EXIF 날짜 문자열 "yyyy:MM:dd HH:mm:ss" (기기 현지 시각) */
export function exifDate(ms: number) {
  const d = new Date(ms)
  return `${d.getFullYear()}:${pad(d.getMonth() + 1)}:${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function parseExifDate(s?: string): number | undefined {
  const m = s?.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/)
  if (!m) return undefined
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime()
}

function toDMS(value: number): [number, number][] {
  // 초부터 반올림해야 60초·60분이 나오지 않는다
  const all = Math.round(Math.abs(value) * 3600 * 10000)
  const minute = 60 * 10000, degree = 60 * minute
  return [[Math.floor(all / degree), 1], [Math.floor((all % degree) / minute), 1], [all % minute, 10000]]
}

export const isJpeg = (data: Uint8Array) => data[0] === 0xff && data[1] === 0xd8

/** 스캔 파일에서 스캐너 정보 읽기 */
export function readScanner(data: Uint8Array): { name?: string; make?: string; model?: string; software?: string } {
  if (!isJpeg(data)) return {}
  try {
    const ex = piexif.load(bytesToBinary(data.subarray(0, Math.min(data.length, 256 * 1024))))
    const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/\0/g, '').trim() || undefined : undefined)
    const make = clean(ex['0th']?.[piexif.ImageIFD.Make])
    const model = clean(ex['0th']?.[piexif.ImageIFD.Model])
    const software = clean(ex['0th']?.[piexif.ImageIFD.Software])
    return { name: scannerName(make, model, software), make, model, software }
  } catch {
    return {}
  }
}

export function scannerName(make?: string, model?: string, software?: string): string | undefined {
  const all = [make, model, software].filter(Boolean).join(' ').toUpperCase()
  if (!all) return undefined
  const suffix = model ? ` ${model}` : ''
  if (all.includes('NORITSU') || all.includes('EZ CONTROLLER')) {
    if (model?.toUpperCase().includes('EZ CONTROLLER')) return 'Noritsu · EZ Controller'
    if (model && !model.toUpperCase().includes('NORITSU')) return `Noritsu ${model}`
    return model ?? 'Noritsu'
  }
  const sp = ['SP-3000', 'SP3000', 'SP-500', 'SP500', 'SP-2000'].find((k) => all.includes(k))
  if (all.includes('FRONTIER') || sp) return `Fujifilm Frontier${sp ? ` ${sp}` : ''}`
  if (all.includes('IMACON') || all.includes('FLEXTIGHT') || all.includes('FLEXCOLOR')) return 'Hasselblad Flextight'
  if (all.includes('PAKON')) return `Kodak Pakon${suffix}`
  if (all.includes('COOLSCAN') || (all.includes('NIKON') && all.includes('LS-'))) return `Nikon Coolscan${suffix}`
  if (all.includes('EPSON')) return `Epson${suffix.replace(' EPSON', '')}`
  if (all.includes('PLUSTEK')) return `Plustek${suffix}`
  if (all.includes('SILVERFAST')) return 'SilverFast'
  if (all.includes('VUESCAN')) return 'VueScan'
  return [make, model].filter(Boolean).join(' ') || undefined
}

/** 메타데이터를 써 넣은 새 JPEG. JPEG가 아니면 원본 그대로. */
export function writeMeta(data: Uint8Array, m: FrameMeta): Uint8Array {
  if (!isJpeg(data)) return data
  let ex: Record<string, Record<number, unknown>>
  try {
    ex = piexif.load(headBinary(data))
  } catch {
    ex = { '0th': {}, Exif: {}, GPS: {}, Interop: {}, '1st': {}, thumbnail: null as never }
  }
  ex['0th'] ??= {}
  ex.Exif ??= {}
  ex.GPS ??= {}
  // 썸네일/호환 문제가 잦은 1st IFD는 비운다
  ex['1st'] = {}
  ;(ex as Record<string, unknown>).thumbnail = null

  const I = piexif.ImageIFD, E = piexif.ExifIFD, G = piexif.GPSIFD
  const cap = caption(m)

  if (m.date !== undefined) ex.Exif[E.DateTimeOriginal] = exifDate(m.date)
  if (m.cameraBrand) ex['0th'][I.Make] = utf8Binary(m.cameraBrand)
  if (m.cameraModel) ex['0th'][I.Model] = utf8Binary(m.cameraModel)
  if (m.lens) ex.Exif[E.LensModel] = utf8Binary(m.lens)
  if (m.iso) ex.Exif[E.ISOSpeedRatings] = m.iso
  if (m.scanner) ex['0th'][I.Software] = utf8Binary(m.scanner)
  ex['0th'][I.ImageDescription] = utf8Binary(cap)
  ex['0th'][I.XPComment] = ucs2(cap)
  ex['0th'][I.XPKeywords] = ucs2(keywords(m).join(';'))
  // 롤 표식은 사진 앱·다른 앱이 지우기 어려운 EXIF 사용자 설명에도 남긴다 (복구용)
  if (m.rollId) ex.Exif[E.UserComment] = `ASCII\0\0\0filmchest:${m.rollId}:${m.frame}`
  if (m.replace) ex.GPS = {}
  if (m.point) {
    ex.GPS[G.GPSVersionID] = [2, 3, 0, 0] // 표준에서 꼭 넣으라는 표시. 없으면 위치를 읽지 않는 갤러리가 있다
    ex.GPS[G.GPSLatitudeRef] = m.point.latitude >= 0 ? 'N' : 'S'
    ex.GPS[G.GPSLatitude] = toDMS(m.point.latitude)
    ex.GPS[G.GPSLongitudeRef] = m.point.longitude >= 0 ? 'E' : 'W'
    ex.GPS[G.GPSLongitude] = toDMS(m.point.longitude)
  }
  if (m.exposure) writeExposure(ex.Exif, E, m.exposure)
  return insertExif(piexif.dump(ex), data)
}

/** 읽기 (테스트/확인용) */
export function readMeta(data: Uint8Array) {
  const ex = piexif.load(headBinary(data))
  const I = piexif.ImageIFD, E = piexif.ExifIFD, G = piexif.GPSIFD
  const str = (v: unknown) => (typeof v === 'string' ? binaryUtf8(v).replace(/\0/g, '') : undefined)
  return {
    dateTimeOriginal: ex.Exif?.[E.DateTimeOriginal] as string | undefined,
    dateTimeDigitized: ex.Exif?.[E.DateTimeDigitized] as string | undefined,
    make: str(ex['0th']?.[I.Make]),
    model: str(ex['0th']?.[I.Model]),
    lens: str(ex.Exif?.[E.LensModel]),
    iso: ex.Exif?.[E.ISOSpeedRatings] as number | undefined,
    caption: str(ex['0th']?.[I.ImageDescription]),
    latRef: ex.GPS?.[G.GPSLatitudeRef] as string | undefined,
    fNumber: ratio(ex.Exif?.[E.FNumber]),
    exposureTime: ratio(ex.Exif?.[E.ExposureTime]),
    exposureBias: ratio(ex.Exif?.[E.ExposureBiasValue]),
    exposureProgram: ex.Exif?.[E.ExposureProgram] as number | undefined,
    flash: ex.Exif?.[E.Flash] as number | undefined,
  }
}

const exposureProgram: Record<MeterShot['mode'], number> = { M: 1, P: 2, A: 3, S: 4 }

/** 조리개·셔터·보정·플래시·모드를 EXIF에 넣는다. 비어 있는 값은 쓰지 않는다. */
function writeExposure(
  exif: Record<number, unknown>,
  E: typeof piexif.ExifIFD,
  e: NonNullable<FrameMeta['exposure']>,
) {
  if (e.aperture && e.aperture > 0) exif[E.FNumber] = fStop(e.aperture)
  if (e.shutter && e.shutter > 0) exif[E.ExposureTime] = shutterRational(e.shutter)
  if (e.comp) exif[E.ExposureBiasValue] = [Math.round(e.comp * 3), 3]
  exif[E.Flash] = e.flash ? 1 : 0
  const program = exposureProgram[e.mode]
  if (program) exif[E.ExposureProgram] = program
}

function fStop(n: number): [number, number] {
  const tenths = Math.round(n * 10)
  return tenths % 10 === 0 ? [tenths / 10, 1] : [tenths, 10]
}

function shutterRational(seconds: number): [number, number] {
  if (seconds >= 1) return [Math.round(seconds), 1]
  return [1, Math.max(1, Math.round(1 / seconds))]
}

function ratio(v: unknown): number | undefined {
  if (Array.isArray(v) && v.length >= 2 && Number(v[1])) return Number(v[0]) / Number(v[1])
  if (typeof v === 'number') return v
  return undefined
}

/** 이 앱이 사진에 남긴 롤 표식 */
/** 이 앱(아이폰·웹·갤럭시)이 사진에 남긴 롤 표식. EXIF·IPTC·XMP 어디에 있든 파일 앞부분 바이트에서 찾는다 (UTF-16 윈도우 태그 포함) */
export function readFilmchestMark(data: Uint8Array): { rollId: string; frame: number } | undefined {
  const head = data.subarray(0, Math.min(data.length, 512 * 1024))
  const ascii = bytesToBinary(head)
  const re = /filmchest:([0-9a-fA-F-]{36}):(\d+)/
  let m = ascii.match(re)
  if (!m) m = ascii.replace(/\0/g, '').match(re)
  return m ? { rollId: m[1], frame: Number(m[2]) } : undefined
}

/** 사진 파일의 방향 정보만 바꿔 시계 방향 90°×turns로 보이게 한다 (다시 압축하지 않아 화질·촬영 정보가 그대로). JPEG만. */
export function withRotation(data: Uint8Array, turns: number): Uint8Array {
  const t = ((turns % 4) + 4) % 4
  if (!t || !isJpeg(data)) return data
  try {
    let ex: Record<string, Record<number, unknown>>
    try { ex = piexif.load(headBinary(data)) } catch { ex = { '0th': {}, Exif: {}, GPS: {}, Interop: {}, '1st': {} } }
    ex['0th'] = { ...(ex['0th'] ?? {}), [piexif.ImageIFD.Orientation]: [1, 6, 3, 8][t] }
    return insertExif(piexif.dump(ex), data)
  } catch {
    return data
  }
}

/** 표식이 없을 때: 이 앱이 적은 사진 정보(설명의 "필름 · 3/36 · …", 카메라, 찍은 날)로 롤을 짐작한다 */
export function guessRollFromMeta(data: Uint8Array): { key: string; frame?: number; frameCount?: number; film?: string; make?: string; model?: string; date?: number } | undefined {
  if (!isJpeg(data)) return undefined
  try {
    const m = readMeta(data)
    const parts = (m.caption ?? '').split(' · ').map((x) => x.trim())
    const at = parts.findIndex((x) => /^\d+\/\d+$/.test(x))
    const [frame, frameCount] = at >= 0 ? parts[at].split('/').map(Number) : []
    const film = at > 0 ? parts[0] : undefined
    const d = (m.dateTimeOriginal ?? m.dateTimeDigitized)?.match(/^(\d{4}):(\d{2}):(\d{2})/)
    const date = d ? new Date(`${d[1]}-${d[2]}-${d[3]}T12:00:00`).getTime() : undefined
    // 필름 이름이나 컷 번호가 있어야 이 앱이 내보낸 사진으로 본다
    if (!film && at < 0) return undefined
    const day = d ? `${d[1]}${d[2]}${d[3]}` : 'nodate'
    return { key: [m.make ?? '', m.model ?? '', film ?? '', day].join('|'), frame, frameCount, film, make: m.make, model: m.model, date }
  } catch {
    return undefined
  }
}

/** 복구용: 이 앱이 사진에 적은 장소·좌표·메모·현상소·스캐너·찍은 시각 (아이폰·웹·갤럭시 공통 형식) */
export function readPhotoInfo(data: Uint8Array): { date?: number; place?: string; point?: { latitude: number; longitude: number }; memo?: string; lab?: string; scanner?: string } {
  if (!isJpeg(data)) return {}
  try {
    const ex = piexif.load(headBinary(data))
    const I = piexif.ImageIFD, E = piexif.ExifIFD, G = piexif.GPSIFD
    const str = (v: unknown) => (typeof v === 'string' ? binaryUtf8(v).replace(/\0/g, '').trim() || undefined : undefined)
    const ucs = (v: unknown) => {
      if (!Array.isArray(v)) return ''
      let s = ''
      for (let i = 0; i + 1 < v.length; i += 2) { const c = (v[i] as number) | ((v[i + 1] as number) << 8); if (!c) break; s += String.fromCharCode(c) }
      return s
    }
    const caption = str(ex['0th']?.[I.ImageDescription]) ?? ''
    const keywords = new Set(ucs(ex['0th']?.[I.XPKeywords]).split(';').map((x) => x.trim()).filter(Boolean))
    // 아이폰은 IPTC 키워드라 EXIF엔 없을 수 있다 → 파일 안 IPTC 글자에서도 찾는다
    const raw = new TextDecoder().decode(data.subarray(0, Math.min(data.length, 256 * 1024)))
    const scanner = str(ex['0th']?.[I.Software])
    const parts = caption.split(' · ').map((x) => x.trim())
    const at = parts.findIndex((x) => /^\d+\/\d+$/.test(x))
    const rest = parts.slice(at + 1).filter((x) => x && x !== scanner)
    const known = (x: string) => keywords.has(x) || (keywords.size === 0 && raw.split(x).length > 2)
    const dms = (v: unknown) => (Array.isArray(v) && v.length === 3 ? v.reduce((n: number, p, i) => n + (Number(p[0]) / Number(p[1] || 1)) / 60 ** i, 0) : undefined)
    const lat = dms(ex.GPS?.[G.GPSLatitude]), lon = dms(ex.GPS?.[G.GPSLongitude])
    const point = lat !== undefined && lon !== undefined
      ? { latitude: ex.GPS?.[G.GPSLatitudeRef] === 'S' ? -lat : lat, longitude: ex.GPS?.[G.GPSLongitudeRef] === 'W' ? -lon : lon } : undefined
    let place: string | undefined
    if (rest[0] && known(rest[0]) && (point || rest.filter(known).length >= 2)) place = rest[0]
    const others = rest.filter((x) => x !== place)
    const d = (ex.Exif?.[E.DateTimeOriginal] as string | undefined)?.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/)
    return {
      date: d ? new Date(+d[1], +d[2] - 1, +d[3], +d[4], +d[5], +d[6]).getTime() : undefined,
      place, point, scanner,
      lab: [...others].reverse().find(known),
      memo: others.find((x) => !known(x)),
    }
  } catch {
    return {}
  }
}

/** 복구한 사진들로 롤의 빈 정보만 채운다 (장소 구간·현상소·스캐너·맡긴 날·불러온 날·해상도·용량) */
export function rollPatchFromPhotos(roll: Roll, items: { frame: number; info: ReturnType<typeof readPhotoInfo>; w?: number; h?: number; bytes?: number }[]): Partial<Roll> {
  const patch: Partial<Roll> = {}
  const sorted = [...items].sort((a, b) => a.frame - b.frame)
  const dates = sorted.map((x) => x.info.date).filter((d): d is number => !!d)
  const first = dates.length ? Math.min(...dates) : undefined
  const pick = <K extends 'lab' | 'scanner'>(k: K) => sorted.map((x) => x.info[k]).find(Boolean)
  if (!roll.days.length && first) { patch.days = [{ id: uid(), startedAt: first, startFrame: 1 }]; patch.loadedAt = first }
  if (!roll.lab && pick('lab')) patch.lab = pick('lab')
  if (!roll.scanner && pick('scanner')) patch.scanner = pick('scanner')
  if (!roll.droppedAt) patch.droppedAt = roll.days[0]?.startedAt ?? first
  if (!roll.importedAt) patch.importedAt = Date.now()
  const big = sorted.reduce((m, x) => ((x.w ?? 0) > (m.w ?? 0) ? x : m), sorted[0])
  if (big?.w && (roll.scanW ?? 0) < big.w) { patch.scanW = big.w; patch.scanH = big.h }
  if (!roll.scanFormat) patch.scanFormat = 'JPG'
  patch.scanBytes = (roll.scanBytes ?? 0) + sorted.reduce((n, x) => n + (x.bytes ?? 0), 0)
  if (!roll.locations.length) {
    const segs: LocationSegment[] = []
    for (const x of sorted) {
      if (!x.info.place || segs[segs.length - 1]?.name === x.info.place) continue
      segs.push({ id: uid(), startFrame: x.frame, name: x.info.place, point: x.info.point, memo: x.info.memo })
    }
    if (segs.length) patch.locations = segs
  }
  return patch
}
