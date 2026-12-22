import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { useNav } from '../App'
import type { Camera, Frame, Roll } from '../core/types'
import { formatInfo } from '../core/types'
import { exposureText, meterShotAt } from '../core/meter'
import { edgeMarking } from '../core/films'
import { renderContactSheet } from '../core/contactSheet'
import { ZoomView } from '../ui/Viewers'
import { useSmallPhoto } from '../ui/smallPhoto'
import { Icon, PickMenu, Sheet, bytesText, cameraName, dateRangeText, fmtDay, fmtDayTime, resolutionText, rollCameraFormat, rollFilm, rollFilmName, rollName, rollTitle, sortedLocations, useObjectURL } from '../ui/common'
import { getPref, inClaudeHost, saveFile, saveFileNow, saveToGallery, setPref } from '../platform'
import { RollShotEdit } from './ManualRecord'
import { pushOverlay } from '../backStack'
import { rotatedBlob } from '../core/importer'
import loupeUrl from '../assets/loupe.svg'

/** 필름 롤을 펼친 모양 */
export function FilmStrip({ roll, frames, onSelect }: { roll: Roll; frames: Frame[]; onSelect: (i: number) => void }) {
  const camera = useLiveQuery(() => (roll.cameraId ? db.cameras.get(roll.cameraId) : undefined), [roll.cameraId])
  const fmt = formatInfo[rollCameraFormat(camera, roll)]
  const h = 132
  const w = h * fmt.aspect
  const film = rollFilm(roll)
  // 퍼포레이션: 가장자리 띠에 구멍 모양 마스크를 씌워 뒤 배경이 비쳐 보이게 한다
  const fw = w + 8
  const perf = (top: boolean) => {
    if (fmt.is120) return undefined
    const tw = fw / 8, hy = top ? 4 : 15
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${tw}" height="30"><path fill-rule="evenodd" d="M0 0H${tw}V30H0Z` +
      `M${(tw - 7) / 2 + 1.5} ${hy}h4a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-4a1.5 1.5 0 0 1-1.5-1.5v-8a1.5 1.5 0 0 1 1.5-1.5Z"/></svg>`
    const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
    return { maskImage: url, WebkitMaskImage: url, maskSize: `${tw}px 30px`, WebkitMaskSize: `${tw}px 30px` }
  }
  return (
    <div className="strip" role="list" aria-label="필름 스트립">
      {frames.map((f, i) => (
        <button key={f.id} className="strip-frame" onClick={() => onSelect(i)} role="listitem" aria-label={`${f.index}번 컷`}>
          <div className="strip-edge" style={{ width: fw, ...perf(true) }}>
            <span>{film ? edgeMarking(film) : ''}</span>
          </div>
          <div className="strip-mid">
            <div className="strip-img" style={{ width: w, height: h }}>
              <Thumb frame={f} turns={f.rotation} box={[w, h]} />
              {f.favorite && <span className="heart">♥</span>}
            </div>
          </div>
          <div className="strip-edge bottom" style={{ width: fw, ...perf(false) }}>
            <span>{f.index} ▸ {f.index}A</span>
          </div>
        </button>
      ))}
    </div>
  )
}

/** 스트립 칸: 돌린 사진은 돌린 채로 칸을 채운다 */
function Thumb({ frame, turns, box }: { frame: Frame; turns?: number; box?: [number, number] }) {
  const url = useSmallPhoto(frame, false)
  const t = (((turns ?? 0) % 4) + 4) % 4
  if (!url) return null
  if (!t || !box) return <img src={url} alt="" decoding="async" />
  const [w, h] = box
  const side = t % 2 === 1
  return <img src={url} alt="" decoding="async" style={{ position: 'absolute', left: '50%', top: '50%', width: side ? h : w, height: side ? w : h,
    transform: `translate(-50%, -50%) rotate(${t * 90}deg)` }} />
}

/** 한 장씩 보기: 좌우로 넘기기, 확대, 하트 */
export function FrameViewer({ frames, start, onClose, showInfo }: { frames: Frame[]; start: number; onClose: () => void; showInfo?: boolean }) {
  const nav = useNav()
  const [i, setI] = useState(start)
  const frame = frames[i]
  const original = useLiveQuery(() => (frame ? db.originals.get(frame.id) : undefined), [frame?.id])
  const live = useLiveQuery(() => (frame ? db.frames.get(frame.id) : undefined), [frame?.id])
  const turns = ((live?.rotation ?? frame?.rotation ?? 0) % 4 + 4) % 4
  const [shown, setShown] = useState<Blob>()
  useEffect(() => {
    const src = original?.blob ?? frame?.thumb
    if (!src) { setShown(undefined); return }
    let live = true
    void rotatedBlob(src, turns).then((b) => { if (live) setShown(b) })
    return () => { live = false }
  }, [original?.blob, frame?.thumb, turns])
  const url = useObjectURL(shown)
  const rotate = (d: number) => { if (frame) void db.frames.update(frame.id, { rotation: ((turns + d) % 4 + 4) % 4 }) }
  // 옆으로 넘기기: 손가락을 따라 옆 사진이 밀려 들어온다 (아이폰과 같음)
  const track = useRef<HTMLDivElement>(null)
  const move = (dx: number, ms = 0) => {
    const el = track.current
    if (!el) return
    el.style.transition = ms ? `transform ${ms}ms cubic-bezier(.32,.72,0,1)` : 'none'
    el.style.transform = dx ? `translateX(${dx}px)` : ''
  }
  const closing = useRef(onClose)
  closing.current = onClose
  useEffect(() => pushOverlay(() => closing.current()), [])
  const index = useRef(i)
  index.current = i
  const step = (d: number) => {
    const next = index.current + d
    if (next < 0 || next >= frames.length) { move(0, 260); return }
    move(-d * (track.current?.clientWidth ?? window.innerWidth), 300)
    window.setTimeout(() => { setI(next) }, 300)
  }
  useLayoutEffect(() => { move(0) }, [i])
  const onDrag = (dx: number, done: boolean) => {
    const edge = (dx > 0 && index.current === 0) || (dx < 0 && index.current === frames.length - 1)
    move(edge ? dx / 3 : dx, done ? 260 : 0)
  }

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') step(1)
      if (e.key === 'ArrowLeft') step(-1)
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  // 훅은 return보다 먼저 (사진이 없다가 생기면 훅 수가 달라져 화면이 멈춘다)
  const roll = useLiveQuery(() => (frame ? db.rolls.get(frame.rollId) : undefined), [frame?.rollId])
  const infoCamera = useLiveQuery(() => (showInfo && roll?.cameraId ? db.cameras.get(roll.cameraId) : undefined), [showInfo, roll?.cameraId])
  const infoLens = useLiveQuery(() => (showInfo && roll?.lensId ? db.lenses.get(roll.lensId) : undefined), [showInfo, roll?.lensId])
  const [infoOpen, setInfoOpen] = useState(false)
  const [shotEdit, setShotEdit] = useState(false)
  if (!frame) return null
  const fav = live?.favorite ?? frame.favorite
  const shot = meterShotAt(roll?.meterShots, frame.index, roll?.meterOffset ?? 0)
  const isCover = (roll?.coverIndex ?? 1) === frame.index
  // 사진 한 장 공유 (원본, 없으면 미리보기 사진). 돌려 둔 사진은 돌린 채로
  const canShare = !!shown && typeof navigator.share === 'function' && typeof navigator.canShare === 'function'
  const shareOne = async () => {
    if (!shown) return
    const type = shown.type.startsWith('image/') ? shown.type : 'image/jpeg'
    const file = new File([shown], frame.name?.split('/').pop() ?? `${String(frame.index).padStart(2, '0')}.jpg`, { type })
    if (!navigator.canShare({ files: [file] })) { nav.toast('이 브라우저에서는 사진을 공유할 수 없어요'); return }
    try { await navigator.share({ files: [file] }) } catch (e) { if ((e as Error).name !== 'AbortError') nav.toast('공유하지 못했어요') }
  }
  const saveOne = () => {
    if (!original) return
    const ext = (frame.name?.split('.').pop() ?? 'jpg').toLowerCase()
    const name = `${String(frame.index).padStart(2, '0')}.${ext}`
    const type = original.blob.type.startsWith('image/') ? original.blob.type : 'image/jpeg'
    const opened = saveToGallery([new File([shown ?? original.blob], name, { type })], name)
    if (opened.kind === 'share') nav.toast('공유 창에서 이미지 저장을 누르면 갤러리 최근 항목에 들어가요.')
    else if (opened.kind === 'file') nav.toast('갤러리에 바로 넣지 못해서 사진 파일로 저장했어요')
    else void saveFile(name, shown ?? original.blob).then((r) => nav.toast(r === 'saved' ? '사진 파일로 저장했어요' : '이 화면에서는 저장할 수 없어요'))
  }
  return (
    <div className="fullscreen dark photo-viewer" role="dialog" aria-label="사진 보기">
      <div className="fs-bar">
        <button className="glass-btn" style={{ color: 'var(--safelight)' }} onClick={onClose}>닫기</button>
        <h2 style={{ fontVariantNumeric: 'tabular-nums' }}>{showInfo && roll ? <>{frame.takenAt ? fmtDay(frame.takenAt) : ''}<div style={{ fontSize: 12, fontWeight: 400 }}>{rollName(roll)} · {frame.index}번</div></> : `${i + 1} / ${frames.length}`}</h2>
        <div style={{ display: 'flex', gap: 4 }}>
          {showInfo && (
            <button className="btn ghost icon-btn" aria-label="정보" style={{ color: '#fff' }} onClick={() => setInfoOpen(!infoOpen)}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill={infoOpen ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.01" stroke={infoOpen ? '#000' : 'currentColor'} strokeLinecap="round" /></svg>
            </button>
          )}
          <PickMenu label="더 보기" align="right" className="btn ghost icon-btn" trigger={<span style={{ color: '#fff', display: 'grid' }}><Icon name="ellipsis" /></span>} sections={[
            { value: isCover ? 'cover' : '', options: [['cover', isCover ? '대표 사진' : '대표 사진으로 지정']], onPick: () => { if (!isCover) void db.rolls.update(frame.rollId, { coverIndex: frame.index }).then(() => nav.toast('대표 사진으로 정했어요')) } },
            ...(canShare ? [{ value: '', options: [['share', '공유'] as [string, string]], onPick: () => { void shareOne() } }] : []),
            ...(original ? [{ value: '', options: [['save', '갤러리에 저장'] as [string, string]], onPick: saveOne }] : []),
          ]} />
          <button className="btn ghost icon-btn" aria-label={fav ? '즐겨찾기 해제' : '즐겨찾기'}
            style={{ color: fav ? 'var(--safelight)' : '#fff' }} onClick={() => db.frames.update(frame.id, { favorite: !fav })}>
            <Icon name={fav ? 'heartFill' : 'heart'} />
          </button>
        </div>
      </div>
      <div style={{ position: 'relative', minHeight: 0 }}>
        {showInfo && infoOpen && roll && (
          <div style={{ position: 'absolute', left: 12, right: 12, bottom: 12, zIndex: 3, padding: 16, borderRadius: 16, background: 'rgb(0 0 0 / .78)', color: '#fff', fontSize: 14, display: 'grid', gap: 6 }}>
            {([
              ['날짜', frame.takenAt ? fmtDayTime(frame.takenAt) : undefined],
              ['장소', sortedLocations(roll).filter((l) => l.startFrame <= frame.index).at(-1)?.name || (roll.locations.length ? '장소 미상' : undefined)],
              ['카메라', cameraName(infoCamera, roll)],
              ['렌즈', infoLens ? `${infoLens.brand} ${infoLens.model}` : infoCamera?.fixedLens],
              ['필름', rollFilmName(roll)],
              ['노출', shot ? exposureText(shot) : undefined],
              ['현상', roll.lab],
            ] as [string, string | undefined][]).filter(([, v]) => v && v.trim()).map(([k, v]) => (
              <div key={k} style={{ display: 'flex', gap: 12 }}><span style={{ width: 52, opacity: 0.6 }}>{k}</span><span>{v}</span></div>
            ))}
            <button className="btn ghost" style={{ justifySelf: 'start', color: 'var(--safelight)', padding: 0 }}
              onClick={() => { onClose(); nav.showRoll(roll.id) }}><b>이 롤 보기</b></button>
          </div>
        )}
        <div ref={track} className="photo-track">
          {i > 0 && <Side frame={frames[i - 1]} at={-1} />}
          {url && <ZoomView key={`${frame.id}-${turns}`} src={url} background="#000" onSwipe={step} onDrag={onDrag} />}
          {i < frames.length - 1 && <Side frame={frames[i + 1]} at={1} />}
        </div>
        <button className="btn ghost icon-btn side-btn" aria-label="이전" onClick={() => step(-1)} disabled={i === 0}
          style={{ position: 'absolute', left: 8, top: '50%', color: '#fff', background: 'rgb(0 0 0 / 0.4)' }}><Icon name="left" /></button>
        <button className="btn ghost icon-btn side-btn" aria-label="다음" onClick={() => step(1)} disabled={i === frames.length - 1}
          style={{ position: 'absolute', right: 8, top: '50%', color: '#fff', background: 'rgb(0 0 0 / 0.4)' }}><Icon name="right" /></button>
      </div>
      <div style={{ textAlign: 'center', padding: '10px 16px calc(14px + env(safe-area-inset-bottom, 0px))', fontSize: 13 }}>
        {shot ? <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>{exposureText(shot)}</div> : null}
        {roll && <button className="shot-info" onClick={() => setShotEdit(true)}>{shot ? '촬영 정보' : '촬영 정보 추가'}</button>}
        <div style={{ display: 'flex', justifyContent: 'center', gap: 14, marginBottom: 2 }}>
          <button className="btn ghost icon-btn" aria-label="왼쪽으로 돌리기" style={{ color: '#fff' }} onClick={() => rotate(-1)}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8V3.8M4 8h4.2M4.6 8A8 8 0 1 1 4 12" /></svg>
          </button>
          <button className="btn ghost icon-btn" aria-label="오른쪽으로 돌리기" style={{ color: '#fff' }} onClick={() => rotate(1)}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 8V3.8M20 8h-4.2M19.4 8A8 8 0 1 0 20 12" /></svg>
          </button>
        </div>
        <div>{[frame.takenAt ? fmtDayTime(frame.takenAt) : undefined, frame.locationName].filter(Boolean).join(' · ')}</div>
        <div style={{ opacity: 0.6 }}>{[resolutionText(frame.w, frame.h), bytesText(frame.bytes)].filter(Boolean).join(' · ')}</div>
      </div>
      {shotEdit && roll && <RollShotEdit roll={roll} pos={frame.index - (roll.meterOffset ?? 0)} create onClose={() => setShotEdit(false)} onToast={nav.toast} />}
    </div>
  )
}

/** 옆에서 밀려 들어오는 앞뒤 사진 */
function Side({ frame, at }: { frame: Frame; at: 1 | -1 }) {
  const live = useLiveQuery(() => db.frames.get(frame.id), [frame.id])
  const [b, setB] = useState<Blob>()
  const turns = (((live?.rotation ?? frame.rotation ?? 0) % 4) + 4) % 4
  useEffect(() => {
    let on = true
    if (frame.thumb) void rotatedBlob(frame.thumb, turns).then((x) => { if (on) setB(x) })
    return () => { on = false }
  }, [frame.thumb, turns])
  const url = useObjectURL(b)
  return <div className="photo-side" style={{ transform: `translateX(${at * 100}%)` }}>{url && <img src={url} alt="" />}</div>
}

function headerFor(roll: Roll, camera?: Camera, lensName?: string) {
  const parts = [rollFilmName(roll) + (roll.shotISO ? ` @ ${roll.shotISO}` : '')]
  const name = cameraName(camera, roll)
  if (name && name !== '\u00a0' && name !== '카메라 알 수 없음') {
    parts.push([name, lensName ?? camera?.fixedLens].filter(Boolean).join(' + '))
  }
  parts.push(dateRangeText(roll))
  const places = sortedLocations(roll).map((l) => l.name).filter(Boolean)
  if (places.length) parts.push(places.join(', '))
  if (roll.lab) parts.push(roll.lab)
  return parts.join('  ·  ')
}

/** 루페: 인화지를 네거티브처럼 뒤집어 놓고, 손가락 자리를 둥근 확대경으로 원래 사진처럼 크게 본다. 손을 떼도 놓은 자리에 남는다 (아이폰 LoupeSheet와 같음) */
function LoupeSheet({ src, zoom = 3, diameter = 230, inline = false }: { src: string; zoom?: number; diameter?: number; inline?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [nat, setNat] = useState<{ w: number; h: number }>()
  const [size, setSize] = useState({ w: 0, h: 0 })
  /** 확대경 가운데 (인화지 안 좌표 0~1). 켜자마자 가운데에 떠 있다 */
  const [spot, setSpot] = useState({ x: 0.5, y: 0.5 })
  const drag = useRef<{ px: number; py: number; sx: number; sy: number }>()

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const aspect = nat ? nat.w / Math.max(nat.h, 1) : 1
  const fit = size.w / Math.max(size.h, 1) > aspect ? { w: size.h * aspect, h: size.h } : { w: size.w, h: size.w / aspect }
  const origin = { x: (size.w - fit.w) / 2, y: (size.h - fit.h) / 2 }
  const clamp = (v: number) => Math.min(Math.max(v, 0), 1)

  // 확대경이 놓인 자리 = 그 자리를 그대로 크게. 끄는 만큼 따라 움직인다
  const lx = spot.x * fit.w, ly = spot.y * fit.h
  const lens = nat && fit.w > 0 ? (
    <div className="loupe-lens" style={{
      width: diameter, height: diameter, left: origin.x + lx - diameter / 2, top: origin.y + ly - diameter / 2,
      backgroundImage: `url(${src})`, backgroundSize: `${fit.w * zoom}px ${fit.h * zoom}px`,
      backgroundPosition: `${diameter / 2 - lx * zoom}px ${diameter / 2 - ly * zoom}px`,
    }} />
  ) : null

  return (
    <div ref={box} className={`loupe-sheet${inline ? ' inline' : ''}`} style={inline && nat ? { aspectRatio: `${nat.w} / ${nat.h}` } : undefined} aria-label="루페: 끌어서 옮기면 그 자리를 크게 볼 수 있어요"
      onPointerDown={(e) => { drag.current = { px: e.clientX, py: e.clientY, sx: spot.x, sy: spot.y }; e.currentTarget.setPointerCapture(e.pointerId) }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d || !fit.w) return
        setSpot({ x: clamp(d.sx + (e.clientX - d.px) / fit.w), y: clamp(d.sy + (e.clientY - d.py) / fit.h) })
      }}
      onPointerUp={() => { drag.current = undefined }} onPointerCancel={() => { drag.current = undefined }}>
      <img src={src} alt="" draggable={false} onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        style={{ left: origin.x, top: origin.y, width: fit.w, height: fit.h }} />
      {lens}
    </div>
  )
}

/** 밀착 인화지 미리보기. 저장은 만들기를 누른 다음 고른다. */
export function ContactSheetView({ roll, frames, onClose }: { roll: Roll; frames: Frame[]; onClose: () => void }) {
  const nav = useNav()
  const camera = useLiveQuery(() => (roll.cameraId ? db.cameras.get(roll.cameraId) : undefined), [roll.cameraId])
  const lens = useLiveQuery(() => (roll.lensId ? db.lenses.get(roll.lensId) : undefined), [roll.lensId])
  const [useTitle, setUseTitle] = useState(!!(roll.title?.trim() || roll.note))
  const [title, setTitle] = useState(roll.title?.trim() || roll.note || '')
  const [info, setInfo] = useState(true)
  const [url, setUrl] = useState<string>()
  const [blob, setBlob] = useState<Blob>()
  const [exporting, setExporting] = useState(false)
  const [canMake, setCanMake] = useState(false)
  const [loupe, setLoupe] = useState(false)
  const [dark, setDark] = useSheetDark()

  useEffect(() => {
    let cancelled = false
    let made: string | undefined
    const t = setTimeout(async () => {
      const bitmaps = await Promise.all(frames.map((f) => (f.thumb ? createImageBitmap(f.thumb).catch(() => undefined) : undefined)))
      const canvas = await renderContactSheet(bitmaps, rollCameraFormat(camera, roll), rollFilm(roll), {
        width: 4200,
        header: info ? headerFor(roll, camera, lens ? `${lens.model}` : undefined) : undefined,
        title: useTitle && title.trim() ? title.trim() : undefined,
        dark,
      })
      bitmaps.forEach((b) => b?.close())
      const b = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9))
      if (cancelled || !b) return
      made = URL.createObjectURL(b)
      setBlob(b)
      setUrl((old) => { if (old) URL.revokeObjectURL(old); return made })
    }, url ? 350 : 0)
    return () => { cancelled = true; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames, camera, lens, useTitle, title, info, dark])

  useEffect(() => {
    const t = window.setTimeout(() => setCanMake(true), 500)
    return () => window.clearTimeout(t)
  }, [])

  const fileName = () => `${(useTitle && title.trim()) || rollTitle(roll, camera)} 밀착.jpg`.replace(/[/\\:]/g, '-')

  const saveGallery = () => {
    if (!blob) return
    const name = fileName()
    const file = new File([blob], name, { type: 'image/jpeg' })
    if (!inClaudeHost() && navigator.canShare?.({ files: [file] })) {
      void navigator.share({ files: [file], title: name }).catch(() => {})
      nav.toast('공유 창에서 이미지 저장을 누르면 갤러리 최근 항목에 들어가요.')
      return
    }
    nav.toast('이 화면에서는 갤러리 창을 열 수 없어요. 파일로 저장을 눌러 주세요.')
  }

  const saveAsFile = () => {
    if (!blob) return
    const name = fileName()
    if (inClaudeHost()) {
      void saveFile(name, blob).then((r) => nav.toast(r === 'saved' ? '밀착 인화 파일로 저장했어요' : '이 화면에서는 저장할 수 없어요'))
      return
    }
    saveFileNow(name, blob)
    nav.toast('밀착 인화 파일로 저장했어요')
  }

  return (
    <div className="fullscreen" role="dialog" aria-label="밀착 인화">
      <div className="fs-bar">
        <button className="btn ghost" onClick={onClose}>닫기</button>
        <h2 className="truncate">{rollFilmName(roll)}</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="glass-btn round" aria-label={`인화지 배경: ${dark ? '검정' : '흰색'}`} onClick={() => setDark(!dark)}><span className={`paper-dot${dark ? ' dark' : ''}`} /></button>
          <button className="loupe-btn" aria-label="루페" aria-pressed={loupe} onClick={() => setLoupe((v) => !v)}><LoupeFace on={loupe} size={36} /></button>
        </div>
      </div>
      <div style={{ minHeight: 0 }}>
        {!url ? <div className="empty"><div className="spinner" /><span>펼치는 중…</span></div>
          : loupe ? <LoupeSheet src={url} /> : <ZoomView src={url} />}
      </div>
      <div style={{ padding: '12px 16px calc(12px + env(safe-area-inset-bottom, 0px))' }}>
        <button className="btn primary block" disabled={!url || !canMake} onClick={() => setExporting(true)}>밀착 인화지로 만들기</button>
      </div>
      {exporting && (
        <Sheet title="밀착 인화지로 만들기" shield onClose={() => setExporting(false)} left={<span />} right={<button className="btn ghost" onClick={() => setExporting(false)}><b>완료</b></button>}>
          <div className="section">
            <div className="segmented slide" style={{ '--i': dark ? 1 : 0, '--n': 2 } as React.CSSProperties}>
              <button className={!dark ? 'on' : ''} onClick={() => setDark(false)}>흰 배경</button>
              <button className={dark ? 'on' : ''} onClick={() => setDark(true)}>검은 배경</button>
            </div>
          </div>
          <div className="section">
            <div className="group">
              <label className="toggle"><span>제목 넣기</span>
                <input type="checkbox" className="switch" checked={useTitle} onChange={(e) => setUseTitle(e.target.checked)} /></label>
              {useTitle && (
                <div className="field"><label htmlFor="cs-title">제목</label>
                  <input id="cs-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
              )}
            </div>
            {roll.note && <p className="footnote">롤 메모로 제목을 채웠어요.</p>}
          </div>
          <div className="section">
            <div className="group">
              <label className="toggle"><span>촬영 정보 넣기</span>
                <input type="checkbox" className="switch" checked={info} onChange={(e) => setInfo(e.target.checked)} /></label>
            </div>
            <p className="footnote">필름, 카메라, 날짜, 장소, 현상소가 한 줄로 들어가요. 바꾸면 뒤의 미리보기에 바로 반영돼요.</p>
          </div>
          <div style={{ display: 'grid', gap: 10 }}>
            <button className="btn primary block" disabled={!blob} onClick={saveGallery}><Icon name="download" /> 갤러리에 저장</button>
            <button className="btn block" disabled={!blob} onClick={saveAsFile}>파일로 저장</button>
          </div>
        </Sheet>
      )}
    </div>
  )
}

/** 롤 화면 '밀착 인화지' 보기: 화면 그대로 인화지로 바꿔 본다. 흰/검은 배경, 루페 (아이폰 InlineContactSheet) */
export function InlineContactSheet({ roll, frames, loupe }: { roll: Roll; frames: Frame[]; loupe: boolean }) {
  const camera = useLiveQuery(() => (roll.cameraId ? db.cameras.get(roll.cameraId) : undefined), [roll.cameraId])
  const dark = useDarkTheme()
  const [url, setUrl] = useState<string>()

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const bitmaps = await Promise.all(frames.map((f) => (f.thumb ? createImageBitmap(f.thumb).catch(() => undefined) : undefined)))
      const canvas = await renderContactSheet(bitmaps, rollCameraFormat(camera, roll), rollFilm(roll), { width: 2400, dark, marginRatio: 0.035 })
      bitmaps.forEach((b) => b?.close())
      const b = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.88))
      if (cancelled || !b) return
      const made = URL.createObjectURL(b)
      setUrl((old) => { if (old) URL.revokeObjectURL(old); return made })
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames, camera, dark])
  useEffect(() => () => { setUrl((old) => { if (old) URL.revokeObjectURL(old); return undefined }) }, [])

  return (
    <div className="inline-sheet">
      {!url ? <div className="empty" style={{ height: 160 }}><div className="spinner" /></div>
        : loupe ? <LoupeSheet src={url} diameter={200} inline />
        : <img className="inline-sheet-img" src={url} alt="밀착 인화지" />}
    </div>
  )
}

/** 인화지 배경(흰/검정): 롤 화면·내보내기 같은 설정. 바뀌면 열린 화면 모두 따라간다 */
const sheetDarkListeners = new Set<(v: boolean) => void>()
export function useSheetDark(): [boolean, (v: boolean) => void] {
  const [dark, setDark] = useState(getPref<string>('contactSheetDark', '0') === '1')
  useEffect(() => { sheetDarkListeners.add(setDark); return () => { sheetDarkListeners.delete(setDark) } }, [])
  return [dark, (v) => { setPref('contactSheetDark', v ? '1' : '0'); sheetDarkListeners.forEach((f) => f(v)) }]
}

/** 앱 테마가 어두운지 (설정의 화면 모드 → 없으면 기기 설정) */
function useDarkTheme() {
  const read = () => {
    const t = document.documentElement.getAttribute('data-theme')
    return t ? t === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches
  }
  const [dark, setDark] = useState(read)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = () => setDark(read())
    mq.addEventListener('change', on)
    const mo = new MutationObserver(on)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => { mq.removeEventListener('change', on); mo.disconnect() }
  }, [])
  return dark
}

/** 루페 버튼 얼굴: 실제 루페 그림. 꺼짐은 흰 동그라미, 켜짐은 파란 유리 동그라미 (아이폰 LoupeIcon과 같음) */
export function LoupeFace({ on, size }: { on: boolean; size: number }) {
  return <span className={`loupe-face${on ? ' on' : ''}`} style={{ width: size, height: size }}><img src={loupeUrl} alt="" style={{ width: size * 0.66, height: size * 0.66 }} /></span>
}

/** 롤 화면 보기 줄: 왼쪽 기본/밀착 인화지 (아이콘 두 개), 밀착 인화지일 때 오른쪽에 배경·루페 */
export function SheetViewBar({ sheetMode, onMode, loupe, onLoupe }: { sheetMode: boolean; onMode: (v: boolean) => void; loupe: boolean; onLoupe: (v: boolean) => void }) {
  return (
    <div className="sheet-bar">
      <div className="icon-seg" role="tablist" aria-label="보기">
        <button className={!sheetMode ? 'on' : ''} aria-label="기본" aria-selected={!sheetMode} onClick={() => { onMode(false); onLoupe(false) }}><Icon name="film" size={16} /></button>
        <button className={sheetMode ? 'on' : ''} aria-label="밀착 인화지" aria-selected={sheetMode} onClick={() => onMode(true)}><Icon name="grid" size={15} /></button>
      </div>
      {sheetMode && <button className="loupe-btn" style={{ marginLeft: 'auto' }} aria-label="루페" aria-pressed={loupe} onClick={() => onLoupe(!loupe)}><LoupeFace on={loupe} size={32} /></button>}
    </div>
  )
}
