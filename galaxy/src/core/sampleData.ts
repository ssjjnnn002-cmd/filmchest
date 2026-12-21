// 자동 복사: web/src/core/sampleData.ts (node scripts/sync-galaxy-core.mjs). 여기서 고치지 말 것.
// 개발자 모드 '샘플 기록': 진짜 기록과 따로 두는 시험용 장비·롤. 웹·갤럭시는 이 파일을 그대로 쓰고,
// 아이폰은 이 파일로 만든 JSON(App/FilmScan/Resources/sample.json, node scripts/make-sample-json.mjs)을 쓴다.
// 사진은 진짜 스캔 대신 컷 번호만 크게 적힌 주황 그림(sampleCard)으로 채운다.
import type { Camera, FilmFormat, FilmLot, GearFilter, Lens, MeterShot, Project, Roll } from './types'

export interface SamplePhotos {
  rollId: string
  count: number
  format: FilmFormat
  /** 첫 컷 시각 (ms). 컷마다 15분씩 */
  startAt: number
  place: string
}

export interface SampleSet {
  cameras: Camera[]
  lenses: Lens[]
  filters: GearFilter[]
  filmLots: FilmLot[]
  rolls: Roll[]
  projects: Project[]
  photos: SamplePhotos[]
}

/** now 기준으로 며칠 전·후 날짜를 쓴다. id는 newId로 (웹·갤럭시 uid, JSON은 고정 순번) */
export function sampleData(now: number, newId: () => string): SampleSet {
  const d = 864e5
  const ago = (days: number, hour = 11) => {
    const t = new Date(now - days * d)
    t.setHours(hour, 0, 0, 0)
    return t.getTime()
  }
  const cam = (brand: string, model: string, format: FilmFormat, extra: Partial<Camera>, order: number): Camera => ({
    id: newId(), brand, model, nickname: '샘플', format, style: 'slr', styleManual: false, color: '#1C1C1E',
    createdAt: now + order, sortOrder: order, ...extra,
  })
  const fm2 = cam('Nikon', 'FM2', '135', { mount: 'Nikon F', battery: 'SR44 ×2', price: '350,000', purchasedAt: ago(900) }, 1)
  const ae1 = cam('Canon', 'AE-1', '135', { mount: 'Canon FD', color: '#C9C9C4', price: '180,000', purchasedAt: ago(700) }, 2)
  const xa = cam('Olympus', 'XA', '135', { fixedLens: 'F.Zuiko 35mm f/2.8', style: 'compact', price: '120,000', purchasedAt: ago(500) }, 3)
  const pen = cam('Olympus', 'Pen EE-3', '135-half', { fixedLens: 'D.Zuiko 28mm f/3.5', style: 'compact', color: '#C9C9C4', price: '90,000', purchasedAt: ago(400) }, 4)
  const hassel = cam('Hasselblad', '500C/M', '120-66', { mount: 'Hasselblad V', style: 'mediumFormat', color: '#C9C9C4', price: '2,100,000', purchasedAt: ago(300) }, 5)
  const m7 = cam('Mamiya', '7', '120-67', { mount: 'Mamiya 7', style: 'rangefinder', price: '2,600,000', purchasedAt: ago(200) }, 6)

  const lens = (brand: string, model: string, mount: string, focal: number, open: string, close: string, order: number, price: string): Lens => ({
    id: newId(), brand, model, mount, focalMin: focal, focalMax: focal, apertureOpen: open, apertureClose: close, price, createdAt: now + order,
  })
  const n50 = lens('Nikon', 'Nikkor 50mm f/1.4 AI-S', 'Nikon F', 50, '1.4', '16', 1, '250,000')
  const n28 = lens('Nikon', 'Nikkor 28mm f/2.8 AI-S', 'Nikon F', 28, '2.8', '22', 2, '300,000')
  const fd50 = lens('Canon', 'FD 50mm f/1.8', 'Canon FD', 50, '1.8', '22', 3, '50,000')
  const planar = lens('Carl Zeiss', 'Planar 80mm f/2.8 C', 'Hasselblad V', 80, '2.8', '22', 4, '700,000')
  const m80 = lens('Mamiya', 'N 80mm f/4 L', 'Mamiya 7', 80, '4', '22', 5, '800,000')
  fm2.lensIds = [n50.id, n28.id]; fm2.lensesChosen = true
  ae1.lensIds = [fd50.id]; ae1.lensesChosen = true
  hassel.lensIds = [planar.id]; hassel.lensesChosen = true
  m7.lensIds = [m80.id]; m7.lensesChosen = true

  const uv: GearFilter = { id: newId(), kind: '필터', name: 'UV', diameter: '52', price: '15,000', createdAt: now }
  const y2: GearFilter = { id: newId(), kind: '필터', name: 'Y2', diameter: '52', glass: 'yellow', price: '22,000', createdAt: now + 1 }
  fm2.accessoryIds = [uv.id, y2.id]

  const filmLots: FilmLot[] = [
    { id: newId(), filmId: 'kodak-portra-400', format: '135', count: 5, lowAt: 2, storage: 'fridge', expiresAt: now + 400 * d, price: '23,000', createdAt: now },
    { id: newId(), filmId: 'ilford-hp5-plus', format: '120-66', count: 1, lowAt: 2, storage: 'drawer', expiresAt: now + 600 * d, price: '12,000', createdAt: now + 1 },
    { id: newId(), filmId: 'kodak-gold-200', format: '135', count: 2, lowAt: 1, storage: 'room', expiresAt: now - 30 * d, price: '13,000', createdAt: now + 2 },
  ]

  const day = (startedAt: number, startFrame = 1) => ({ id: newId(), startedAt, startFrame })
  const place = (name: string, lat: number, lon: number, startFrame = 1) => ({ id: newId(), startFrame, name, point: { latitude: lat, longitude: lon } })
  const shot = (pos: number, at: number, extra: Partial<MeterShot> = {}): MeterShot => ({
    pos, order: pos, mode: 'A', aperture: 8, shutter: 1 / 125, comp: 0, flash: false, ev: 13, focal: 50,
    at: new Date(at + pos * 6e5).toISOString(), edited: false, ...extra,
  })
  const base = { favorite: false, isArchive: false, locations: [] as Roll['locations'], days: [] as Roll['days'] }
  const rollOf = (camera: Camera, r: Partial<Roll> & Pick<Roll, 'filmId' | 'status' | 'loadedAt'>): Roll => ({
    ...base, id: newId(), cameraId: camera.id, cameraBrand: camera.brand, cameraModel: camera.model, cameraFormat: camera.format,
    cameraFixedLens: camera.fixedLens, ...r,
  })

  // 촬영 중 두 롤 (FM2: 상세 기록 + 렌즈 교환, 하셀: 120)
  const loadedFm2 = rollOf(fm2, {
    filmId: 'kodak-portra-400', status: 'loaded', loadedAt: ago(4), lensId: n50.id,
    lensChanges: [{ id: newId(), startFrame: 7, lensId: n28.id }],
    meterShots: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((p) => shot(p, ago(2), p >= 7 ? { focal: 28, aperture: 11, shutter: 1 / 250 } : {})),
    days: [day(ago(4)), day(ago(2), 5)], locations: [place('망원동', 37.5556, 126.9019), place('한강공원', 37.5531, 126.896, 7)],
    note: '샘플 · 상세 기록 9컷, 7번부터 28mm',
  })
  const loadedHassel = rollOf(hassel, {
    filmId: 'ilford-hp5-plus', status: 'loaded', loadedAt: ago(6), lensId: planar.id,
    days: [day(ago(6))], locations: [place('서촌', 37.5794, 126.9701)], note: '샘플 · 120 6×6 촬영 중',
  })
  // 촬영 완료: AE-1에서 14컷 찍고 뺀 롤 → '촬영 중으로 되돌리기'로 FM2에 넣어 이어 찍어 보기
  const finishedAe1 = rollOf(ae1, {
    filmId: 'kodak-ultramax-400', status: 'finished', loadedAt: ago(20), finishedAt: ago(12), lensId: fd50.id,
    meterShots: Array.from({ length: 14 }, (_, i) => shot(i + 1, ago(15))),
    days: [day(ago(20)), day(ago(15), 6)], locations: [place('연남동', 37.5626, 126.9254)],
    note: '샘플 · 14컷 찍고 뺀 롤. 촬영 중으로 되돌려 다른 카메라로 이어 찍어 보세요',
  })
  const finishedXa = rollOf(xa, {
    filmId: 'kodak-gold-200', status: 'finished', loadedAt: ago(30), finishedAt: ago(25),
    days: [day(ago(30))], locations: [place('성수동', 37.5446, 127.0559)], note: '샘플 · 현상소를 골라 보세요',
  })
  const atLabM7 = rollOf(m7, {
    filmId: 'kodak-portra-160', status: 'atLab', loadedAt: ago(45), finishedAt: ago(38), droppedAt: ago(36), lensId: m80.id, lab: '샘플 현상소',
    days: [day(ago(45))], locations: [place('제주 애월', 33.4628, 126.3094)], note: '샘플 · 스캔을 불러와 보세요',
  })
  // 완료 (사진 있음)
  const imported135 = rollOf(fm2, {
    filmId: 'ilford-hp5-plus', status: 'imported', loadedAt: ago(80), finishedAt: ago(72), droppedAt: ago(70), importedAt: ago(64), lensId: n50.id,
    lab: '샘플 현상소', scanner: 'Noritsu HS-1800', frameCount: 36, title: '샘플 35mm 36컷', tags: ['흑백'], favorite: true,
    days: [day(ago(80)), day(ago(76), 19)], locations: [place('을지로', 37.5663, 126.9910), place('종로', 37.5704, 126.9922, 19)],
  })
  const importedMoved = rollOf(fm2, {
    filmId: 'fuji-superia-xtra-400', status: 'imported', loadedAt: ago(110), finishedAt: ago(100), droppedAt: ago(99), importedAt: ago(92), lensId: n50.id,
    lab: '샘플 현상소', scanner: 'Fuji Frontier SP-3000', frameCount: 36, title: '샘플 카메라 옮겨 찍기',
    cameraChanges: [{ id: newId(), startFrame: 20, cameraId: fm2.id, cameraBrand: fm2.brand, cameraModel: fm2.model,
      fromCameraId: ae1.id, fromCameraBrand: ae1.brand, fromCameraModel: ae1.model }],
    days: [day(ago(110)), day(ago(104), 20)], locations: [place('부산 영도', 35.0911, 129.0682)],
    note: '샘플 · 1–19번 AE-1, 20번부터 FM2',
  })
  const imported66 = rollOf(hassel, {
    filmId: 'kodak-ektar-100', status: 'imported', loadedAt: ago(140), finishedAt: ago(135), droppedAt: ago(134), importedAt: ago(128), lensId: planar.id,
    lab: '샘플 현상소', scanner: 'Hasselblad Flextight X5', frameCount: 12, title: '샘플 6×6 12컷',
    days: [day(ago(140))], locations: [place('강릉 안목', 37.7717, 128.9474)],
  })
  const importedHalf = rollOf(pen, {
    filmId: 'kodak-colorplus-200', status: 'imported', loadedAt: ago(170), finishedAt: ago(160), droppedAt: ago(159), importedAt: ago(150),
    lab: '샘플 현상소', scanner: 'Noritsu HS-1800', frameCount: 72, title: '샘플 하프 72컷',
    days: [day(ago(170))], locations: [place('전주 한옥마을', 35.8147, 127.1526)],
  })
  const importedArchive = rollOf(m7, {
    filmId: 'fuji-pro-400h', status: 'imported', loadedAt: ago(400), importedAt: ago(390), lensId: m80.id, isArchive: true,
    scanner: 'Epson V850', frameCount: 10, title: '샘플 예전 롤 6×7', days: [], locations: [place('경주', 35.8562, 129.2247)],
  })

  const rolls = [loadedFm2, loadedHassel, finishedAe1, finishedXa, atLabM7, imported135, importedMoved, imported66, importedHalf, importedArchive]
  const photos: SamplePhotos[] = [
    { rollId: imported135.id, count: 36, format: '135', startAt: ago(80), place: '을지로' },
    { rollId: importedMoved.id, count: 36, format: '135', startAt: ago(110), place: '부산 영도' },
    { rollId: imported66.id, count: 12, format: '120-66', startAt: ago(140), place: '강릉 안목' },
    { rollId: importedHalf.id, count: 72, format: '135-half', startAt: ago(170), place: '전주 한옥마을' },
    { rollId: importedArchive.id, count: 10, format: '120-67', startAt: ago(400), place: '경주' },
  ]
  const projects: Project[] = [{ id: newId(), name: '샘플 프로젝트', memo: '샘플', color: 2, archived: false, createdAt: now, rollIds: [imported135.id, imported66.id] }]
  return {
    cameras: [fm2, ae1, xa, pen, hassel, m7], lenses: [n50, n28, fd50, planar, m80], filters: [uv, y2], filmLots, rolls, projects, photos,
  }
}

/** 샘플 사진 크기 (가로×세로 픽셀). 규격 비율 그대로, 긴 변 1200 */
export function sampleCardSize(format: FilmFormat): { w: number; h: number } {
  const ratio: Partial<Record<FilmFormat, number>> = { '135': 3 / 2, '135-half': 3 / 4, '120-645': 3 / 4, '120-66': 1, '120-67': 7 / 6, '120-69': 3 / 2 }
  const r = ratio[format] ?? 3 / 2
  return r >= 1 ? { w: 1200, h: Math.round(1200 / r) } : { w: Math.round(1200 * r), h: 1200 }
}

/** 샘플 사진 색: 어두운 바탕에 주황 번호 */
export const SAMPLE_CARD = { bg: '#1C1C1E', ink: '#FF8A00' }
