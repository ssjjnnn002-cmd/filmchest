// 자동 복사: web/src/core/exposure.ts (node scripts/sync-galaxy-core.mjs). 여기서 고치지 말 것.
import { catalogMatch } from './cameras'
import { parseLens } from './optics'
import type { BodySpec, Camera, Lens, MeterShot } from './types'

// 상세 기록 다이얼의 규칙: 이 카메라·렌즈에 실제로 있는 값만 나온다.
// 순서: 렌즈에 든 셔터 → 카메라에 직접 넣은 사양 → 카메라 목록(catalog) → 기본값. 아이폰 BodySpec·DialState와 같은 규칙.

/** 다이얼 자리 값: P = -2, A(자동) = 0, B = -1, ⚡ = -3, 그 밖은 초 또는 f값 */
export const P = -2, A = 0, B = -1, FLASH = -3

const SHUTTERS = [1 / 8000, 1 / 4000, 1 / 2000, 1 / 1000, 1 / 500, 1 / 250, 1 / 125, 1 / 60, 1 / 30, 1 / 15, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8, 15, 30]
const STOPS = [1, 1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22, 32, 45, 64, 90]
const COMPS = Array.from({ length: 13 }, (_, i) => (i - 6) / 3)

export const nearest = (list: number[], v: number) =>
  list.reduce((b, x, i) => (Math.abs(Math.log2(x / v)) < Math.abs(Math.log2(list[b] / v)) ? i : b), 0)
const num = (s?: string) => { const m = s?.match(/\d+(\.\d+)?/); return m && +m[0] > 0 ? +m[0] : undefined }

/** 조리개 값. 3.5·29처럼 표준 단계가 아닌 양 끝 값도 넣는다 */
export function apertures(open: number, close: number) {
  const end = close >= open ? close : 22
  const list = STOPS.filter((x) => x >= open - 0.01 && x <= end + 0.01)
  if (!list.length || list[0] - open > 0.05) list.unshift(Math.round(open * 10) / 10)
  if (end / list[list.length - 1] > 1.05) list.push(Math.round(end * 10) / 10)
  return list
}
/** 셔터 속도. 1/400·1/6000처럼 표준 단계가 아닌 최고·최저 값도 넣는다 */
export function speeds(fastest: number, slowest: number) {
  const list = SHUTTERS.filter((t) => t >= 1 / fastest - 1e-9 && t <= slowest + 1e-9)
  for (const v of [1 / fastest, slowest]) if (!list.some((t) => Math.abs(Math.log2(t / v)) < 0.05)) list.push(v)
  return list.sort((a, b) => a - b)
}

// ───────── 카메라 사양

type Body = Pick<Camera, 'brand' | 'model'> & { style?: string; fixedLens?: string; spec?: BodySpec }

/** 목록(catalog)에 적힌 사양. 모르면 똑딱이는 완전 자동, 그 밖은 1/1000–1초에 자동 자리도 모두 */
export function catalogSpec(camera?: Body): BodySpec {
  const known = camera ? catalogMatch(camera.brand, camera.model) : undefined
  const compact = camera?.style === 'compact'
  const shutter = known?.shutter ?? (compact ? [] : [1000, 1])
  const program = known ? !!known.program : compact
  const auto = known?.auto ?? (shutter.length ? 'AS' : program ? '' : 'A')
  const spec: BodySpec = { shutter, auto, program }
  if (camera?.fixedLens) {
    const lens = parseLens(camera.fixedLens)
    spec.open = num(lens.open) ?? 2.8
    spec.close = num(lens.close) ?? known?.close ?? 22
  }
  return spec
}
export const bodySpec = (camera?: Body): BodySpec => ({ ...catalogSpec(camera), ...camera?.spec })

export const sameSpec = (a: BodySpec, b: BodySpec) =>
  a.auto === b.auto && a.program === b.program && a.open === b.open && a.close === b.close
  && a.shutter.length === b.shutter.length && a.shutter.every((v, i) => Math.abs(v - b.shutter[i]) < 1e-6)

const trim = (n: number) => String(Math.round(n * 10) / 10)
/** 초 → "4", "1/15" */
export const secText = (t: number) => (t >= 1 ? trim(t) : `1/${Math.round(1 / t)}`)
/** "4", "0.5", "1/15" → 초 */
export function parseSec(text: string) {
  const m = text.replace(/\s/g, '').match(/^(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?/)
  const v = m ? +m[1] / (m[2] ? +m[2] : 1) : 0
  return Number.isFinite(v) && v > 0 ? v : undefined
}
/** 넣은 글자 → [최고 1/x, 최저 초]. 못 읽거나 순서가 맞지 않으면 undefined */
export function parseRange(fast: string, slow: string): number[] | undefined {
  const f = num(fast.replace(/^\s*1\s*\//, '')), s = parseSec(slow)
  return f && s && 1 / f <= s ? [f, s] : undefined
}

/** 카메라 수정 화면의 칸 */
export interface SpecForm { manual: boolean; fast: string; slow: string; a: boolean; s: boolean; p: boolean; open: string; close: string }
export const specForm = (spec: BodySpec): SpecForm => ({
  manual: spec.shutter.length === 2, fast: spec.shutter.length ? trim(spec.shutter[0]) : '1000', slow: spec.shutter.length ? secText(spec.shutter[1]) : '1',
  a: spec.auto.includes('A'), s: spec.auto.includes('S'), p: spec.program,
  open: spec.open ? trim(spec.open) : '', close: spec.close ? trim(spec.close) : '',
})
/** 칸 → 저장할 사양. 목록 값과 같으면 undefined (목록이 고쳐지면 같이 따라가게) */
export function specFromForm(f: SpecForm, base: BodySpec): BodySpec | undefined {
  const spec: BodySpec = {
    shutter: f.manual ? parseRange(f.fast, f.slow) ?? (base.shutter.length ? base.shutter : [1000, 1]) : [],
    auto: `${f.a ? 'A' : ''}${f.manual && f.s ? 'S' : ''}`, program: f.p,
  }
  if (base.open !== undefined) {
    spec.open = num(f.open) ?? base.open
    spec.close = num(f.close) ?? base.close
  }
  return sameSpec(spec, base) ? undefined : spec
}

/** 카메라 화면 한 줄. 예: "셔터 1/4000–1초 · 수동", 모르는 카메라는 빈 글자 */
export function specLine(camera: Body) {
  if (!camera.spec && !catalogMatch(camera.brand, camera.model)?.shutter) return ''
  const spec = bodySpec(camera), manual = spec.shutter.length === 2
  const modes = [spec.program && 'P', spec.auto.includes('A') && 'A', manual && spec.auto.includes('S') && 'S', manual && 'M'].filter(Boolean)
  return [manual ? `셔터 1/${trim(spec.shutter[0])}–${secText(spec.shutter[1])}초` : '셔터 자동',
    modes.length === 1 && manual ? '수동' : modes.join('·')].filter(Boolean).join(' · ')
}

// ───────── 렌즈

/** 기록용 렌즈. shutter = 렌즈에 든 셔터 [최고 1/x, 최저 초] */
export interface DialLens { id: string; name: string; min: number; max: number; open: number; close: number; fixed?: boolean; shutter?: number[] }

/** 장비 탭 렌즈 → 기록용 렌즈 (비어 있으면 이름에서 읽고, 그래도 없으면 50mm · f/1.4–22) */
export function dialLens(l: Lens): DialLens {
  const parsed = parseLens(l.model)
  const min = l.focalMin && l.focalMin > 0 ? l.focalMin : parsed.focalMin || 50
  const max = l.zoom && l.focalMax && l.focalMax > min ? l.focalMax : min
  return { id: l.id, name: `${l.brand} ${l.model}`.trim(), min, max,
    open: num(l.apertureOpen) ?? num(parsed.open) ?? 1.4, close: num(l.apertureClose) ?? num(parsed.close) ?? 22,
    ...(l.shutter?.length === 2 ? { shutter: l.shutter } : {}) }
}
/** 렌즈 고정형: 이름(예: "Zuiko 42mm f/2.8")과 카메라 사양에서 */
export function fixedDialLens(name: string, camera?: Body): DialLens {
  const spec = bodySpec(camera ? { ...camera, fixedLens: name } : { brand: '', model: '', fixedLens: name })
  const mm = +(name.match(/(\d+)\s*mm/)?.[1] ?? 35)
  return { id: 'fixed', name, min: mm, max: mm, open: spec.open ?? 2.8, close: spec.close ?? 22, fixed: true }
}

// ───────── 다이얼 상태 (기록 화면과 컷 고치기가 같이 쓴다)

/** stops = 셔터 자리, ap = 조리개 자리(맨 끝 ⚡), comps = 고를 수 있는 노출 보정 */
export interface Dial { stops: number[]; ap: number[]; s: number; a: number; c: number; fullAuto: boolean; lastA: number; comps: number[] }

const pick = (list: number[], v: number) => {
  const at = list.map((x, i) => [x, i]).filter(([x]) => x > 0)
  return at.length ? at[nearest(at.map(([x]) => x), v)][1] : 0
}

/** 이 카메라·렌즈의 다이얼. 수동은 1/125 · f/8에서 시작 */
export function baseDial(camera: Body | undefined, lens: DialLens): Dial {
  const spec = bodySpec(camera), manual = spec.shutter.length === 2
  const hasA = spec.auto.includes('A'), fullAuto = !manual && spec.program && !hasA
  const range = lens.shutter ?? spec.shutter
  // P가 있으면 맨 앞, 조리개 우선이 있으면 A, 셔터를 고를 수 있으면 값과 B
  const stops = [...(spec.program ? [P] : []), ...(hasA || (!manual && !spec.program) ? [A] : []), ...(manual ? [...speeds(range[0], range[1]), B] : [])]
  // 셔터 우선이 있을 때만 조리개에도 A
  const ap = fullAuto ? [A, FLASH] : [...(spec.auto.includes('S') ? [A] : []), ...apertures(lens.open, lens.close), FLASH]
  const known = camera ? catalogMatch(camera.brand, camera.model) : undefined
  const comps = known?.comp ? (known.comp.length ? known.comp : [0]) : fullAuto ? [0] : COMPS
  const a = pick(ap, 8)
  return { stops, ap, s: manual ? pick(stops, 1 / 125) : 0, a, c: Math.max(0, comps.indexOf(0)), fullAuto, lastA: a, comps }
}

/** 자동으로 남은 예전 기록을 열 때만: 이 카메라에 없는 A 자리를 붙여 값이 몰래 바뀌지 않게 */
const withA = (d: Dial, key: 'stops' | 'ap'): Dial => {
  if (d[key].includes(A)) return d
  const at = key === 'stops' && d.stops[0] === P ? 1 : 0
  const list = [...d[key].slice(0, at), A, ...d[key].slice(at)]
  return key === 'stops' ? { ...d, stops: list, s: d.s >= at ? d.s + 1 : d.s } : { ...d, ap: list, a: d.a + 1, lastA: d.lastA + 1 }
}

export const dialOf = {
  program: (d: Dial) => d.stops[d.s] === P,
  flashIndex: (d: Dial) => d.ap.length - 1,
  flash: (d: Dial) => d.ap[d.a] === FLASH,
  shutter: (d: Dial) => { const v = d.stops[d.s]; return v === P || v === A || v === undefined ? null : v },
  aperture: (d: Dial) => { const v = d.ap[d.a]; return dialOf.program(d) || v === undefined || v <= 0 ? null : v },
  comp: (d: Dial) => (d.comps.length > 1 ? d.comps[d.c] ?? 0 : 0),
  mode: (d: Dial): MeterShot['mode'] => {
    if (dialOf.program(d)) return 'P'
    const a = dialOf.aperture(d), s = dialOf.shutter(d)
    return a != null && s != null ? 'M' : a != null ? 'A' : s != null ? 'S' : 'P'
  },
  shutterLabels: (d: Dial) => d.stops.map((t) => (t === P ? 'P' : t === A ? 'A' : t === B ? 'B' : t >= 1 ? `${t}"` : String(Math.round(1 / t)))),
  apLabels: (d: Dial) => d.ap.map((v) => (v === A ? 'A' : v === FLASH ? '⚡' : trim(v))),
  /** 주황으로 적을 칸 (P · A · B · ⚡) */
  accents: (list: number[]) => new Set(list.map((v, i) => (v <= 0 ? i : -1)).filter((i) => i >= 0)),
  toggleFlash: (d: Dial): Dial => (dialOf.flash(d) ? { ...d, a: d.lastA } : { ...d, lastA: d.a, a: dialOf.flashIndex(d) }),
  /** 기록된 컷 값으로 맞춘다. keep = 저장된 컷을 고칠 때 (자동으로 남긴 값은 자동 그대로 보인다) */
  fromShot: (shot: MeterShot, base: Dial, keep: boolean): Dial => {
    let d = base
    if (shot.shutter != null) {
      const s = shot.shutter < 0 ? d.stops.indexOf(B) : pick(d.stops, shot.shutter)
      if (s >= 0) d = { ...d, s }
    } else if (shot.mode === 'P' && d.stops.includes(P)) d = { ...d, s: d.stops.indexOf(P) }
    else {
      if (keep) d = withA(d, 'stops')
      if (d.stops.includes(A)) d = { ...d, s: d.stops.indexOf(A) }
    }
    if (shot.aperture != null) { if (!d.fullAuto) d = { ...d, a: pick(d.ap, shot.aperture) } } else {
      if (keep && !shot.flash && !dialOf.program(d)) d = withA(d, 'ap')
      if (d.ap.includes(A)) d = { ...d, a: d.ap.indexOf(A) }
    }
    const c = d.comps.reduce((b, x, i) => (Math.abs(x - shot.comp) < Math.abs(d.comps[b] - shot.comp) ? i : b), 0)
    return { ...d, c, lastA: d.a, a: shot.flash ? dialOf.flashIndex(d) : d.a }
  },
  /** 렌즈를 바꾸면 그 렌즈의 조리개(와 렌즈에 든 셔터)로. 값은 가장 가까운 곳 */
  relens: (d: Dial, base: Dial): Dial => {
    const s = d.stops[d.s]
    let next = base
    if (s === A) next = withA(next, 'stops')
    if (d.ap[d.a] === A) next = withA(next, 'ap')
    const at = (list: number[], v: number, other: number) => (v > 0 ? pick(list, v) : list.includes(v) ? list.indexOf(v) : other)
    const last = d.ap[d.lastA] ?? 8
    return { ...next, s: at(next.stops, s, next.s), a: at(next.ap, d.ap[d.a], next.a), lastA: last === FLASH ? next.a : at(next.ap, last, next.a), c: d.c }
  },
}
