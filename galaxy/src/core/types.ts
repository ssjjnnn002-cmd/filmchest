// 자동 복사: web/src/core/types.ts (Blob → 파일 경로만 바꿈). 여기서 고치지 말 것.
import { randomUUID } from 'expo-crypto'
// 앱(iOS)과 같은 데이터 구조. 저장은 IndexedDB(db.ts).

export type FilmFormat = '135' | '135-half' | '120-645' | '120-66' | '120-67' | '120-69'
  /** 특수 규격: 110 카트리지, 대형 시트 필름, 인스턴트 필름 (아이폰 FilmFormat과 같은 값) */
  | '110' | 'sheet-45' | 'sheet-810' | 'instax-mini' | 'instax-square' | 'instax-wide' | 'polaroid'
export type BodyStyle = 'slr' | 'compact' | 'rangefinder' | 'mediumFormat'
export type RollStatus = 'loaded' | 'finished' | 'atLab' | 'imported'
export type FilmProcess = 'C-41' | 'E-6' | 'B&W' | 'ECN-2' | 'instant'

export interface GeoPoint {
  latitude: number
  longitude: number
}

export interface ShootingDay {
  id: string
  startedAt: number // ms
  startFrame?: number
}

export interface LocationSegment {
  id: string
  startFrame: number
  name: string
  point?: GeoPoint
  memo?: string
  /** 현재 위치로 기록할 때 그 자리의 날씨 */
  weather?: WeatherNote
}

/** 날씨 (WMO 날씨 코드 + 기온) */
export interface WeatherNote {
  code: number
  temperature: number
}

export function weatherText(w: WeatherNote) {
  const c = w.code
  const t = c === 0 ? '맑음' : c <= 2 ? '구름 조금' : c === 3 ? '흐림' : c === 45 || c === 48 ? '안개'
    : c >= 51 && c <= 57 ? '이슬비' : c >= 61 && c <= 67 ? '비' : c >= 71 && c <= 77 ? '눈'
    : c >= 80 && c <= 82 ? '소나기' : c === 85 || c === 86 ? '눈발' : c >= 95 ? '뇌우' : '날씨'
  return `${t} ${Math.round(w.temperature)}°`
}

/** 카메라 노출 사양 (장비에서 직접 고친 값). shutter: [] = 직접 못 맞춤, [x, 초] = 1/x ~ 초. auto: 'A' 조리개 우선, 'S' 셔터 우선, 'AS' 둘 다, '' 없음 */
export interface BodySpec {
  shutter: number[]
  auto: string
  program: boolean
  /** 렌즈 일체형만: 최대·최소 조리개 */
  open?: number
  close?: number
}

export interface Camera {
  id: string
  brand: string
  model: string
  nickname?: string
  format: FilmFormat
  mount?: string
  fixedLens?: string
  style: BodyStyle
  styleManual: boolean
  color: string
  /** 예전 저장. 새 사진은 기기 파일로 두고, 여기엔 남기지 않는다. */
  photo?: string // 갤럭시: 기기 파일 경로
  /** 이 카메라 사진이 기기 파일로 있는지 */
  hasPhoto?: boolean
  /** 사진 썸네일 크기 (1 = 기본) */
  photoScale?: number
  /** 사진 위치 (칸 크기 대비 비율) */
  photoOffsetX?: number
  photoOffsetY?: number
  tags?: string[]
  /** 예전 방식 (액세서리 탭으로 옮긴 뒤 비운다) */
  accessories?: GearAccessory[]
  /** 이 카메라에 쓰는 액세서리 (액세서리 탭의 GearFilter id) */
  accessoryIds?: string[]
  battery?: string
  batteryAt?: number
  /** 필름을 먼저 끝까지 감아 두고 거꾸로 세는 카메라 (모르면 비움) */
  prewind?: boolean
  purchasedAt?: number
  price?: string
  seller?: string
  createdAt: number
  sortOrder: number
  /** 있으면 휴지통. 24시간이 지나면 장비 목록에서만 지운다. */
  deletedAt?: number
  /** 한 번이라도 렌즈를 불러오거나 빼면 true. 그 전엔 같은 마운트 렌즈를 모두 보여 준다. */
  lensesChosen?: boolean
  /** 이 카메라에 불러온 렌즈 id. 렌즈 목록의 등록은 그대로다. */
  lensIds?: string[]
  /** 디지털 카메라: 필름을 넣지 않는다 (장비·지출·통계에만, 렌즈는 어댑터로 같이 쓴다) */
  digital?: boolean
  /** 직접 고친 노출 사양. 없으면 카메라 목록 값 */
  spec?: BodySpec
  /** 판 날짜와 판 값. 있으면 '판 장비' (목록 맨 아래, 개수·필름 장착에서 빠진다) */
  soldAt?: number
  soldPrice?: string
}

export interface Lens {
  id: string
  brand: string
  model: string
  mount: string
  zoom?: boolean
  focalMin?: number
  focalMax?: number
  /** 최대개방. 예: "1.4", 가변 줌이면 "3.5–5.6" */
  apertureOpen?: string
  /** 최소개방. 예: "16" */
  apertureClose?: string
  /** 렌즈에 든 셔터 [최고 1/x, 최저 초]. 없으면 카메라 셔터 */
  shutter?: number[]
  hasPhoto?: boolean
  purchasedAt?: number
  price?: string
  seller?: string
  tags?: string[]
  createdAt: number
  /** 판 날짜와 판 값. 있으면 '판 장비' */
  soldAt?: number
  soldPrice?: string
}

export interface GearAccessory {
  id: string
  name: string
  price?: string
}

/** "123,000" → 123000 */
export const priceValue = (text?: string) => Number((text ?? '').replace(/\D/g, '')) || 0
export const FILTER_KIND = '필터'
export const defaultAccessoryKinds = [FILTER_KIND, '그립', '소프트 셔터 버튼', '스트랩', '스트랩 고리', '렌즈 후드', '렌즈 캡', '케이스',
  '플래시', '노출계', '삼각대', '릴리즈 케이블', '배터리', '어댑터', '기타']
export const kindOf = (a: { kind?: string }) => a.kind?.trim() || FILTER_KIND

const grouped = (n: number) => {
  const neg = n < 0
  const body = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return neg ? `-${body}` : body
}
/** 로케일 날짜 함수는 일부 안드로이드에서 앱을 종료시킨다. 숫자는 직접 적는다. */
export const priceText = (n: number) => `${grouped(n)}원`

/** 유통기한이 지난 기간 글자: 지났으면 "12일" / "8개월" / "2년" / "2년 3개월", 안 지났으면 undefined (아이폰 ExpiryText와 같음) */
export function expiredSince(expires: number, now = Date.now()): string | undefined {
  if (expires >= now) return undefined
  const a = new Date(expires), b = new Date(now)
  let m = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth()
  if (b.getDate() < a.getDate()) m -= 1
  if (m < 1) return `${Math.max(1, Math.floor((now - expires) / 86_400_000))}일`
  if (m < 12) return `${m}개월`
  return m % 12 === 0 ? `${m / 12}년` : `${Math.floor(m / 12)}년 ${m % 12}개월`
}
/** 롤 화면 한 줄: "유통기한 2024.03 · 2년 8개월 지남" */
export function expiryLine(expires: number, now = Date.now()) {
  const d = new Date(expires)
  const past = expiredSince(expires, now)
  return `유통기한 ${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}${past ? ` · ${past} 지남` : ''}`
}
export const groupedNumber = grouped
const pad2 = (n: number) => String(n).padStart(2, '0')
export function formatDate(ms: number) {
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`
}
export function formatDateTime(ms: number) {
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  return `${formatDate(ms)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** 액세서리 (필터, 그립, 스트랩 … 유형은 사용자가 더할 수 있다). 이름은 예전 필터 그대로 GearFilter */
export interface GearFilter {
  id: string
  /** 유형. 비어 있으면 필터 */
  kind?: string
  name: string
  diameter?: string
  /** 필터 그림 유리 색: 프리셋 이름(clear·nd·yellow…) 또는 #rrggbb. 없으면 이름으로 짐작 */
  glass?: string
  hasPhoto?: boolean
  purchasedAt?: number
  price?: string
  seller?: string
  tags?: string[]
  createdAt: number
}

/** custom = 직접 입력 (FilmLot.storagePlace) */
export type FilmStorage = 'fridge' | 'freezer' | 'drawer' | 'room' | 'custom'

export interface FilmLot {
  id: string
  filmId: string
  format: FilmFormat
  count: number
  /** 한 롤이 몇 장짜리인지 (24·36…). 없으면 규격 기본값 */
  exposures?: number
  lowAt: number
  storage: FilmStorage
  /** 보관 장소를 직접 적었을 때 (storage === 'custom') */
  storagePlace?: string
  expiresAt?: number
  purchasedAt?: number
  price?: string
  seller?: string
  createdAt: number
}

/** 롤 중간에 렌즈를 바꿔 낀 기록: startFrame번 컷부터 lensId */
export interface LensChange {
  id: string
  startFrame: number
  lensId: string
}

/** 카메라를 옮겨 이어 찍기: startFrame번 컷부터 이 카메라. from…은 그 전까지 쓰던 카메라 (A에서 찍다 빼서 B에 넣은 경우) */
export interface CameraChange {
  id: string
  startFrame: number
  cameraId?: string
  cameraBrand: string
  cameraModel: string
  fromCameraId?: string
  fromCameraBrand: string
  fromCameraModel: string
}

export interface Roll {
  id: string
  cameraId?: string
  /** 카메라를 지워도 롤에 남는 기록 */
  cameraBrand?: string
  cameraModel?: string
  cameraFormat?: FilmFormat
  cameraFixedLens?: string
  /** 처음(1번 컷부터) 끼운 렌즈 */
  lensId?: string
  /** 중간에 바꿔 낀 렌즈들 */
  lensChanges?: LensChange[]
  /** 중간에 다른 카메라로 옮겨 이어 찍은 기록. 지금 카메라는 cameraId */
  cameraChanges?: CameraChange[]
  /** 노출계로 남긴 컷별 기록 (필름 칸 번호 기준) */
  meterShots?: MeterShot[]
  /** 이 롤을 거꾸로 세며 찍었는지 */
  meterPrewind?: boolean
  /** 스캔에 붙일 때 노출 기록을 몇 칸 밀었는지. +1이면 1번 기록이 2번 사진 */
  meterOffset?: number
  filmId: string // '' = 알 수 없음
  shotISO?: number
  status: RollStatus
  loadedAt: number
  finishedAt?: number
  days: ShootingDay[]
  locations: LocationSegment[]
  /** 현상소 이름. 직접 현상했으면 SELF_DEV */
  lab?: string
  /** 몇 장짜리 필름인지 (24·36…). 없으면 규격 기본값 */
  exposures?: number
  /** 장착한 필름의 유통기한 (빈티지 필름이면 얼마나 지났는지 보려고). 재고에서 장착하면 그 재고 값 */
  filmExpiresAt?: number
  droppedAt?: number
  scanner?: string
  importedAt?: number
  frameCount?: number
  note?: string
  /** 사용자가 붙인 롤 제목 (없으면 필름 이름) */
  title?: string
  /** 메모를 롤 보관함 목록·카드에도 보여 줌 */
  noteInList?: boolean
  tags?: string[]
  favorite: boolean
  isArchive: boolean
  /** 보관함 썸네일로 쓸 사진 번호 (없으면 첫 장) */
  coverIndex?: number
  scanW?: number
  scanH?: number
  scanFormat?: string
  scanBytes?: number
  /** 있으면 휴지통. 24시간이 지나면 지운다. */
  deletedAt?: number
}

export interface Frame {
  id: string
  rollId: string
  index: number
  thumb?: string // 갤럭시: 기기 파일 경로
  takenAt?: number
  locationName?: string
  favorite: boolean
  w?: number
  h?: number
  bytes?: number
  name?: string
  /** 사용자가 돌린 방향 (시계 방향 90°×n, 0…3). 밀착 인화지에는 쓰지 않는다 */
  rotation?: number
  /** 촬영일·장소를 고쳐 사진 속 정보를 다시 쓴 시각. 드라이브 사진을 새로 올릴 때 본다 */
  metaAt?: number
}

/** 저장해 둔 원본(메타데이터 기록본) */
export interface Original {
  frameId: string
  rollId: string
  blob: string // 갤럭시: 기기 파일 경로
}

export const formatInfo: Record<FilmFormat, { name: string; aspect: number; perStrip: number; count: number; is120: boolean }> = {
  '135': { name: '35mm', aspect: 36 / 24, perStrip: 6, count: 36, is120: false },
  '135-half': { name: '35mm 하프', aspect: 18 / 24, perStrip: 12, count: 72, is120: false },
  '120-645': { name: '120 6×4.5', aspect: 41.5 / 56, perStrip: 4, count: 15, is120: true },
  '120-66': { name: '120 6×6', aspect: 1, perStrip: 3, count: 12, is120: true },
  '120-67': { name: '120 6×7', aspect: 70 / 56, perStrip: 3, count: 10, is120: true },
  '120-69': { name: '120 6×9', aspect: 84 / 56, perStrip: 2, count: 8, is120: true },
  '110': { name: '110', aspect: 17 / 13, perStrip: 4, count: 24, is120: false },
  'sheet-45': { name: '4×5 시트', aspect: 5 / 4, perStrip: 1, count: 1, is120: false },
  'sheet-810': { name: '8×10 시트', aspect: 10 / 8, perStrip: 1, count: 1, is120: false },
  'instax-mini': { name: '인스탁스 미니', aspect: 46 / 62, perStrip: 1, count: 10, is120: false },
  'instax-square': { name: '인스탁스 스퀘어', aspect: 1, perStrip: 1, count: 10, is120: false },
  'instax-wide': { name: '인스탁스 와이드', aspect: 99 / 62, perStrip: 1, count: 10, is120: false },
  'polaroid': { name: '폴라로이드', aspect: 79 / 77, perStrip: 1, count: 8, is120: false },
}

/** 필름 겉모양: 35mm 통 · 120 롤 · 110 카트리지 · 시트 필름 상자 · 인스턴트 팩 */
export type FilmPack = 'canister' | 'roll' | 'cartridge' | 'sheet' | 'instant'
export function filmPack(f: FilmFormat): FilmPack {
  if (formatInfo[f]?.is120) return 'roll'
  if (f === '110') return 'cartridge'
  if (f.startsWith('sheet')) return 'sheet'
  if (f.startsWith('instax') || f === 'polaroid') return 'instant'
  return 'canister'
}
/** 규격 묶음: 35mm · 120 · 110 · 시트 · 인스턴트 */
export function formatFamily(f: FilmFormat): { sort: string; title: string } {
  const p = filmPack(f)
  return p === 'roll' ? { sort: '1', title: '120' } : p === 'cartridge' ? { sort: '2', title: '110' }
    : p === 'sheet' ? { sort: '3', title: '시트 필름' } : p === 'instant' ? { sort: '4', title: '인스턴트' } : { sort: '0', title: '35mm' }
}

/** 자가현상은 현상소 칸에 이 이름으로 적는다 (다른 기기·통계·검색·사진 정보에서도 그대로 보이게) */
export const SELF_DEV = '자가현상'
export const isSelfDev = (r: { lab?: string }) => r.lab === SELF_DEV

/** 이 롤이 몇 장짜리인지: 적어 둔 장수, 없으면 규격 기본값 */
export const rollShots = (r: Pick<Roll, 'exposures'>, format: FilmFormat) => r.exposures || formatInfo[format].count
/** 장수 고르기 추천 (규격에 따라 나오는 장수가 하나면 없음) */
export const shotChoices = (format: FilmFormat): number[] =>
  format === '135' ? [12, 24, 27, 36] : format === '135-half' ? [24, 48, 54, 72] : format === '110' ? [12, 24] : []

export const statusName: Record<RollStatus, string> = {
  loaded: '촬영 중',
  finished: '촬영 완료',
  atLab: '현상 맡김',
  imported: '완료',
}

export const styleName: Record<BodyStyle, string> = {
  slr: 'SLR',
  compact: 'P&S',
  rangefinder: 'RF',
  mediumFormat: '중형',
}

export const uid = () => randomUUID()

/** n번 컷을 찍을 때 끼워 둔 렌즈 */
export function lensIdAt(roll: Roll, frame: number): string | undefined {
  const change = [...(roll.lensChanges ?? [])].sort((a, b) => b.startFrame - a.startFrame).find((c) => c.startFrame <= frame)
  return change?.lensId ?? roll.lensId
}

/** n번 컷을 찍은 카메라 (옮긴 기록이 없으면 롤 카메라) */
export function cameraAt(roll: Roll, frame: number): { cameraId?: string; brand?: string; model?: string } {
  const list = [...(roll.cameraChanges ?? [])].sort((a, b) => a.startFrame - b.startFrame)
  const hit = [...list].reverse().find((c) => c.startFrame <= frame)
  if (hit) return { cameraId: hit.cameraId, brand: hit.cameraBrand, model: hit.cameraModel }
  if (list[0]) return { cameraId: list[0].fromCameraId, brand: list[0].fromCameraBrand, model: list[0].fromCameraModel }
  return { cameraId: roll.cameraId, brand: roll.cameraBrand, model: roll.cameraModel }
}

/** 카메라를 옮겨 이어 찍었으면 "1–14번 X-700 · 15번부터 FM2" (아이폰과 같음) */
export function cameraHistoryText(roll: Roll): string | undefined {
  const list = [...(roll.cameraChanges ?? [])].sort((a, b) => a.startFrame - b.startFrame)
  if (!list.length) return undefined
  const parts = [`1–${list[0].startFrame - 1}번 ${list[0].fromCameraModel}`]
  list.forEach((c, i) => parts.push(i + 1 < list.length ? `${c.startFrame}–${list[i + 1].startFrame - 1}번 ${c.cameraModel}` : `${c.startFrame}번부터 ${c.cameraModel}`))
  return parts.join(' · ')
}

/** 노출계로 남긴 한 컷. pos는 필름 칸 번호, order는 찍은 순서 */
export interface MeterShot {
  pos: number
  order: number
  mode: 'P' | 'A' | 'S' | 'M'
  aperture: number | null
  shutter: number | null
  /** 노출 보정 (스톱) */
  comp: number
  flash: boolean
  /** 측정값 (ISO 100 기준 EV) */
  ev: number
  focal: number | null
  at: string | null
  edited: boolean
  /** 끼운 필터 (예: ND8, 노랑) */
  filters?: string[]
  /** 메모 템플릿 태그 */
  tags?: string[]
  memo?: string
  /** 찍은 장소 (상세 기록: 기본은 그때 현재 위치, 고칠 수 있음) */
  place?: string
  lat?: number
  lon?: number
  /** 그 컷에 끼운 렌즈 (장비 탭 렌즈 id) */
  lensId?: string | null
  /** 카메라에 맞춘 ISO (필름 감도와 다르게 맞췄을 때만. 낮으면 오버, 높으면 언더) */
  iso?: number
}

/** 규격별 한 롤 컷 수 */
export const framesPerRoll: Record<FilmFormat, number> = {
  '135': 36, '135-half': 72, '120-645': 15, '120-66': 12, '120-67': 10, '120-69': 8,
  '110': 24, 'sheet-45': 1, 'sheet-810': 1, 'instax-mini': 10, 'instax-square': 10, 'instax-wide': 10, 'polaroid': 8,
}

/** 롤 보관함 프로젝트(폴더). 한 롤을 여러 프로젝트에 넣을 수 있다 */
export interface Project {
  id: string
  name: string
  memo?: string
  /** projectPalette 순서 (0–15) */
  color: number
  archived: boolean
  createdAt: number
  rollIds: string[]
}

/** 프로젝트 폴더 색 16가지 (아이폰·갤럭시와 같은 순서) */
export const projectPalette = ['#E0552E', '#F08C2E', '#F2C230', '#B8C93A', '#5DB55B', '#2FA58F', '#2EA3C9', '#3F7FE0',
  '#5B5FD6', '#8C55D6', '#C24FB5', '#E05A8A', '#A0705A', '#7A7F87', '#3A3A3E', '#C9B79C']
