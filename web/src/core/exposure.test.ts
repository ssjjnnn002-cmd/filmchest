import { describe, expect, it } from 'vitest'
import { baseDial, bodySpec, catalogSpec, dialLens, dialOf, fixedDialLens, parseRange, parseSec, specForm, specFromForm, specLine } from './exposure'
import type { Lens, MeterShot } from './types'

const lens = (model: string, extra: Partial<Lens> = {}) => dialLens({ id: 'l', brand: 'Nikon', model, mount: 'Nikon F', createdAt: 0, ...extra })
const fm2 = { brand: 'Nikon', model: 'FM2' }
const shot = (x: Partial<MeterShot>): MeterShot => ({ pos: 1, order: 1, mode: 'M', aperture: null, shutter: null, comp: 0, flash: false, ev: 0, focal: null, at: null, ...x } as MeterShot)

describe('다이얼 규칙', () => {
  it('FM2 + 50mm f/1.4 AI-S: 자동 없음, 1/4000–1초·B, f/1.4–16', () => {
    const d = baseDial(fm2, lens('Nikkor 50mm f/1.4 AI-S'))
    const sh = dialOf.shutterLabels(d), ap = dialOf.apLabels(d)
    expect([sh[0], sh.at(-2), sh.at(-1)]).toEqual(['4000', '1"', 'B'])
    expect(ap).toEqual(['1.4', '2', '2.8', '4', '5.6', '8', '11', '16', '⚡'])
    expect([dialOf.shutter(d), dialOf.aperture(d), dialOf.mode(d)]).toEqual([1 / 125, 8, 'M'])
  })
  it('자동은 있는 쪽 다이얼에만: AE-1은 조리개, FE는 셔터', () => {
    const l = lens('50mm f/1.8')
    const ae1 = baseDial({ brand: 'Canon', model: 'AE-1' }, l), fe = baseDial({ brand: 'Nikon', model: 'FE' }, l)
    expect([dialOf.shutterLabels(ae1).includes('A'), dialOf.apLabels(ae1)[0]]).toEqual([false, 'A'])
    expect([dialOf.shutterLabels(fe)[0], dialOf.apLabels(fe).includes('A')]).toEqual(['A', false])
  })
  it('완전 자동·모르는 카메라는 예전 그대로', () => {
    const full = baseDial({ brand: 'x', model: 'y', style: 'compact' }, fixedDialLens('35mm f/2.8'))
    expect([dialOf.shutterLabels(full), dialOf.apLabels(full), full.fullAuto]).toEqual([['P'], ['A', '⚡'], true])
    const d = baseDial({ brand: 'x', model: 'y', style: 'slr' }, lens('50mm f/1.8'))
    expect([dialOf.shutterLabels(d)[0], dialOf.apLabels(d)[0]]).toEqual(['A', 'A'])
  })
  it('직접 고친 사양과 렌즈에 든 셔터가 목록보다 먼저', () => {
    const cam = { ...fm2, spec: { shutter: [2000, 8], auto: 'A', program: false } }
    expect(dialOf.shutterLabels(baseDial(cam, lens('50mm')))).toEqual(['A', '2000', '1000', '500', '250', '125', '60', '30', '15', '8', '4', '2', '1"', '2"', '4"', '8"', 'B'])
    expect(dialOf.shutterLabels(baseDial(cam, lens('80mm f/2.8', { shutter: [500, 1] })))[1]).toBe('500')
    expect(specLine(cam)).toBe('셔터 1/2000–8초 · A·M')
    expect(specLine(fm2)).toBe('셔터 1/4000–1초 · 수동')
  })
  it('자동으로 남긴 예전 기록을 열어도 값이 바뀌지 않는다', () => {
    const base = baseDial(fm2, lens('50mm f/1.8'))
    const old = dialOf.fromShot(shot({ mode: 'P' }), base, true)
    expect([dialOf.shutter(old), dialOf.aperture(old)]).toEqual([null, null])
    const s = dialOf.fromShot(shot({ shutter: 1 / 60 }), base, true)
    expect([dialOf.shutter(s), dialOf.aperture(s)]).toEqual([1 / 60, null])
    const next = dialOf.fromShot(shot({}), base, false)
    expect([dialOf.shutter(next), dialOf.aperture(next)]).toEqual([1 / 125, 8])
  })
  it('렌즈를 바꾸면 가장 가까운 값, 플래시는 켰다 꺼도 돌아온다', () => {
    const base = baseDial(fm2, lens('50mm f/1.8'))
    const d = dialOf.fromShot(shot({ aperture: 22, shutter: 1 / 500 }), base, true)
    const n = dialOf.relens(d, baseDial(fm2, lens('Nikkor 50mm f/1.4 AI-S')))
    expect([dialOf.aperture(n), dialOf.shutter(n)]).toEqual([16, 1 / 500])
    const f = dialOf.toggleFlash(n)
    expect([dialOf.flash(f), dialOf.aperture(dialOf.toggleFlash(f))]).toEqual([true, 16])
    expect(dialOf.aperture(dialOf.toggleFlash(dialOf.relens(f, base)))).toBe(16)
  })
  it('수정 칸: 목록과 같으면 저장하지 않고, 잘못 넣으면 목록 값', () => {
    const base = catalogSpec(fm2), form = specForm(base)
    expect(specFromForm(form, base)).toBeUndefined()
    expect(specFromForm({ ...form, fast: '2000', slow: '1/15' }, base)?.shutter).toEqual([2000, 1 / 15])
    expect(specFromForm({ ...form, fast: '' }, base)).toBeUndefined()
    expect([parseSec('0.5'), parseSec('1/0'), parseRange('30', '1/500')]).toEqual([0.5, undefined, undefined])
    expect(bodySpec({ brand: 'Canon', model: 'Canonet QL17 GIII', fixedLens: '40mm f/1.7' })).toMatchObject({ shutter: [500, 1 / 4], auto: 'S', open: 1.7, close: 16 })
  })
})
