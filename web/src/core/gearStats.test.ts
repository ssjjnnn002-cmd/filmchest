import { describe, expect, it } from 'vitest'
import { apertureBandIndex, focalBandIndexes, gearStats, idleText } from './gearStats'
import type { Camera, Lens, Roll } from './types'

const lens = (id: string, model: string, extra: Partial<Lens> = {}): Lens => ({ id, brand: 'B', model, mount: 'M', createdAt: 0, ...extra })
const cam = (id: string, extra: Partial<Camera> = {}): Camera => ({ id, brand: 'Leica', model: id, format: '135', style: 'rangefinder', styleManual: false, color: '', createdAt: 0, sortOrder: 0, ...extra })
const roll = (id: string, cameraId: string, lensId: string, at: number) => ({ id, cameraId, lensId, loadedAt: at } as unknown as Roll)

describe('gearStats', () => {
  it('초점거리·조리개 구간', () => {
    expect(focalBandIndexes(lens('a', '35mm f/2'))).toEqual([2])
    expect(focalBandIndexes(lens('z', '28-70mm f/3.5-4.5'))).toEqual([1, 2, 3])
    expect(apertureBandIndex(lens('a', '50mm f/1.4'))).toBe(0)
    expect(apertureBandIndex(lens('z', '28-70mm f/3.5-4.5'))).toBe(3)
  })
  it('판 장비·디지털·롤당 비용·안 쓴 장비', () => {
    const now = Date.UTC(2026, 11, 1)
    const cams = [cam('M6', { price: '3,000,000' }), cam('X100', { digital: true }), cam('Old', { soldAt: 1 })]
    const lenses = [lens('a', '35mm f/2'), lens('b', '90mm f/2.8')]
    const rolls = [roll('r1', 'M6', 'a', now - 86_400_000), roll('r2', 'M6', 'a', now - 2 * 86_400_000)]
    const g = gearStats(cams, lenses, rolls, rolls, (r) => r.loadedAt, now)
    expect(g.owned).toBe(2)
    expect(g.sold).toBe(1)
    expect(g.digital).toBe(1)
    expect(g.perRoll).toEqual([{ name: 'Leica M6', cost: 1_500_000, rolls: 2 }])
    expect(g.idle.map((x) => x.name)).toEqual(['B 90mm f/2.8'])
    expect(g.focal[2]).toEqual({ name: '표준 35–60mm', owned: 1, used: 2 })
    expect(idleText(undefined)).toBe('아직 안 씀')
  })
})
