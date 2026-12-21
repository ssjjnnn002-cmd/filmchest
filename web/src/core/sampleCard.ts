// 샘플 사진 한 장: 컷 번호만 아주 크게, 주황색으로 (웹 캔버스. 갤럭시는 숨은 WebView에서 같은 코드를 돈다)
import type { FilmFormat } from './types'
import { SAMPLE_CARD, sampleCardSize } from './sampleData'

export function drawSampleCard(n: number, format: FilmFormat): HTMLCanvasElement {
  const { w, h } = sampleCardSize(format)
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const g = c.getContext('2d')!
  g.fillStyle = SAMPLE_CARD.bg
  g.fillRect(0, 0, w, h)
  g.fillStyle = SAMPLE_CARD.ink
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const text = String(n)
  // 짧은 변의 70% 높이, 가로는 넘치지 않게
  let size = Math.min(w, h) * 0.7
  g.font = `800 ${size}px -apple-system, "Helvetica Neue", Arial, sans-serif`
  const width = g.measureText(text).width
  if (width > w * 0.86) { size *= (w * 0.86) / width; g.font = `800 ${size}px -apple-system, "Helvetica Neue", Arial, sans-serif` }
  g.fillText(text, w / 2, h / 2 + size * 0.04)
  return c
}

export function sampleCardBlob(n: number, format: FilmFormat): Promise<Blob> {
  const c = drawSampleCard(n, format)
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('jpeg'))), 'image/jpeg', 0.85))
}
