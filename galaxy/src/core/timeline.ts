// 자동 복사: web/src/core/timeline.ts (node scripts/sync-galaxy-core.mjs). 여기서 고치지 말 것.
import { uid, type GeoPoint, type LocationSegment, type Roll, type ShootingDay } from './types'

export interface FrameInfo {
  frame: number
  date: number
  location?: LocationSegment
}

/** 촬영일 순서. 모두 시작 컷이 있으면 컷 순서로 (범위로 고친 기록: 뒤 컷에 앞 날짜를 넣어도 그대로), 아니면 날짜 순서로. 아이폰과 같음 */
export function orderedDays(days: ShootingDay[]): ShootingDay[] {
  if (days.length > 1 && days.slice(1).every((d) => d.startFrame !== undefined)) {
    return [...days].sort((a, b) => (a.startFrame ?? 1) - (b.startFrame ?? 1) || a.startedAt - b.startedAt)
  }
  return [...days].sort((a, b) => a.startedAt - b.startedAt)
}

/** 촬영일별 시작 컷. 모르는 날은 앞뒤 기준점 사이를 고르게 나눈다. 첫 값은 항상 1. */
export function startFrames(days: ShootingDay[], frameCount: number): number[] {
  if (days.length === 0) return []
  const starts: (number | undefined)[] = days.map((d) =>
    d.startFrame === undefined ? undefined : Math.min(Math.max(d.startFrame, 1), frameCount))
  starts[0] = 1
  let i = 0
  while (i < starts.length) {
    if (starts[i] !== undefined) { i++; continue }
    const prev = i - 1
    let next = i
    while (next < starts.length && starts[next] === undefined) next++
    const lo = starts[prev]!
    const hi = next < starts.length ? starts[next]! : frameCount + 1
    const gaps = next - prev
    for (let k = prev + 1; k < next; k++) starts[k] = lo + Math.floor(((hi - lo) * (k - prev)) / gaps)
    i = next
  }
  const fixed: number[] = []
  for (const s of starts) fixed.push(Math.max(s!, fixed.at(-1) ?? 1))
  return fixed
}

/** 같은 날 안에서 컷마다 1분씩. 자정을 넘길 것 같으면 간격을 줄인다. */
function timestamp(base: number, offset: number, count: number) {
  const end = new Date(base)
  end.setHours(23, 59, 59, 0)
  const available = (end.getTime() - base) / 1000
  const step = count > 1 ? Math.min(60, Math.max(1, available / (count - 1))) : 60
  return base + offset * Math.floor(step) * 1000
}

/** 촬영일·장소 기록을 컷 번호별 날짜/장소로 펼친다 */
/** 사진마다 날짜·장소: 촬영일·장소 기록으로 펼친 뒤, 상세 기록한 컷(meterShots)은 그 컷의 시간·장소로 (아이폰 RollSnapshot.frameTimeline과 같음) */
export function buildTimeline(roll: Pick<Roll, 'days' | 'locations' | 'loadedAt'> & Partial<Pick<Roll, 'meterShots' | 'meterOffset'>>, frameCount: number): FrameInfo[] {
  const base = spreadTimeline(roll, frameCount)
  const shots = roll.meterShots ?? []
  if (!shots.length) return base
  const offset = roll.meterOffset ?? 0
  return base.map((info) => {
    const s = shots.find((x) => x.pos + offset === info.frame)
    if (!s) return info
    const at = s.at ? Date.parse(s.at) : NaN
    const location: LocationSegment | undefined = s.place
      ? { id: `shot-${s.pos}`, startFrame: info.frame, name: s.place, point: s.lat != null && s.lon != null ? { latitude: s.lat, longitude: s.lon } : roll.locations.find((l) => l.name === s.place && l.point)?.point }
      : info.location
    return { frame: info.frame, date: Number.isNaN(at) ? info.date : at, location }
  })
}

/** 사진에 위치가 안 들어가는 컷. name: 이름만 있고 위치를 모르는 장소 (없으면 장소 기록이 아예 없는 컷). 일부러 고른 '장소 미상'은 빼고 */
export function locationGap(timeline: FrameInfo[]): { name?: string; count: number } | undefined {
  const named = timeline.find((f) => f.location?.name && !f.location.point)?.location?.name
  const count = timeline.filter((f) => (named ? f.location?.name === named && !f.location.point : !f.location)).length
  return count ? { name: named, count } : undefined
}

/** 빈 위치 채우기: from 이름의 장소·컷 기록에 위치를 넣는다. from이 없으면 1번 컷부터의 장소로 넣는다 */
export function fillLocation(roll: Pick<Roll, 'locations' | 'meterShots'>, from: string | undefined, name: string, point: GeoPoint): Pick<Roll, 'locations' | 'meterShots'> {
  if (from === undefined) return { locations: [{ id: uid(), startFrame: 1, name, point }, ...roll.locations], meterShots: roll.meterShots }
  return {
    locations: roll.locations.map((l) => (l.name === from && !l.point ? { ...l, name, point } : l)),
    meterShots: roll.meterShots?.map((s) => (s.place === from && (s.lat == null || s.lon == null) ? { ...s, place: name, lat: point.latitude, lon: point.longitude } : s)),
  }
}

function spreadTimeline(roll: Pick<Roll, 'days' | 'locations' | 'loadedAt'>, frameCount: number): FrameInfo[] {
  if (frameCount <= 0) return []
  const days = orderedDays(roll.days)
  const starts = startFrames(days, frameCount)
  const locations = [...roll.locations].sort((a, b) => a.startFrame - b.startFrame)
  const out: FrameInfo[] = []
  for (let frame = 1; frame <= frameCount; frame++) {
    const location = [...locations].reverse().find((l) => l.startFrame <= frame)
    if (days.length === 0) {
      out.push({ frame, date: roll.loadedAt + (frame - 1) * 60_000, location })
      continue
    }
    let dayIndex = 0
    starts.forEach((s, i) => { if (s <= frame) dayIndex = i })
    const dayStart = starts[dayIndex]
    const dayEnd = dayIndex + 1 < starts.length ? starts[dayIndex + 1] - 1 : frameCount
    out.push({
      frame,
      date: timestamp(days[dayIndex].startedAt, frame - dayStart, Math.max(1, dayEnd - dayStart + 1)),
      location,
    })
  }
  return out
}
