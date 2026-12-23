// 기종별 자동 노출 — 상세 기록 다이얼에 이 카메라에 실제로 있는 자동 자리만 나오게.
// 'A' = 조리개 우선(셔터 다이얼에 A), 'S' = 셔터 우선(조리개 다이얼에 A), 'AS' = 둘 다, '' = 없음(수동만, P만 있는 기종 포함).
// P(프로그램)는 shutters.mjs에 적는다. 목록에 없으면: 셔터를 고를 수 있으면 'AS', 조리개 우선 자동은 'A', 완전 자동은 ''.
// 고친 뒤 `node catalog/generate.mjs`
const all = (auto, names) => Object.fromEntries(names.map((n) => [n, auto]))

export const modes = {
  // 수동만
  ...all('', [
    'Nikon F', 'Nikon F2', 'Nikon FM', 'Nikon FM2', 'Nikon FM10', 'Nikon Nikkormat FT2', 'Nikon Nikkormat FTn',
    'Canon AT-1', 'Canon F-1', 'Canon FTb', 'Canon P', 'Canon 7',
    'Pentax K1000', 'Pentax KX', 'Pentax KM', 'Pentax MX', 'Pentax Spotmatic', 'Pentax Spotmatic F', 'Pentax 67',
    'Minolta SR-T 101', 'Minolta SR-T 102', 'Minolta SR-T 201',
    'Olympus OM-1', 'Olympus OM-1n', 'Olympus OM-3', 'Olympus Pen D', 'Olympus Pen F', 'Olympus Pen FT',
    'Leica IIIf', 'Leica IIIg', 'Leica M2', 'Leica M3', 'Leica M4', 'Leica M4-2', 'Leica M4-P', 'Leica M5', 'Leica M6', 'Leica M6 TTL',
    'Leica MP', 'Leica M-A', 'Leica CL', 'Leica R6.2',
    'Yashica FX-3 Super 2000', 'Yashica FR', 'Yashica Lynx 14E', 'Yashica Mat-124G', 'Yashica Mat-124', 'Yashica D', 'Ricoh KR-5',
    'Fujifilm GS645S', 'Fujifilm GW690', 'Fujifilm GSW690', 'Fujifilm GW670',
    'Rollei Rolleiflex 2.8F', 'Rollei Rolleiflex 3.5F', 'Rollei Rolleicord', 'Rollei Rollei 35', 'Rollei Rollei 35S', 'Rollei Rollei 35SE', 'Rollei Rollei 35T',
    'Voigtländer Bessa R', 'Voigtländer Bessa R2', 'Voigtländer Bessa-L', 'Zeiss Ikon Contessa',
    'Hasselblad 500C', 'Hasselblad 500C/M', 'Hasselblad 501CM', 'Hasselblad 503CW',
    'Mamiya RB67', 'Mamiya 645 1000S', 'Mamiya C330', 'Mamiya C220', 'Kiev 88', 'Kiev 60', 'Plaubel Makina 67', 'Seagull 4A', 'Lomo Lubitel 166',
    'Zenit E', 'Zenit ET', 'Zenit 12XP', 'Praktica MTL 3', 'Praktica MTL 5', 'Cosina CT-1', 'Fujica ST801',
    'FED 2', 'FED 3', 'FED 5', 'Zorki 4', 'Kodak Retina IIa', 'Kodak Signet 35',
    // 수동 + P
    'Pentax P30', 'Olympus 35 SP', 'Minolta Hi-Matic 7s',
  ]),
  // 조리개 우선
  ...all('A', [
    'Nikon F3', 'Nikon F-301', 'Nikon F-501', 'Nikon FM3A', 'Nikon FE', 'Nikon FE2', 'Nikon FE10', 'Nikon FG', 'Nikon FG-20', 'Canon AL-1',
    'Pentax ME Super', 'Pentax LX', 'Pentax Program A', 'Pentax 67II',
    'Minolta X-700', 'Minolta X-570', 'Minolta X-370', 'Minolta X-300', 'Minolta XG-M', 'Minolta XG-1', 'Minolta XE', 'Minolta CLE',
    'Olympus OM-2', 'Olympus OM-2n', 'Olympus OM-2SP', 'Olympus OM-4', 'Olympus OM-4Ti', 'Olympus OM-20', 'Olympus OM-40',
    'Leica M7', 'Contax G1', 'Contax G2', 'Contax 139 Quartz', 'Contax RTS II', 'Yashica FX-D', 'Ricoh XR-7',
    'Konica Hexar AF', 'Konica Hexar RF', 'Fujifilm TX-1', 'Hasselblad XPan', 'Fujifilm GA645', 'Fujifilm GA645Zi', 'Fujifilm GF670',
    'Voigtländer Bessa R2A', 'Voigtländer Bessa R3A', 'Voigtländer Bessa R4A', 'Zeiss Ikon ZM',
    'Mamiya RZ67', 'Mamiya 7', 'Mamiya 7II', 'Mamiya 6', 'Mamiya 6MF', 'Mamiya 645 Pro',
    'Bronica SQ-A', 'Bronica SQ-Ai', 'Bronica ETRS', 'Bronica ETRSi', 'Bronica GS-1', 'Praktica BX20', 'Chinon CE-4',
    'Ricoh GR1', 'Ricoh GR1s', 'Ricoh GR1v', 'Ricoh GR21',
  ]),
  // 셔터 우선
  ...all('S', [
    'Canon AE-1', 'Canon AE-1 Program', 'Canon T70', 'Canon Canonet QL17 GIII', 'Canon Canonet QL19', 'Canon Demi EE17',
    'Olympus 35 RC', 'Minolta Hi-Matic 7sII', 'Ricoh 500G', 'Konica Auto S2', 'Konica Autoreflex T3', 'Konica FS-1',
  ]),
}
