import type { FilmStock } from './films'
import type { FilmFormat } from './types'
import { boxFormatText, boxHeight, drawBox } from './filmBox'

// 필름 그림: 상자 정면 (filmBox.ts). 배경 투명. 이름은 예전 그대로(canister).

const cache = new Map<string, string>()

// 상자 글꼴이 늦게 오면 먼저 비슷한 글꼴로 그리고, 도착하면 다시 그린다 (첫 화면이 글꼴을 기다리지 않게)
let fontReady = 0
const watchers = new Set<() => void>()
export const boxFontVersion = () => fontReady
export function onBoxFont(fn: () => void) { watchers.add(fn); return () => { watchers.delete(fn) } }
export function boxFontLoaded() {
  if (fontReady) return
  fontReady = 1
  cache.clear()
  watchers.forEach((fn) => fn())
}

export function paintCanister(ctx: CanvasRenderingContext2D, stock: FilmStock, format: FilmFormat, size: number) {
  drawBox(ctx, stock, size, format, true)
}

export function canisterURL(stock: FilmStock, format: FilmFormat = '135', size = 360): string {
  const key = `${stock.id}|${stock.name}|${stock.iso}|${stock.style.body}|${boxFormatText(format)}|${size}`
  const hit = cache.get(key)
  if (hit) return hit
  const canvas = document.createElement('canvas')
  // 상자 크기에 딱 맞춘 그림 (여백 없음, 보여 줄 땐 칸 안에 맞춘다)
  canvas.width = size
  canvas.height = boxHeight(size)
  const ctx = canvas.getContext('2d')!
  paintCanister(ctx, stock, format, size)
  const url = canvas.toDataURL('image/png')
  cache.set(key, url)
  return url
}

