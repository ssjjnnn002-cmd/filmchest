import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { buildTimeline, fillLocation, locationGap, startFrames } from './timeline'
import { decodeFileName, naturalCompare, readZip } from './zip'
import { readMeta, readScanner, writeMeta, scannerName } from './exif'
import { exposureText, formatComp, meterFrameTitle, meterProgress, meterShotAt, meterShotMeta, meterShotsByOrder, meterShotsInScan } from './meter'
import type { MeterShot } from './types'
import { filmById } from './films'
import { catalogMatch, inferStyle } from './cameras'
import { lensSpec } from './lensSpecs'
import { buildLens } from './model3d'
import * as THREE from 'three'

const day = (s: string) => new Date(s).getTime()

describe('timeline', () => {
  it('evenly splits days without start frames', () => {
    const days = [0, 1, 2].map((i) => ({ id: `${i}`, startedAt: day(`2026-09-0${i + 1}T10:00:00`) }))
    expect(startFrames(days, 36)).toEqual([1, 13, 25])
  })

  it('finds frames without a position and fills them', () => {
    const point = { latitude: 37.5, longitude: 127 }
    const roll = { loadedAt: 0, days: [], locations: [{ id: '1', startFrame: 3, name: '일원동' }], meterShots: [{ pos: 5, place: '일원동' } as MeterShot] }
    expect(locationGap(buildTimeline(roll, 6))).toEqual({ name: '일원동', count: 4 })
    const named = { ...roll, ...fillLocation(roll, '일원동', '일원동', point) }
    expect(buildTimeline(named, 6)[4].location?.point).toEqual(point)
    expect(locationGap(buildTimeline(named, 6))).toEqual({ name: undefined, count: 2 })
    const all = { ...named, ...fillLocation(named, undefined, '집', point) }
    expect(locationGap(buildTimeline(all, 6))).toBeUndefined()
    // 일부러 고른 장소 미상은 묻지 않는다
    expect(locationGap(buildTimeline({ ...roll, meterShots: [], locations: [{ id: '1', startFrame: 1, name: '' }] }, 6))).toBeUndefined()
  })

  it('assigns dates and places per frame in increasing order', () => {
    const t = buildTimeline({
      loadedAt: 0,
      days: [
        { id: 'a', startedAt: day('2026-09-27T14:10:00') },
        { id: 'b', startedAt: day('2026-10-03T10:30:00'), startFrame: 21 },
      ],
      locations: [
        { id: '1', startFrame: 1, name: '성수동' },
        { id: '2', startFrame: 13, name: '서울숲' },
      ],
    }, 36)
    expect(t[0].date).toBe(day('2026-09-27T14:10:00'))
    expect(t[1].date).toBe(day('2026-09-27T14:11:00'))
    expect(t[20].date).toBe(day('2026-10-03T10:30:00'))
    expect(t[11].location?.name).toBe('성수동')
    expect(t[12].location?.name).toBe('서울숲')
    expect(t.every((f, i) => i === 0 || f.date > t[i - 1].date)).toBe(true)
  })
})

describe('zip', () => {
  it('decodes CP949 file names', () => {
    // "스캔" in CP949
    expect(decodeFileName(new Uint8Array([0xbd, 0xba, 0xc4, 0xb5]))).toBe('스캔')
    expect(decodeFileName(new TextEncoder().encode('스캔.jpg'))).toBe('스캔.jpg')
  })

  it('sorts naturally', () => {
    expect(['10.jpg', '2.jpg', '1.jpg'].sort(naturalCompare)).toEqual(['1.jpg', '2.jpg', '10.jpg'])
  })
})

const samplePath = path.resolve(__dirname, '../../../sample/MINOLTA_X-700_50mm_F1.7_ILFORD HP5 PLUS_400_망원동.zip')
const hasSample = fs.existsSync(samplePath)

describe.runIf(hasSample)('real lab zip', () => {
  it('reads 39 frames in order with Korean folder and detects scanner, writes metadata', async () => {
    const result = await readZip(fs.readFileSync(samplePath))
    const files = result.primary.files
    expect(files.length).toBe(39)
    expect(files[0].name).toContain('HP5/000190010001.jpg')
    expect(files.at(-1)!.name).toContain('000190010039.jpg')
    expect(files[0].name).toMatch(/BW일포드HP5/)
    expect(readScanner(files[0].data).name).toBe('Noritsu · EZ Controller')

    const out = writeMeta(files[0].data, {
      frame: 1, frameCount: 39, date: day('2026-09-28T14:20:00'), locationName: '망원동', memo: '산책',
      point: { latitude: 37.5556, longitude: 126.9019 }, cameraBrand: 'Minolta', cameraModel: 'X-700',
      lens: 'MD 50mm f/1.7', film: filmById('ilford-hp5-plus'), iso: 400, lab: '동네현상소', scanner: 'Noritsu · EZ Controller',
    })
    const m = readMeta(out)
    expect(m.dateTimeOriginal).toBe('2026:09:28 14:20:00')
    expect(m.make).toBe('Minolta')
    expect(m.model).toBe('X-700')
    expect(m.lens).toBe('MD 50mm f/1.7')
    expect(m.iso).toBe(400)
    expect(m.latRef).toBe('N')
    // 촬영 정보 칸은 번호순 (위치 칸이 뒤로 밀리면 못 읽는 갤러리가 있다)
    const at = Buffer.from(out).indexOf('Exif\0\0') + 6
    const v = new DataView(out.buffer, out.byteOffset + at)
    const tags = Array.from({ length: v.getUint16(8) }, (_, i) => v.getUint16(10 + i * 12))
    expect(tags).toEqual([...tags].sort((a, b) => a - b))
    expect(tags).toContain(0x8825)
    expect(m.caption).toBe('Ilford HP5 Plus · 1/39 · 망원동 · 산책 · 동네현상소 · Noritsu · EZ Controller')
    // 스캔일은 그대로
    expect(m.dateTimeDigitized).toBe(readMeta(files[0].data).dateTimeDigitized)
    // 이미지 데이터 크기는 거의 같아야 한다 (재압축 없음)
    expect(Math.abs(out.length - files[0].data.length)).toBeLessThan(20_000)
  }, 60_000)

  it('keeps original date and device when unknown', async () => {
    const result = await readZip(fs.readFileSync(samplePath))
    const src = result.primary.files[1].data
    const out = writeMeta(src, { frame: 2, frameCount: 39 })
    expect(readMeta(out).dateTimeOriginal).toBe(readMeta(src).dateTimeOriginal)
    expect(readMeta(out).make).toBe('NORITSU KOKI')
  }, 60_000)

  it('rewrites date and drops old GPS when the place is removed', async () => {
    const result = await readZip(fs.readFileSync(samplePath))
    const src = result.primary.files[2].data
    const first = writeMeta(src, { frame: 3, frameCount: 39, date: Date.UTC(2026, 0, 1, 3), point: { latitude: 37.5, longitude: 126.9 } })
    expect(readMeta(first).latRef).toBe('N')
    const again = writeMeta(first, { frame: 3, frameCount: 39, date: Date.UTC(2026, 4, 5, 3), replace: true })
    expect(readMeta(again).latRef).toBeUndefined()
    expect(readMeta(again).dateTimeOriginal).not.toBe(readMeta(first).dateTimeOriginal)
  }, 60_000)
})

const shot = (pos: number, order: number, extra: Partial<MeterShot> = {}): MeterShot => ({
  pos, order, mode: 'A', aperture: 2.8, shutter: 1 / 125, comp: 0, flash: false, ev: 12, focal: 50, at: null, edited: false,
  ...extra,
})

describe('meter', () => {
  const shots = [shot(2, 2), shot(1, 1, { aperture: 2, shutter: 1 / 60, comp: 1 / 3, flash: true }), shot(40, 3)]

  it('matches a scan frame to the same film slot, starting at frame 1', () => {
    expect(meterShotAt(shots, 1)?.order).toBe(1)
    expect(meterShotAt(shots, 3)).toBeUndefined()
    expect(meterShotsInScan(shots, 36).map((s) => s.pos)).toEqual([1, 2])
    expect(meterShotAt(shots, 2, 1)?.pos).toBe(1)
    expect(meterShotAt(shots, 1, -1)?.pos).toBe(2)
    expect(meterShotsInScan(shots, 3, 1).map((s) => s.pos)).toEqual([1, 2])
    expect(meterFrameTitle(1)).toBe('1번')
    expect(meterFrameTitle(0, true)).toBe('추가')
    expect(meterFrameTitle(-1)).toBe('00번')
  })

  it('formats exposure and roll progress', () => {
    expect(exposureText(shots[1])).toBe('f/2 · 1/60 · +⅓ · 플래시')
    expect(exposureText(shot(1, 1, { mode: 'P', aperture: null, shutter: null }))).toBe('자동')
    expect(formatComp(1)).toBe('+1')
    expect(formatComp(-2 / 3)).toBe('−⅔')
    expect(meterProgress(12, '135')).toEqual({ shot: 12, capacity: 36, percent: 33 })
    expect(meterShotsByOrder(shots).map((s) => s.order)).toEqual([1, 2, 3])
    expect(meterShotMeta(shots[1])).toBe('1번 칸 · 조리개 우선 · 50mm')
  })

  it.runIf(hasSample)('writes aperture, shutter and compensation into jpeg exif', async () => {
    const result = await readZip(fs.readFileSync(samplePath))
    const out = writeMeta(result.primary.files[0].data, {
      frame: 1, frameCount: 36,
      exposure: { mode: 'A', aperture: 2.8, shutter: 1 / 125, comp: 1 / 3, flash: false },
    })
    const m = readMeta(out)
    expect(m.fNumber).toBeCloseTo(2.8)
    expect(m.exposureTime).toBeCloseTo(1 / 125, 5)
    expect(m.exposureBias).toBeCloseTo(1 / 3, 5)
    expect(m.exposureProgram).toBe(3)
    expect(m.flash).toBe(0)
  }, 60_000)
})

describe('catalog', () => {
  it('maps known models', () => {
    expect(catalogMatch('Canon', 'AE-1')?.battery).toBe('4LR44 (6V)')
    expect(inferStyle('Olympus', '35 RC', '135', false)).toBe('rangefinder')
    expect(inferStyle('Pentax', '17', '135', false)).toBe('compact')
    expect(scannerName('NORITSU KOKI', 'HS-1800')).toBe('Noritsu HS-1800')
  })
})

describe('lens body', () => {
  it('uses a catalog spec when the name matches, and estimates the rest', () => {
    const known = lensSpec('Nikon', 'Nikkor 50mm f/1.4 AI-S', 'Nikon F')
    expect(known.frontMm).toBe(52)
    expect(known.apertureRing).toBe(true)
    expect(known.focusRing).toBe('rubber-grid')
    const close = lensSpec('Nikon', '50mm f/1.4 AI-S', 'Nikon F')
    expect(close.frontMm).toBe(52)
    const ef = lensSpec('Canon', 'EF 50mm f/1.8 STM', 'Canon EF')
    expect(ef.apertureRing).toBe(false)
    expect(ef.focusRing).toBe('thin-af')
    const leica = lensSpec('Leica', 'Elmar 90mm f/4', 'Leica L39')
    expect(leica.finish === 'chrome-nose' || leica.finish === 'silver').toBe(true)
    expect(leica.lengthMm).toBeGreaterThan(known.lengthMm)
  })

  it('builds a barrel along the optical axis', () => {
    const tele = lensSpec('Nikon', 'Nikkor 180mm f/2.8 ED AI-S', 'Nikon F')
    const group = buildLens(tele)
    const box = new THREE.Box3().setFromObject(group)
    const size = box.getSize(new THREE.Vector3())
    expect(size.z).toBeGreaterThan(size.y)
    expect(group.children.length).toBeGreaterThan(4)
    const wide = buildLens(lensSpec('Leica', 'Summicron-M 35mm f/2', 'Leica M'))
    expect(new THREE.Box3().setFromObject(wide).getSize(new THREE.Vector3()).z).toBeLessThan(size.z)
  })
})

// ───── 기기 사이 맞추기 규칙
import { addTomb, mergeTombs, pruneTombs, remoteWins, replaceRow, tombKills } from './syncMerge'

describe('syncMerge', () => {
  it('더 최근에 고친 줄이 이긴다', () => {
    expect(remoteWins(undefined, { id: 'a' })).toBe(true)
    expect(remoteWins({ id: 'a', updatedAt: 200 }, { id: 'a', updatedAt: 100 })).toBe(false)
    expect(remoteWins({ id: 'a', updatedAt: 100 }, { id: 'a', updatedAt: 200 })).toBe(true)
    expect(remoteWins({ id: 'a' }, { id: 'a' })).toBe(true)
  })
  it('지운 뒤 고치지 않은 줄만 지운다 (UUID 대소문자 무시)', () => {
    const U = '690D3D94-A48C-4349-A1E2-7C8160307380'
    const t = addTomb({}, 'rolls', U, 500)
    expect(tombKills(t, 'rolls', { id: U.toLowerCase(), updatedAt: 400 })).toBe(true)
    expect(tombKills(t, 'rolls', { id: U.toLowerCase(), updatedAt: 600 })).toBe(false)
    expect(tombKills(t, 'cameras', { id: U })).toBe(false)
  })
  it('지움 표시를 합치고 오래된 것은 버린다', () => {
    const now = Date.now()
    const t = mergeTombs(addTomb({}, 'rolls', 'a', now - 1000), addTomb({}, 'rolls', 'a', now))
    expect(Object.values(t.rolls)).toEqual([now])
    expect(pruneTombs(addTomb({}, 'rolls', 'b', now - 100 * 86_400_000), now)).toEqual({})
  })
  it('받은 줄에서 빠진 칸은 빠지고, 이 기기 사진 값만 남는다', () => {
    const local = { id: 'a', note: '옛 메모', deletedAt: 5, thumb: 'blob' }
    const out = replaceRow(local, { id: 'a', title: '새' }, (v) => v === 'blob')
    expect(out).toEqual({ id: 'a', title: '새', thumb: 'blob' })
    // 장수를 모르는 앱이 보낸 줄이면 장수는 남긴다
    expect(replaceRow({ id: 'a', exposures: 24 }, { id: 'a' }, () => false)).toEqual({ id: 'a', exposures: 24 })
    expect(replaceRow({ id: 'a', exposures: 24 }, { id: 'a', exposures: 36 }, () => false)).toEqual({ id: 'a', exposures: 36 })
  })
})

describe('촬영 정보 쓰기', () => {
  it('그림 데이터는 한 바이트도 바꾸지 않는다', () => {
    const image = Uint8Array.from({ length: 300_000 }, (_, i) => (i * 7) & 0xff)
    const src = new Uint8Array([0xff, 0xd8, 0xff, 0xfe, 0, 4, 1, 2, 0xff, 0xda, ...image])
    const out = writeMeta(src, { frame: 5, frameCount: 24, cameraModel: 'AE-1' })
    expect(readMeta(out).model).toBe('AE-1')
    expect(Array.from(out.subarray(out.length - image.length))).toEqual(Array.from(image))
  })
})
