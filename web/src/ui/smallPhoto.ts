// 목록·스트립에 쓰는 작은 사진. 저장해 둔 썸네일(1200px)을 그대로 쓰면 한 장이 메모리 4MB라 휴대폰에서 스크롤이 끊긴다.
// 화면 가까이 온 것만 작게 줄여 만들고, 만든 것은 기억해 다시 쓴다.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { liveQuery } from 'dexie'
import { db } from '../db'
import type { Camera, Frame, Roll } from '../core/types'

const MAX = 640
const KEEP = 500
const urls = new Map<string, string>()
const jobs = new Map<string, Promise<string | undefined>>()
type Photo = Pick<Frame, 'id' | 'thumb' | 'rotation' | 'metaAt'>

const quarter = (n?: number) => (((n ?? 0) % 4) + 4) % 4
const keyOf = (f: Photo, turns: number) => `${f.id}|${turns}|${f.thumb?.size ?? 0}|${f.metaAt ?? 0}`

function remember(key: string, url: string) {
  urls.set(key, url)
  if (urls.size > KEEP) {
    const [old, oldUrl] = urls.entries().next().value!
    urls.delete(old)
    URL.revokeObjectURL(oldUrl)
  }
  return url
}

// 한꺼번에 줄이면 스크롤이 멈추므로 두 장씩
const waiting: (() => void)[] = []
let running = 0
async function turn<T>(job: () => Promise<T>): Promise<T> {
  if (running >= 2) await new Promise<void>((go) => waiting.push(go))
  running += 1
  try { return await job() } finally { running -= 1; waiting.shift()?.() }
}

export async function shrink(blob: Blob, turns: number, max = MAX): Promise<Blob> {
  const full = await createImageBitmap(blob)
  try {
    const scale = Math.min(1, max / Math.max(full.width, full.height))
    const w = Math.max(1, Math.round(full.width * scale)), h = Math.max(1, Math.round(full.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = turns % 2 ? h : w
    canvas.height = turns % 2 ? w : h
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.translate(canvas.width / 2, canvas.height / 2)
    ctx.rotate((turns * Math.PI) / 2)
    ctx.drawImage(full, -w / 2, -h / 2, w, h)
    const out = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85))
    canvas.width = canvas.height = 0
    return out ?? blob
  } finally { full.close() }
}

function smallPhoto(f: Photo, turns: number): Promise<string | undefined> {
  const thumb = f.thumb
  if (!thumb?.size) return Promise.resolve(undefined)
  const key = keyOf(f, turns)
  const hit = urls.get(key)
  if (hit) return Promise.resolve(hit)
  let job = jobs.get(key)
  if (!job) {
    job = turn(() => shrink(thumb, turns)).catch(() => thumb).then((b) => remember(key, URL.createObjectURL(b))).finally(() => jobs.delete(key))
    jobs.set(key, job)
  }
  return job
}

/** 작은 사진 주소. bake면 돌려 둔 방향대로 그린다 (아니면 CSS로 돌린다) */
export function useSmallPhoto(frame: Photo | null | undefined, bake: boolean, enabled = true) {
  const turns = bake ? quarter(frame?.rotation) : 0
  const key = frame?.thumb ? keyOf(frame, turns) : undefined
  const [made, setMade] = useState<{ key: string; url?: string }>()
  useEffect(() => {
    if (!frame || !key || !enabled || urls.has(key)) return
    let on = true
    void smallPhoto(frame, turns).then((url) => { if (on) setMade({ key, url }) })
    return () => { on = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled])
  if (!key) return undefined
  return urls.get(key) ?? (made?.key === key ? made.url : undefined)
}

// ───── 화면 가까이 왔는지 (한 번 오면 계속 true)
const seen = new WeakMap<Element, () => void>()
let watcher: IntersectionObserver | undefined
export function useNear<T extends Element>() {
  const ref = useRef<T>(null)
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (!el || near) return
    watcher ??= new IntersectionObserver((list) => {
      for (const e of list) if (e.isIntersecting) { seen.get(e.target)?.(); watcher!.unobserve(e.target) }
    }, { rootMargin: '700px' })
    seen.set(el, () => setNear(true))
    watcher.observe(el)
    return () => { watcher?.unobserve(el) }
  }, [near])
  return [ref, near] as const
}

/** 대표 컷 하나만 읽는다. 없으면 첫 컷 (0번 컷부터 시작하거나 1번이 빠진 롤도) */
async function coverFrame(rollId: string, coverIndex?: number): Promise<Frame | null> {
  const by = db.frames.where('[rollId+index]')
  return (await by.equals([rollId, coverIndex ?? 1]).first())
    ?? (await by.between([rollId, 1], [rollId, Infinity]).first())
    ?? (await db.frames.where('rollId').equals(rollId).first())
    ?? null
}

// 다시 들어왔을 때 필름통이 먼저 보였다가 사진으로 바뀌지 않게 마지막 대표 컷을 기억한다
const lastCover = new Map<string, Frame | null>()

/** 롤 대표 사진. loading이면 아직 있는지 모른다 */
export function useRollCover<T extends Element>(roll: Roll) {
  const [ref, near] = useNear<T>()
  const found = useLiveQuery(async () => {
    if (!near) return undefined
    const f = await coverFrame(roll.id, roll.coverIndex)
    lastCover.set(roll.id, f)
    return f
  }, [near, roll.id, roll.coverIndex])
  const frame = found === undefined ? lastCover.get(roll.id) : found
  const url = useSmallPhoto(frame, true, near)
  return { ref, url, loading: !url && (frame === undefined ? roll.status === 'imported' : !!frame?.thumb) }
}

// ───── 카메라: 줄마다 따로 묻지 않고 한 번 읽은 것을 같이 쓴다
let cameras = new Map<string, Camera>()
const camWatch = new Set<() => void>()
let started = false
function watchCameras(fn: () => void) {
  camWatch.add(fn)
  if (!started) {
    started = true
    liveQuery(() => db.cameras.toArray()).subscribe({
      next: (list) => { cameras = new Map(list.map((c) => [c.id, c])); camWatch.forEach((f) => f()) },
      error: () => { started = false },
    })
  }
  return () => { camWatch.delete(fn) }
}
export const useCameraOf = (id?: string) => useSyncExternalStore(watchCameras, () => (id ? cameras.get(id) : undefined))
