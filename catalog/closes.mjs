// 최소 조리개(f값) — 표준값 f/22가 아닌 것만. 상세 기록 조리개 다이얼의 끝 값.
// 출처: 니콘 = photosynthesis.co.nz 니콘 렌즈 사양표, 캐논 = 캐논 카메라 박물관 공식 사양
// 줌이라 값이 변하면 짧은 화각 쪽 값. 고친 뒤 `node catalog/generate.mjs`
const all = (f, names) => Object.fromEntries(names.map((n) => [n, f]))

/** 렌즈 (lenses.mjs의 이름 그대로) */
export const lensCloses = {
  ...all(16, [
    'Nikkor-S Auto 50mm f/1.4', 'Nikkor-H Auto 50mm f/2', 'Nikkor-S Auto 35mm f/2.8', 'Nikkor-H Auto 28mm f/3.5',
    'Nikkor 50mm f/1.4 AI-S', 'Nikkor 50mm f/2 AI', 'Nikkor 55mm f/1.2 AI', 'Noct-Nikkor 58mm f/1.2 AI-S', 'Nikkor 35mm f/1.4 AI-S', 'Nikkor 85mm f/1.4 AI-S',
    'AF Nikkor 50mm f/1.4D', 'AF Nikkor 85mm f/1.8D', 'AF-S Nikkor 50mm f/1.8G', 'AF-S Nikkor 50mm f/1.4G',
    'FD 50mm f/1.8', 'FD 50mm f/1.4', 'FD 50mm f/1.4 SSC', 'FD 55mm f/1.2', 'FD 55mm f/1.2 SSC Aspherical', 'FD 35mm f/2',
    'FD 24mm f/2.8', 'FD 24mm f/2.8 SSC', 'FD 85mm f/1.8', 'FD 85mm f/1.8 SSC', 'EF 85mm f/1.2L USM',
  ]),
  ...all(29, ['EF 28-70mm f/3.5-4.5', 'EF 35-70mm f/3.5-4.5']),
  ...all(32, [
    'Nikkor 135mm f/2.8 AI-S', 'Nikkor 180mm f/2.8 ED AI-S', 'Nikkor 200mm f/4 AI',
    'Micro-Nikkor 55mm f/2.8 AI-S', 'Micro-Nikkor 55mm f/3.5 AI', 'Micro-Nikkor 105mm f/2.8 AI-S', 'Micro-Nikkor 105mm f/4 AI', 'Nikkor 45mm f/2.8 GN',
    'Nikkor 80-200mm f/4.5 AI', 'Nikkor 50-300mm f/4.5 ED AI', 'Series E 75-150mm f/3.5',
    'AF Micro-Nikkor 60mm f/2.8D', 'AF Micro-Nikkor 105mm f/2.8D', 'AF Nikkor 70-210mm f/4-5.6D',
    'FD 100mm f/4 Macro', 'New FD 100mm f/2', 'New FD 135mm f/2.8', 'New FD 200mm f/4',
    'EF 135mm f/2L USM', 'EF 200mm f/2.8L USM', 'EF 300mm f/4L USM', 'EF 100mm f/2.8 Macro', 'EF 70-210mm f/4', 'EF 75-300mm f/4-5.6',
    'EF 70-200mm f/2.8L USM', 'EF 100-300mm f/5.6L',
  ]),
}

/** 렌즈 일체형 카메라 */
export const cameraCloses = {
  ...all(16, ['Canon Canonet QL17 GIII', 'Canon Canonet QL19', 'Canon Demi EE17', 'Minolta TC-1']),
}
