// 개발자 모드 '샘플 기록': 켜면 진짜 기록과 다른 저장소(filmchest-sample)를 연다.
// 샘플 저장소에서 한 일은 진짜 기록에 닿지 않고, 드라이브·폴더 백업도 하지 않는다.
const KEY = 'filmchest.sampleMode'

export function isSampleMode(): boolean {
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

/** 켜고 끄면 저장소를 바꿔 처음부터 다시 연다 */
export function setSampleMode(on: boolean) {
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY) } catch { /* 무시 */ }
  location.reload()
}
