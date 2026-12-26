// 자동 복사: web/src/core/filmStock.ts (node scripts/sync-galaxy-core.mjs). 여기서 고치지 말 것.
// 필름 재고: 필름을 장착하면 재고에서 1롤 뺀다 (세 앱 같은 규칙)
import { filmById } from './films'
import { formatInfo, type FilmFormat, type FilmLot } from './types'

/** 이 필름을 장착할 때 뺄 재고: 남은 수량이 있고, 포맷이 맞는 것 먼저, 유통기한이 이른 것 먼저. 장수를 골랐으면 그 장수인 것 먼저 */
export function lotToUse(lots: FilmLot[], filmId: string, format?: FilmFormat, shots?: number): FilmLot | undefined {
  const fit = (l: FilmLot) => (format && l.format === format ? 0 : 1)
  const same = (l: FilmLot) => (shots && lotShots(l, format ?? l.format) === shots ? 0 : 1)
  return lots
    .filter((l) => l.filmId === filmId && l.count > 0)
    .sort((a, b) => fit(a) - fit(b) || same(a) - same(b) || (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity) || a.createdAt - b.createdAt)[0]
}

/** 이 재고를 이 규격 카메라에 넣으면 몇 장 나오는지 (35mm 36장 → 하프 카메라는 72장) */
export function lotShots(lot: FilmLot | undefined, format: FilmFormat): number {
  const base = formatInfo[format].count
  if (!lot?.exposures) return base
  if (lot.format === format) return lot.exposures
  if (lot.format === '135' && format === '135-half') return lot.exposures * 2
  if (lot.format === '135-half' && format === '135') return Math.round(lot.exposures / 2)
  return base
}

/** 장착 화면에 보여 줄 남은 재고 (이 필름 전체) */
export const stockCount = (lots: FilmLot[], filmId: string) => lots.filter((l) => l.filmId === filmId).reduce((n, l) => n + Math.max(0, l.count), 0)

/** 재고에 유통기한이 지난 이 필름이 있는지 */
export const hasExpiredLot = (lots: FilmLot[], filmId: string, now = Date.now()) => lots.some((l) => l.filmId === filmId && l.count > 0 && !!l.expiresAt && l.expiresAt < now)

/** 필름을 골랐을 때 처음 잡아 주는 장수: 직접 만든 필름에 적은 장수, 다이소 DCF는 24장, 나머지는 규격 기본값 (아이폰 framesPerRoll(film:)와 같음) */
export function filmShots(filmId: string | undefined, format: FilmFormat): number {
  const n = filmId === 'daiso-dcf-100' ? 24 : filmById(filmId)?.exposures
  return n && format === '135' ? n : n && format === '135-half' ? n * 2 : formatInfo[format].count
}
