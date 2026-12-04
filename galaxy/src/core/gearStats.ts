// 자동 복사: web/src/core/gearStats.ts (node scripts/sync-galaxy-core.mjs). 여기서 고치지 말 것.
import { parseLens } from './optics'
import { priceValue, styleName, type Camera, type Lens, type Roll } from './types'

/** 내 장비 통계 (구성·초점거리·조리개·롤당 비용·안 쓴 장비·판 장비). 아이폰 StatsView.gearStats와 같은 계산 */

export const focalBands: { name: string; lo: number; hi: number }[] = [
  { name: '초광각 ~23mm', lo: 1, hi: 23 }, { name: '광각 24–34mm', lo: 24, hi: 34 }, { name: '표준 35–60mm', lo: 35, hi: 60 },
  { name: '중망원 61–135mm', lo: 61, hi: 135 }, { name: '망원 136mm~', lo: 136, hi: 10_000 },
]
export const apertureBands: { name: string; hi: number }[] = [
  { name: 'f/1.4 이하', hi: 1.4 }, { name: 'f/2', hi: 2 }, { name: 'f/2.8', hi: 2.8 }, { name: 'f/3.5 이상', hi: 99 },
]

/** 렌즈가 걸치는 초점거리 구간 (줌은 걸치는 구간마다) */
export function focalBandIndexes(lens: Lens): number[] {
  const parsed = parseLens(lens.model)
  const min = lens.focalMin || parsed.focalMin
  if (!min) return []
  const max = Math.max(min, lens.focalMax || parsed.focalMax || min)
  return focalBands.flatMap((b, i) => (b.lo <= max && b.hi >= min ? [i] : []))
}

export function apertureBandIndex(lens: Lens): number | undefined {
  const text = (lens.apertureOpen || parseLens(lens.model).open).replace('–', '-').split('-')[0]
  const f = Number(text)
  if (!(f > 0)) return undefined
  const i = apertureBands.findIndex((b) => f <= b.hi + 0.001)
  return i < 0 ? undefined : i
}

/** 롤에 쓴 렌즈 id (처음 렌즈 + 바꾼 렌즈) */
export const rollLensIds = (roll: Roll) => new Set([roll.lensId, ...(roll.lensChanges ?? []).map((c) => c.lensId)].filter((x): x is string => !!x))

const count = (names: string[]) => {
  const m = new Map<string, number>()
  for (const n of names) m.set(n, (m.get(n) ?? 0) + 1)
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, n]) => ({ name, count: n }))
}

/** cameras·lenses는 휴지통 뺀 것, rollsAll은 휴지통 뺀 모든 롤, rolls는 기간 안 롤 */
export function gearStats(cameras: Camera[], lenses: Lens[], rollsAll: Roll[], rolls: Roll[], start: (r: Roll) => number, now = Date.now()) {
  const owned = cameras.filter((c) => !c.soldAt)
  const ownedLenses = lenses.filter((l) => !l.soldAt)
  const sold = cameras.length - owned.length + lenses.length - ownedLenses.length
  const digital = owned.filter((c) => c.digital).length

  const kinds = count(owned.map((c) => (c.digital ? '디지털' : styleName[c.style])))
  const brands = count(owned.map((c) => c.brand.trim()).filter(Boolean))
  const mounts = count(ownedLenses.map((l) => l.mount.trim()).filter(Boolean))

  const used = rolls.map(rollLensIds)
  const usedIn = (test: (l: Lens) => boolean) => used.filter((ids) => lenses.some((l) => ids.has(l.id) && test(l))).length
  const focal = focalBands.map((b, i) => ({ name: b.name, owned: ownedLenses.filter((l) => focalBandIndexes(l).includes(i)).length, used: usedIn((l) => focalBandIndexes(l).includes(i)) }))
  const aperture = apertureBands.map((b, i) => ({ name: b.name, owned: ownedLenses.filter((l) => apertureBandIndex(l) === i).length, used: usedIn((l) => apertureBandIndex(l) === i) }))

  // 롤당 비용: 카메라 값 ÷ 그 카메라로 찍은 롤 (여태까지)
  const perRoll = owned.filter((c) => !c.digital).flatMap((c) => {
    const price = priceValue(c.price)
    const n = rollsAll.filter((r) => r.cameraId === c.id).length
    return price > 0 && n > 0 ? [{ name: `${c.brand} ${c.model}`.trim(), cost: Math.floor(price / n), rolls: n }] : []
  }).sort((a, b) => a.cost - b.cost).slice(0, 6)

  // 오래 안 쓴 장비: 6개월 넘게 안 썼거나 아직 안 쓴 필름 카메라·렌즈
  const cutoff = new Date(now); cutoff.setMonth(cutoff.getMonth() - 6)
  const lastOf = (list: Roll[]) => (list.length ? Math.max(...list.map(start)) : undefined)
  const idle = [
    ...owned.filter((c) => !c.digital).map((c) => ({ name: `${c.brand} ${c.model}`.trim(), last: lastOf(rollsAll.filter((r) => r.cameraId === c.id)) })),
    ...ownedLenses.map((l) => ({ name: `${l.brand} ${l.model}`.trim(), last: lastOf(rollsAll.filter((r) => rollLensIds(r).has(l.id))) })),
  ].filter((x) => (x.last ?? 0) < cutoff.getTime()).sort((a, b) => (a.last ?? 0) - (b.last ?? 0)).slice(0, 8)
    .map((x) => ({ name: x.name, text: idleText(x.last, now) }))

  return { owned: owned.length, lenses: ownedLenses.length, sold, digital, kinds, brands, mounts, focal, aperture, perRoll, idle }
}

/** "8개월째" / "2년째" / "아직 안 씀" */
export function idleText(last: number | undefined, now = Date.now()): string {
  if (last === undefined) return '아직 안 씀'
  const a = new Date(last), b = new Date(now)
  let m = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth()
  if (b.getDate() < a.getDate()) m -= 1
  return m >= 12 ? `${Math.floor(m / 12)}년째` : `${Math.max(0, m)}개월째`
}
