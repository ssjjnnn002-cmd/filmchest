import { createPortal } from 'react-dom'
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { subscribeWork } from '../core/work'
import { pushOverlay } from '../backStack'
import { lastTap, tick } from '../motion'
import type { Camera, Roll, RollStatus } from '../core/types'
import { SELF_DEV, statusName } from '../core/types'
import type { FilmStock } from '../core/films'
import { useCameraPhoto } from '../photoStore'
import { filmById, filmDisplayName } from '../core/films'
import { fallbackSnapshot, snapshot } from '../core/model3d'
import { modelHash, profileFor } from '../core/profiles'
import { boxFontVersion, canisterURL, onBoxFont } from '../core/canister'
import type { FilmFormat } from '../core/types'

// --- 아이콘: iOS 시스템 아이콘 느낌(둥근 끝, 같은 굵기, 탭은 채운 모양)으로 새로 그린 것. currentColor.

/** 톱니바퀴 (톱니 8개를 계산해서 그린다) */
function gearPath() {
  const n = 8, ro = 9.2, ri = 7.4, cx = 12, cy = 12
  let d = ''
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    const w = Math.PI / n
    const pts = [[ri, a - w * 0.62], [ro, a - w * 0.34], [ro, a + w * 0.34], [ri, a + w * 0.62]]
    pts.forEach(([r, t], k) => {
      const x = (cx + r * Math.cos(t)).toFixed(2), y = (cy + r * Math.sin(t)).toFixed(2)
      d += `${i === 0 && k === 0 ? 'M' : 'L'}${x} ${y}`
    })
  }
  return d + 'Z M12 15.1a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2z'
}

const roundSq = (x: number, y: number, s: number, r = 1.4) =>
  `M${x + r} ${y}h${s - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${s - 2 * r}a${r} ${r} 0 0 1-${r} ${r}h-${s - 2 * r}a${r} ${r} 0 0 1-${r}-${r}v-${s - 2 * r}a${r} ${r} 0 0 1 ${r}-${r}z`

const perfs = (x: number) => [5.6, 8.9, 12.2, 15.5].map((y) => `M${x} ${y}h1.6v1.9h-1.6z`).join(' ')

type IconDef = { d: string; fill?: boolean; width?: number }
const icons: Record<string, IconDef> = {
  // 탭 (채운 모양)
  'camera.fill': { fill: true, d: 'M5 7.4h2.5l1.4-2.1a1.8 1.8 0 0 1 1.5-.8h3.2a1.8 1.8 0 0 1 1.5.8l1.4 2.1H19a3 3 0 0 1 3 3v7.6a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-7.6a3 3 0 0 1 3-3z M12 18.1a3.9 3.9 0 1 0 0-7.8 3.9 3.9 0 0 0 0 7.8z M12 16.4a2.2 2.2 0 1 1 0-4.4 2.2 2.2 0 0 1 0 4.4z M18.6 11.3a1 1 0 1 0 0-2 1 1 0 0 0 0 2z' },
  'film.fill': { fill: true, d: `M5 3.5h14a2.2 2.2 0 0 1 2.2 2.2v12.6a2.2 2.2 0 0 1-2.2 2.2H5a2.2 2.2 0 0 1-2.2-2.2V5.7A2.2 2.2 0 0 1 5 3.5z M7.6 11.4h8.8v1.2H7.6z ${perfs(4.4)} ${perfs(18)}` },
  'tray.fill': { fill: true, d: 'M2.8 13.6 5 7.2a1.6 1.6 0 0 1 1.5-1.1H9v1.8H7l-1.8 5.1h3.3a1 1 0 0 1 .95.7l.45 1.3h4.2l.45-1.3a1 1 0 0 1 .95-.7h3.3L17 7.9h-2V6.1h2.5A1.6 1.6 0 0 1 19 7.2l2.2 6.4V18a2.4 2.4 0 0 1-2.4 2.4H5.2A2.4 2.4 0 0 1 2.8 18z M11.05 2.4h1.9v6.4l1.9-1.9 1.35 1.35L12 12.4 7.8 8.25 9.15 6.9l1.9 1.9z' },
  'canister.fill': { fill: true, d: 'M6.6 8.6h10.8a2.4 2.4 0 0 1 2.4 2.4v8a2.4 2.4 0 0 1-2.4 2.4H6.6A2.4 2.4 0 0 1 4.2 19v-8a2.4 2.4 0 0 1 2.4-2.4z M7.2 5.4h9.6a.9.9 0 0 1 .9.9v.5H6.3v-.5a.9.9 0 0 1 .9-.9z M9 2.5h6a.8.8 0 0 1 .8.8v.4H8.2v-.4a.8.8 0 0 1 .8-.8z' },

  // 선 아이콘
  camera: { d: 'M5 7.4h2.5l1.4-2.1a1.8 1.8 0 0 1 1.5-.8h3.2a1.8 1.8 0 0 1 1.5.8l1.4 2.1H19a3 3 0 0 1 3 3v7.6a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-7.6a3 3 0 0 1 3-3z M12 17.6a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8z' },
  film: { d: 'M4.4 5h15.2a2.2 2.2 0 0 1 2.2 2.2v9.6a2.2 2.2 0 0 1-2.2 2.2H4.4a2.2 2.2 0 0 1-2.2-2.2V7.2A2.2 2.2 0 0 1 4.4 5z M6.8 5v14 M17.2 5v14 M2.2 8.5h4.6 M2.2 12h19.6 M2.2 15.5h4.6 M17.2 8.5h4.6 M17.2 15.5h4.6' },
  /** 필름 장수 (#) */
  number: { d: 'M10 3.5 7 20.5 M17 3.5 14 20.5 M4.2 8.8h16.3 M3.5 15.2h16.3' },
  /** 필름 유통기한 (달력 + 느낌표) */
  calendarAlert: { d: 'M12.5 19.5H5a2.2 2.2 0 0 1-2.2-2.2V7A2.2 2.2 0 0 1 5 4.8h13A2.2 2.2 0 0 1 20.2 7v4.5 M2.8 8h17.4 M3 6.4h17 M7 12h.01 M10.5 12h.01 M14 12h.01 M7 15.5h.01 M10.5 15.5h.01 M18.2 22a4.1 4.1 0 1 0 0-8.2 4.1 4.1 0 0 0 0 8.2z M18.2 15.8v2.4 M18.2 20h.01' },
  inbox: { d: 'M3 13.5 5.3 6.8A1.5 1.5 0 0 1 6.7 5.8H9 M15 5.8h2.3a1.5 1.5 0 0 1 1.4 1L21 13.5V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 13.5h5l1 2h6l1-2h5 M12 3v8 M9 8l3 3 3-3' },
  stack: { d: 'M6.8 8.6h10.4a2.2 2.2 0 0 1 2.2 2.2v8.2a2.2 2.2 0 0 1-2.2 2.2H6.8A2.2 2.2 0 0 1 4.6 19v-8.2a2.2 2.2 0 0 1 2.2-2.2z M6.8 5.6h10.4 M8.6 2.8h6.8' },
  group: { d: 'M4 5.5h7.5a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z M6 14h5.5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z M16 7h4a1 1 0 0 1 1 1v8.5a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z' },
  /** 그룹화 칩 (겹친 판) */
  layers: { d: 'M12 3.6 20.5 8 12 12.4 3.5 8z M3.5 12 12 16.4 20.5 12 M3.5 16 12 20.4 20.5 16' },
  /** 프로젝트에 담기 */
  folderPlus: { d: 'M13.2 6.6h-2.4L9 4.8H4.4a2.2 2.2 0 0 0-2.2 2.2v10.4a2.2 2.2 0 0 0 2.2 2.2h14a2.2 2.2 0 0 0 2.2-2.2v-4.2 M2.4 10h10.4 M18.6 10.6a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6z M18.6 5.1v3.4 M16.9 6.8h3.4', width: 1.6 },
  /** 고른 폴더 이름 옆 */
  folder: { d: 'M4.4 4.8H9l1.8 1.8h8.8a2.2 2.2 0 0 1 2.2 2.2v8.6a2.2 2.2 0 0 1-2.2 2.2H4.4a2.2 2.2 0 0 1-2.2-2.2V7a2.2 2.2 0 0 1 2.2-2.2z M2.4 10h19.2', width: 1.6 },
  plus: { d: 'M12 4.8v14.4 M4.8 12h14.4', width: 2.1 },
  gear: { d: gearPath(), width: 1.6 },
  loupe: { d: 'M8.2 2.5h7.6a1.2 1.2 0 0 1 1.2 1.2V7H7V3.7a1.2 1.2 0 0 1 1.2-1.2z M7.4 7L5 18.5 M16.6 7L19 18.5 M5 18.5a7 2.3 0 1 0 14 0a7 2.3 0 1 0 -14 0' },
  grid: { d: `${roundSq(4, 4, 6.8, 1.8)} ${roundSq(13.2, 4, 6.8, 1.8)} ${roundSq(4, 13.2, 6.8, 1.8)} ${roundSq(13.2, 13.2, 6.8, 1.8)}` },
  list: { d: 'M9 6.5h11 M9 12h11 M9 17.5h11 M4.6 6.5h.01 M4.6 12h.01 M4.6 17.5h.01', width: 2.1 },
  back: { d: 'M14.8 5.2 8 12l6.8 6.8', width: 2.2 },
  left: { d: 'M14.8 5.2 8 12l6.8 6.8', width: 2.2 },
  right: { d: 'M9.2 5.2 16 12l-6.8 6.8', width: 2.2 },
  chev: { d: 'M9.5 6l6 6-6 6', width: 2.2 },
  /** 정렬 (위·아래 화살표) */
  sort: { d: 'M7 4v16M7 4 3.5 7.5M7 4l3.5 3.5M17 20V4M17 20l-3.5-3.5M17 20l3.5-3.5', width: 2 },
  /** 칩 펼침 (갤럭시 칩에서 씀, 웹 ChipSelect의 CSS 화살표와 같은 모양) */
  chevUpDown: { d: 'M8 9.5l4-4 4 4M8 14.5l4 4 4-4', width: 2 },
  moreDown: { d: 'M3 8l9 8.5L21 8', width: 1.7 },
  moreUp: { d: 'M3 16.5l9-8.5 9 8.5', width: 1.7 },
  chevUp: { d: 'M6 15l6-6 6 6', width: 2.6 },
  chevDown: { d: 'M6 9l6 6 6-6', width: 2.6 },
  star: { d: 'M12 3.4l2.6 5.3 5.8.85-4.2 4.1 1 5.8L12 16.7l-5.2 2.75 1-5.8-4.2-4.1 5.8-.85z' },
  info: { d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5.5 M12 7.6h.01', width: 2 },
  heart: { d: 'M12 20.2s-7.8-4.6-7.8-10.4A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 7.8 2.8c0 5.8-7.8 10.4-7.8 10.4z' },
  heartFill: { d: 'M12 20.2s-7.8-4.6-7.8-10.4A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 7.8 2.8c0 5.8-7.8 10.4-7.8 10.4z', fill: true },
  pin: { d: 'M12 21.2s-6.6-6-6.6-11.4a6.6 6.6 0 0 1 13.2 0c0 5.4-6.6 11.4-6.6 11.4z M12 12.3a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8z' },
  pencil: { d: 'M14.8 5.2l4 4 M4.5 19.5l1-4.2L15.6 5.2a1.4 1.4 0 0 1 2 0l1.2 1.2a1.4 1.4 0 0 1 0 2L8.7 18.5z' },
  trash: { d: 'M4.3 6.5h15.4 M9.4 6.5V5a1.6 1.6 0 0 1 1.6-1.6h2A1.6 1.6 0 0 1 14.6 5v1.5 M6.4 6.5l.85 12.3a1.9 1.9 0 0 0 1.9 1.8h5.7a1.9 1.9 0 0 0 1.9-1.8l.85-12.3 M10 10.3v6.2 M14 10.3v6.2' },
  more: { d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M7.8 12h.01 M12 12h.01 M16.2 12h.01', width: 2 },
  ellipsis: { d: 'M6 12h.01 M12 12h.01 M18 12h.01', width: 2.6 },
  check: { d: 'M5 12.6l4.4 4.4L19.2 7.2', width: 2.2 },
  close: { d: 'M6.5 6.5l11 11 M17.5 6.5l-11 11', width: 2.1 },
  download: { d: 'M12 3.8v11.4 M7.6 10.8 12 15.2l4.4-4.4 M5 19.8h14' },
  zip: { d: 'M10.4 3.8H7.6A2.6 2.6 0 0 0 5 6.4v12.2a2.6 2.6 0 0 0 2.6 2.6h8.8a2.6 2.6 0 0 0 2.6-2.6V6.4a2.6 2.6 0 0 0-2.6-2.6h-2.8 M12 5.6a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2z M12 5.6v2.2 M11 10h1 M12 11.7h1 M11 13.4h1 M12 15.1h1', width: 1.6 },
  /** 스캐너 이름 옆 */
  scanner: { d: 'M3 4.2h18 M3 4.2l3.2 8 M21 4.2l-3.2 8 M7 9.6l10-3 M5 12.4h14a1.8 1.8 0 0 1 1.8 1.8v3a1.8 1.8 0 0 1-1.8 1.8H5a1.8 1.8 0 0 1-1.8-1.8v-3A1.8 1.8 0 0 1 5 12.4z M6.6 15.7h.01 M10 15.7h7', width: 1.6 },
  sheet: { d: [4, 9.6, 15.2].flatMap((y) => [4, 9.6, 15.2].map((x) => roundSq(x, y, 4.8, 1.2))).join(' ') },
  photos: { d: 'M6 2.6h12 M4.2 5.4h15.6 M4.4 8.2h15.2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4.4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z M3 19.6l5-4.8 3.6 3.4 4.4-4.4 5 5 M7.6 12.6h.01', width: 1.6 },
  building: { d: 'M6 20.5v-16a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v16z M9.5 7.5h1.2 M13.3 7.5h1.2 M9.5 11h1.2 M13.3 11h1.2 M9.5 14.5h1.2 M13.3 14.5h1.2 M10.5 20.5v-2.5h3v2.5' },
  calendar: { d: 'M5.5 5.5h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2z M3.5 9.8h17 M8 3.4v3.2 M16 3.4v3.2' },
  battery: { d: 'M4.5 7.5h13a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z M21.5 10.5v3' },
  meter: { d: 'M6.2 5h11.6A3.2 3.2 0 0 1 21 8.2v7.6a3.2 3.2 0 0 1-3.2 3.2H6.2A3.2 3.2 0 0 1 3 15.8V8.2A3.2 3.2 0 0 1 6.2 5zM12 13.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z' },
  search: { d: 'M10.8 17.6a6.8 6.8 0 1 0 0-13.6 6.8 6.8 0 0 0 0 13.6z M15.8 15.8 20.4 20.4', width: 2.1 },
  /** 배경 지우기 */
  wand: { d: 'M4 20 15.5 8.5 M13.6 6.6l3.8 3.8 M18 2.8v3 M16.5 4.3h3 M20.5 9.6v2.4 M19.3 10.8h2.4 M9.8 3.4v2.4 M8.6 4.6H11' },
  /** 배경 다듬기 (붓) */
  brush: { d: 'M19.8 3.6c.6.6.6 1.5 0 2.1l-7.6 7.6-2.1-2.1 7.6-7.6c.6-.6 1.5-.6 2.1 0z M10.1 11.2l2.1 2.1 M9.4 12.6c-1.7 0-3 1.3-3 3 0 1.6-1 2.6-2.6 2.9 1 1 2.4 1.6 4 1.6 2.6 0 4.4-1.9 4.4-4.3' },
  undo: { d: 'M8.4 4.8 4.2 9l4.2 4.2 M4.2 9h10.4a5.2 5.2 0 0 1 0 10.4H9' },
  'rotate.left': { d: 'M4 8V3.8M4 8h4.2M4.6 8A8 8 0 1 1 4 12' },
  'rotate.right': { d: 'M20 8V3.8M20 8h-4.2M19.4 8A8 8 0 1 0 20 12' },
}

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const icon = icons[name]
  if (!icon) return <svg width={size} height={size} aria-hidden="true" />
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}
      fill={icon.fill ? 'currentColor' : 'none'} stroke={icon.fill ? 'none' : 'currentColor'}
      strokeWidth={icon.width ?? 1.9} strokeLinecap="round" strokeLinejoin="round">
      <path d={icon.d} fillRule={icon.fill ? 'evenodd' : undefined} />
    </svg>
  )
}

/** 아이폰 Stepper 줄: 이름 · 값 · [− | +] */
export function StepRow({ label, value, onStep, lowDone, highDone, disabled, children }: {
  label: string; value?: string; onStep: (d: 1 | -1) => void; lowDone?: boolean; highDone?: boolean; disabled?: boolean; children?: ReactNode
}) {
  return (
    <div className="toggle">
      <span className="grow">{label}</span>
      {value !== undefined && <span className="step-value">{value}</span>}
      {children}
      <span className="stepper">
        <button type="button" aria-label={`${label} 줄이기`} disabled={disabled || lowDone} onClick={() => onStep(-1)}>−</button>
        <i />
        <button type="button" aria-label={`${label} 늘리기`} disabled={disabled || highDone} onClick={() => onStep(1)}>+</button>
      </span>
    </div>
  )
}

// --- 화면 머리 (iOS: 위에 동그란 유리 버튼, 아래 큰 제목. 스크롤하면 가운데 작은 제목)

/** 열린 메뉴 바깥을 누르면 닫기만 한다 (그 자리의 버튼은 눌리지 않음, 아이폰 메뉴와 같음) */
export function useMenuDismiss(open: boolean, close: () => void) {
  const ref = useRef(close)
  ref.current = close
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest?.('.menu')) return
      e.preventDefault(); e.stopPropagation(); ref.current()
    }
    document.addEventListener('click', away, true)
    return () => document.removeEventListener('click', away, true)
  }, [open])
}

/** 창 안에서 옆으로 넘어온 화면이면 큰 제목 없이 가운데 작은 제목 (아이폰과 같음) */
export const EmbeddedPage = createContext(false)

export function PageHeader({ title, onBack, left, actions, large: wantLarge = true }: {
  title: string; onBack?: () => void; left?: ReactNode; actions?: ReactNode; large?: boolean
}) {
  const large = wantLarge && !useContext(EmbeddedPage)
  const [scrolled, setScrolled] = useState(!large)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const navRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!large || !titleRef.current) return
    const el = titleRef.current
    // 큰 제목은 버튼 밑으로 들어가며 사라지고, 그만큼 머리 바탕과 작은 제목이 나타난다 (아이폰과 같음)
    const io = new IntersectionObserver((list) => {
      const seen = list[list.length - 1].intersectionRatio
      el.style.opacity = String(Math.min(1, Math.max(0, (seen - 0.35) / 0.5)))
      setScrolled(seen < 0.5)
    }, { rootMargin: `-${navRef.current?.offsetHeight ?? 58}px 0px 0px 0px`, threshold: [0, 0.2, 0.35, 0.5, 0.6, 0.7, 0.8, 0.9, 1] })
    io.observe(el)
    return () => io.disconnect()
  }, [large])
  // 작은 제목은 양쪽 버튼 가운데 넓은 쪽만큼 비워 늘 한가운데에 둔다
  useLayoutEffect(() => {
    const nav = navRef.current
    if (!nav) return
    const side = Math.max((nav.firstElementChild as HTMLElement).offsetWidth, (nav.lastElementChild as HTMLElement).offsetWidth)
    nav.style.setProperty('--nav-side', `${side}px`)
  })
  return (
    <>
      <div ref={navRef} className={`navbar ${scrolled ? 'scrolled' : ''}`}>
        <div className="nav-left">
          {onBack && <button className="glass-btn round back" onClick={onBack} aria-label="뒤로"><Icon name="back" size={22} /></button>}
          {left}
        </div>
        <div className="nav-title" aria-hidden={large}>{title}</div>
        <div className="nav-right">{actions}</div>
      </div>
      {large && <h1 ref={titleRef} className="large-title">{title}</h1>}
    </>
  )
}

/** 오른쪽 위 버튼 묶음 (여러 개면 한 캡슐 안에) */
export function GlassGroup({ children }: { children: ReactNode }) {
  return <div className="glass-group">{children}</div>
}

// --- 시트 (아래에서 올라오는 창)

/** 아이폰에서 작은 제목(가운데)으로 뜨는 창들. 나머지 입력 창은 왼쪽 큰 제목 */
const inlineTitles = /^(스캔 불러오기|스캔 가져오기|통계|장비에 쓴 돈|백업|클라우드 백업|개인정보|필름함 시작하기|구글로 로그인|밀착|프레임|컷 기록|필터|필름 · 컷|촬영 시간|카메라 ISO|렌즈$|장소$|개발자 모드|사진 \d|기존 롤|주소가|기록 옮기기|예전)/
/** 아이폰에서 창 안에서 옆으로 넘어가는 화면 (뒤로 버튼) */
const pushTitles = /^(통계|백업 및 복구|클라우드 백업|개인정보 처리방침|노출계 시험|장비에 쓴 돈)$/
/** 아이폰에서 화면 절반만 올라오는 창들 */
const halfTitles = /^(밀착 인화지로 만들기|프레임 만들기|필름 유통기한|필터|카메라 ISO|렌즈$|촬영 시간|롤 제목|개발자 모드)/

export function Sheet({ title, onClose, left, right, children, wide, page, shield, bare, push: pushProp }: {
  title: string; onClose: () => void; left?: ReactNode; right?: ReactNode; children: ReactNode; wide?: boolean
  /** 옆에서 밀려 들어오는 화면 (프로젝트처럼) */
  push?: boolean
  /** 머리줄 없이 안쪽 화면이 스스로 그린다 (창 안의 롤 화면) */
  bare?: boolean
  /** 화면을 꽉 채운다. 바깥 탭으로 닫히지 않는다. */
  page?: boolean
  /** 연 직후 남는 탭을 한 번 삼킨다. 파일 선택 직후 창이 닫히거나 가져오기가 눌리는 것을 막는다. */
  shield?: boolean
}) {
  const blockBackdrop = useRef(true)
  const blockTimer = useRef(0)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const [shieldOn, setShieldOn] = useState(!!shield)
  useEffect(() => {
    const pause = () => {
      blockBackdrop.current = true
      window.clearTimeout(blockTimer.current)
      blockTimer.current = window.setTimeout(() => { blockBackdrop.current = false }, 800)
    }
    pause()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current() }
    // 필름·날짜·파일 선택 창이 닫힐 때 남는 탭. 글자를 치는 동안에는 다시 걸지 않는다.
    document.addEventListener('change', pause, true)
    document.addEventListener('focusout', pause, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(blockTimer.current)
      document.removeEventListener('change', pause, true)
      document.removeEventListener('focusout', pause, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [])
  useEffect(() => pushOverlay(() => onCloseRef.current()), [])
  useEffect(() => {
    if (!shield) return
    const t = window.setTimeout(() => setShieldOn(false), 700)
    return () => window.clearTimeout(t)
  }, [shield])
  // 닫힐 때(어떤 이유로든 사라질 때) 모습을 복제해 내려가며 사라지게 한다
  const rootRef = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; dy: number; t: number; v: number } | null>(null)
  const push = !!pushProp || pushTitles.test(title)
  const half = !page && halfTitles.test(title)
  const [tall, setTall] = useState(false)
  const big = !bare && (!inlineTitles.test(title) || !!pushProp) && !half
  const [small, setSmall] = useState(!big)
  const bigRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!big || !bigRef.current) { setSmall(true); return }
    const io = new IntersectionObserver(([e]) => setSmall(!e.isIntersecting), { root: sheetRef.current, rootMargin: page ? '-4px 0px 0px 0px' : '-62px 0px 0px 0px' })
    io.observe(bigRef.current)
    return () => io.disconnect()
  }, [big, page])
  const backdropDown = useRef(false)
  useLayoutEffect(() => {
    const root = rootRef.current
    const openedAt = performance.now()
    return () => {
      // 열자마자 사라지는 경우(개발 모드의 이중 실행 등)는 건너뛴다
      if (!root || performance.now() - openedAt < 150 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const ghost = root.cloneNode(true) as HTMLElement
      ghost.classList.add('leaving')
      ghost.setAttribute('aria-hidden', 'true')
      ghost.inert = true
      ghost.style.pointerEvents = 'none'
      // 열린 뒤 붙인 animation:none 이 닫히는 동작을 막지 않게
      ghost.style.animation = ''
      ghost.querySelectorAll<HTMLElement>('.sheet, .fullscreen').forEach((el) => { el.style.animation = '' })
      const scroller = root.querySelector('.sheet, .sheet-page')
      const ghostScroller = ghost.querySelector('.sheet, .sheet-page')
      document.body.appendChild(ghost)
      if (scroller && ghostScroller) ghostScroller.scrollTop = scroller.scrollTop
      window.setTimeout(() => ghost.remove(), 460)
    }
  }, [])

  // 키보드는 화면을 줄인다. 시트는 보이는 영역에만 두고, 커서가 뒤 화면으로 나가지 않게 한다.
  // 꽉 찬 시트(현상소 고르기)도 같은 스크롤 칸을 쓴다. 여기가 비어 있으면 보정이 통째로 빠졌다.
  useLayoutEffect(() => {
    const root = rootRef.current
    const sheet = sheetRef.current
    const vv = window.visualViewport
    if (!root || !sheet) return
    const body = document.body
    const appRoot = document.getElementById('root')
    const lockedHere = !body.dataset.sheetLock
    const scrollY = window.scrollY
    const prev = { position: body.style.position, top: body.style.top, width: body.style.width, overflow: body.style.overflow }
    const prevInert = appRoot?.inert ?? false
    if (lockedHere) {
      body.dataset.sheetLock = '1'
      body.style.overflow = 'hidden'
      body.style.position = 'fixed'
      body.style.top = `-${scrollY}px`
      body.style.width = '100%'
      // 뒤 화면의 메모 칸이 포커스를 받지 못하게
      if (appRoot) appRoot.inert = true
    }
    let lastVV = vv?.height ?? window.innerHeight
    let restoring = false
    let held: HTMLInputElement | HTMLTextAreaElement | null = null
    const keep = (el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement => {
      if (el instanceof HTMLTextAreaElement) return true
      if (!(el instanceof HTMLInputElement)) return false
      return !['date', 'time', 'datetime-local', 'month', 'week', 'file', 'checkbox', 'radio', 'color', 'range', 'button', 'submit', 'reset'].includes(el.type)
    }
    const pinCaret = (el: EventTarget | null) => {
      if (!(el instanceof HTMLInputElement) || el.type === 'date' || el.type === 'time' || el.type === 'file') return
      // WebKit은 오른쪽 정렬 입력칸에서 스크롤 위치와 그려진 커서가 어긋난다. 치는 동안만 왼쪽으로 둔다.
      if (el.style.textAlign !== 'left') el.style.textAlign = 'left'
      if (el.scrollWidth > el.clientWidth + 1 && el.selectionStart === el.value.length && el.selectionEnd === el.value.length) {
        el.scrollLeft = el.scrollWidth
      }
    }
    const revealNow = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement) || !sheet.isConnected) return
      if (!target.matches('input, textarea, select')) return
      const field = target.closest('.field') ?? target
      const box = sheet.getBoundingClientRect()
      const top = box.top + 72
      // 키보드 높이는 짐작하지 않는다: 보이는 영역(visualViewport)이 키보드만큼 줄어든 것만 쓴다
      const viewH = vv?.height ?? window.innerHeight
      const fieldBox = field.getBoundingClientRect()
      const bottom = Math.min(box.bottom, (vv?.offsetTop ?? 0) + viewH) - 20
      const room = bottom - top
      let edge = fieldBox.bottom
      const suggest = field.nextElementSibling
      if (suggest instanceof HTMLElement && suggest.classList.contains('suggest') && suggest.getBoundingClientRect().bottom - fieldBox.top <= room) {
        edge = suggest.getBoundingClientRect().bottom
      }
      if (edge > bottom) sheet.scrollTop += edge - bottom + 8
      else if (fieldBox.top < top) sheet.scrollTop -= top - fieldBox.top + 8
      pinCaret(target)
    }
    // 칸에 들어갈 때·키보드가 올라올 때만 맞춘다. 그 사이 손으로 스크롤하면 더 맞추지 않는다
    let pending: number[] = []
    const cancelReveal = () => { pending.forEach((t) => window.clearTimeout(t)); pending = [] }
    const reveal = (target: EventTarget | null) => {
      cancelReveal()
      revealNow(target)
      pending = [window.setTimeout(() => revealNow(target), 80), window.setTimeout(() => revealNow(target), 320)]
    }
    const fit = () => {
      if (!vv || drag.current) return
      const top = `${vv.offsetTop}px`
      const height = `${vv.height}px`
      if (root.style.top !== top) root.style.top = top
      if (root.style.height !== height) root.style.height = height
      if (root.style.bottom !== 'auto') root.style.bottom = 'auto'
      // 꽉 찬 화면은 그리드가 높이를 맡는다. 아래 시트만 키보드 위로 높이를 제한한다.
      if (sheet.classList.contains('sheet')) {
        const max = `${Math.max(280, vv.height - 12)}px`
        if (sheet.style.maxHeight !== max) sheet.style.maxHeight = max
      }
    }
    const restore = () => {
      if (restoring) return
      const field = held
      if (!field?.isConnected || !root.isConnected) return
      const active = document.activeElement
      if (active instanceof Node && root.contains(active)) return
      const app = document.getElementById('root')
      const onPage = active instanceof Node && !!app?.contains(active)
      const onBody = !active || active === document.body || active === document.documentElement
      if (!onPage && !onBody) return
      restoring = true
      field.focus({ preventScroll: true })
      window.setTimeout(() => { restoring = false }, 350)
    }
    const onResize = () => {
      const height = vv?.height ?? window.innerHeight
      const opening = height < lastVV - 80
      lastVV = height
      fit()
      // 키보드가 올라오며 커서가 빠질 때만 되돌린다. 내릴 때는 두지 않는다.
      if (opening) {
        requestAnimationFrame(() => requestAnimationFrame(restore))
        reveal(document.activeElement)
      }
    }
    const onFocusIn = (e: FocusEvent) => {
      if (keep(e.target)) held = e.target
      else if (e.target instanceof Node && root.contains(e.target)) held = null
      reveal(e.target)
    }
    const onDocFocus = (e: FocusEvent) => {
      if (restoring) return
      const t = e.target
      if (!(t instanceof Node) || root.contains(t)) return
      const app = document.getElementById('root')
      if (!app?.contains(t)) return
      const field = held?.isConnected ? held : root.querySelector<HTMLElement>('textarea, input:not([type=date]):not([type=time]):not([type=file]):not([type=checkbox]):not([type=radio])')
      if (!field) return
      restoring = true
      field.focus({ preventScroll: true })
      window.setTimeout(() => { restoring = false }, 350)
    }
    const onInput = (e: Event) => pinCaret(e.target)
    const onFocusOut = (e: FocusEvent) => {
      const t = e.target
      if (!(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) || !root.contains(t)) return
      if (e.relatedTarget instanceof Node && root.contains(e.relatedTarget)) {
        if (t instanceof HTMLInputElement) t.style.textAlign = ''
        return
      }
      requestAnimationFrame(() => {
        if (!root.isConnected || document.activeElement === t || held === t) return
        if (t instanceof HTMLInputElement) t.style.textAlign = ''
      })
    }
    const onAnim = (e: AnimationEvent) => {
      const el = e.target
      if (!(el instanceof HTMLElement) || (el !== root && el !== sheet)) return
      // transform 애니메이션이 남아 있으면 아이폰이 입력 칸 포커스를 바로 놓친다
      if (e.animationName === 'sheet-up' || e.animationName === 'sheet-half' || e.animationName === 'side-in' || e.animationName === 'sheet-pop') el.style.animation = 'none'
    }
    const settleTimer = window.setTimeout(() => {
      if (root.classList.contains('fullscreen')) root.style.animation = 'none'
      if (sheet.classList.contains('sheet')) sheet.style.animation = 'none'
    }, 520)
    fit()
    vv?.addEventListener('resize', onResize)
    vv?.addEventListener('scroll', fit)
    sheet.addEventListener('touchstart', cancelReveal, { passive: true })
    sheet.addEventListener('wheel', cancelReveal, { passive: true })
    root.addEventListener('focusin', onFocusIn)
    root.addEventListener('input', onInput)
    root.addEventListener('focusout', onFocusOut)
    root.addEventListener('animationend', onAnim)
    document.addEventListener('focusin', onDocFocus, true)
    return () => {
      window.clearTimeout(settleTimer)
      vv?.removeEventListener('resize', onResize)
      vv?.removeEventListener('scroll', fit)
      sheet.removeEventListener('touchstart', cancelReveal)
      sheet.removeEventListener('wheel', cancelReveal)
      cancelReveal()
      root.removeEventListener('focusin', onFocusIn)
      root.removeEventListener('input', onInput)
      root.removeEventListener('focusout', onFocusOut)
      root.removeEventListener('animationend', onAnim)
      document.removeEventListener('focusin', onDocFocus, true)
      root.style.top = ''
      root.style.height = ''
      root.style.bottom = ''
      sheet.style.maxHeight = ''
      sheet.style.paddingBottom = ''
      if (lockedHere) {
        delete body.dataset.sheetLock
        body.style.position = prev.position
        body.style.top = prev.top
        body.style.width = prev.width
        body.style.overflow = prev.overflow
        if (appRoot) appRoot.inert = prevInert
        window.scrollTo(0, scrollY)
      }
    }
  }, [])

  // 위쪽(손잡이·제목줄)을 아래로 끌어 닫기
  const onDragStart = (e: React.PointerEvent) => {
    if (page || (e.target as HTMLElement).closest('button')) return
    drag.current = { y: e.clientY, dy: 0, t: performance.now(), v: 0 }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onDragMove = (e: React.PointerEvent) => {
    const d = drag.current, el = sheetRef.current
    if (!d || !el) return
    const dy = e.clientY - d.y, now = performance.now()
    if (now > d.t) d.v = (dy - d.dy) / (now - d.t)
    d.t = now
    d.dy = dy
    el.style.transition = 'none'
    // 위로는 뻑뻑하게
    el.style.transform = `translateY(${dy > 0 ? dy : dy / 6}px)`
  }
  const onDragEnd = () => {
    const d = drag.current, el = sheetRef.current
    drag.current = null
    if (!d || !el) return
    el.style.transition = ''
    const fast = d.v > 0.5
    // 절반 창을 위로 끌면 꽉 차게, 꽉 찬 창을 조금 내리면 닫힘 (아이폰과 같음)
    if (half && !tall && d.dy < -40) { setTall(true); el.style.transform = ''; tick(); return }
    if (half && tall && d.dy > 60 && d.dy < window.innerHeight * 0.5 && !fast) { setTall(false); el.style.transform = ''; return }
    if (d.dy > el.clientHeight * 0.4 || (fast && d.dy > 30)) { onClose(); return }
    el.style.transform = ''
  }

  const head = bare ? null : (
    <div className="sheet-head" onPointerDown={onDragStart} onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragEnd}>
      <div className="left">{push ? <button className="glass-btn round back" onClick={onClose} aria-label="뒤로"><Icon name="back" size={22} /></button> : left ?? <button className="btn" onClick={onClose}>{right ? '취소' : '닫기'}</button>}</div>
      <h2 style={{ opacity: small ? 1 : 0 }}>{title}</h2>
      <div className="right">{push && !pushProp ? null : right}</div>
    </div>
  )
  // 옆으로 넘어온 화면은 왼쪽 가장자리에서 밀어 되돌린다
  const edge = useRef<{ x: number; dx: number; t: number; v: number } | null>(null)
  const edgeProps = !push ? {} : {
    onTouchStart: (e: React.TouchEvent) => { const x = e.touches[0].clientX; edge.current = x < 28 ? { x, dx: 0, t: performance.now(), v: 0 } : null },
    onTouchMove: (e: React.TouchEvent) => {
      const g = edge.current, el = page ? rootRef.current : sheetRef.current
      if (!g || !el) return
      const dx = Math.max(0, e.touches[0].clientX - g.x), now = performance.now()
      if (now > g.t) g.v = (dx - g.dx) / (now - g.t)
      g.t = now; g.dx = dx
      el.style.transition = 'none'; el.style.transform = `translateX(${dx}px)`
    },
    onTouchEnd: () => {
      const g = edge.current, el = page ? rootRef.current : sheetRef.current
      edge.current = null
      if (!g || !el) return
      el.style.transition = ''
      if (g.dx > window.innerWidth * 0.5 || g.v > 0.4) onClose(); else el.style.transform = ''
    },
  }
  const bigTitle = big ? <h1 ref={bigRef} className="sheet-title">{title}</h1> : null
  const guard = shieldOn ? (
    <div className="sheet-shield" onMouseDown={(e) => { e.preventDefault(); e.stopPropagation() }}
      onClick={(e) => { e.preventDefault(); e.stopPropagation() }} />
  ) : null
  if (page) {
    return createPortal(
      <div ref={rootRef} {...edgeProps} className={`fullscreen sheet-root ${push ? 'push' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        {head}
        <div ref={sheetRef} className="sheet-page">{bigTitle}{children}</div>
        {guard}
      </div>,
      document.body,
    )
  }
  // 움직이는(transform) 카드 안에서 열려도 화면 기준으로 뜨게 body에 둔다
  return createPortal(
    <div ref={rootRef} {...edgeProps} className={`sheet-backdrop sheet-root ${push ? 'push' : ''}`}
      onPointerDown={(e) => { backdropDown.current = e.target === e.currentTarget }}
      onPointerUp={(e) => {
        const startedOutside = backdropDown.current
        backdropDown.current = false
        if (!startedOutside || e.target !== e.currentTarget || blockBackdrop.current) return
        onClose()
      }}>
      <div ref={sheetRef} className={`sheet ${half && !tall ? 'half' : ''} ${small ? 'compact' : ''}`} role="dialog" aria-modal="true" aria-label={title} style={wide ? { width: 'min(820px, 100%)' } : undefined}>
        {head}
        {bigTitle}
        {children}
        {guard}
      </div>
    </div>,
    document.body,
  )
}

/** 페이지 안 확인 창 (브라우저 confirm()은 쓸 수 없는 환경이 있어서) */
export function Confirm({ message, action = '삭제', safe, extra, onConfirm, onCancel }: {
  message: string; action?: string; safe?: boolean; onConfirm: () => void; onCancel: () => void
  /** 아래 버튼 하나 더 */
  extra?: { label: string; onPress: () => void }
}) {
  const cancelRef = useRef(onCancel)
  cancelRef.current = onCancel
  useEffect(() => pushOverlay(() => cancelRef.current()), [])
  // 누른 자리 옆의 말풍선 (아이폰과 같음). 밖을 누르면 취소
  const box = useRef<HTMLDivElement>(null)
  const cancelSoon = useRef(false)
  const tap = useRef({ ...lastTap })
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const w = el.offsetWidth, h = el.offsetHeight, { x, y } = tap.current
    const left = Math.min(Math.max(16, x - w / 2), window.innerWidth - w - 16)
    const above = y - h - 28 > 12
    const top = above ? y - h - 28 : Math.min(y + 28, window.innerHeight - h - 16)
    el.style.left = `${left}px`
    el.style.top = `${top}px`
    el.style.transformOrigin = `${x - left}px ${above ? '100%' : '0%'}`
    el.classList.add('placed')
  }, [])
  return createPortal(
    <div className="alert-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) cancelSoon.current = true }}
      onClick={(e) => { if (e.target === e.currentTarget && cancelSoon.current) onCancel() }}>
      <div ref={box} className="alert bubble" role="alertdialog" aria-label={message}>
        <p>{message}</p>
        <div className="actions">
          <button className="btn sr" onClick={onCancel}>취소</button>
          <button className="btn" style={{ color: safe ? 'var(--safelight)' : 'var(--danger)', fontWeight: 600 }} onClick={onConfirm}>{action}</button>
          {extra && <button className="btn" style={{ color: 'var(--safelight)', fontWeight: 500 }} onClick={extra.onPress}>{extra.label}</button>}
        </div>
      </div>
    </div>,
    document.body,
  )
}

let toastTimer: number | undefined
export function useToast() {
  const [msg, setMsg] = useState<string>()
  const [leaving, setLeaving] = useState(false)
  const show = (m: string) => {
    setMsg(m)
    setLeaving(false)
    window.clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => {
      setLeaving(true)
      toastTimer = window.setTimeout(() => setMsg(undefined), 250)
    }, 2400)
  }
  const node = msg ? <div key={msg} className={`toast ${leaving ? 'leaving' : ''}`} role="status">{msg}</div> : null
  return [node, show] as const
}

/** 바로 끝나지 않는 일. 일은 이미 시작됐고, 이 줄은 그동안만 보인다. */
export function WorkBanner() {
  const [on, setOn] = useState(false)
  useEffect(() => subscribeWork(setOn), [])
  if (!on) return null
  return <div className="toast" role="status" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span className="spinner" />불러오는 중…</div>
}

// --- 그림

export function Canister({ film, format = '135', size = 48, className, cover, fill, thumb }: {
  film?: FilmStock; format?: FilmFormat; size?: number; className?: string
  /** 썸네일처럼 칸 너비에 꽉 채운다 (상자 비율 1.6 : 1) */
  cover?: boolean
  /** 부모가 정한 칸을 빈틈 없이 채운다 (롤 카드 썸네일) */
  fill?: boolean
  /** 목록 썸네일 [너비, 높이]: 그 칸을 꽉 채운다 */
  thumb?: [number, number]
}) {
  const font = useSyncExternalStore(onBoxFont, boxFontVersion)
  const url = useMemo(() => (film ? canisterURL(film, format) : undefined), [film, format, font])
  const name = filmDisplayName(film)
  if (url && fill) return <BoxArt url={url} name={name} className={className} style={{ width: '100%', height: '100%' }} />
  if (url && cover) return <BoxArt url={url} name={name} className={className} style={{ width: '100%', aspectRatio: '1.6', borderRadius: 8 }} />
  if (url && thumb) return <BoxArt url={url} name={name} className={className} style={{ width: thumb[0], height: thumb[1], borderRadius: thumb[0] > 70 ? 10 : 6 }} />
  if (!url) return <div style={{ width: size, height: size, display: 'grid', placeItems: 'center', color: 'var(--muted)' }}><Icon name="film" size={size * 0.6} /></div>
  return (
    <span className={className} style={{ width: size, height: size, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
      <BoxArt url={url} name={name} line style={{ width: size, height: size / 1.6, borderRadius: Math.max(1.5, size * 0.045) }} />
    </span>
  )
}

/** 필름 상자 그림: 칸보다 조금 크게 놓고 칸 모양으로 자른다 (화면 배율이 달라도 가장자리에 틈이 안 보인다) */
function BoxArt({ url, name, className, style, line }: { url: string; name?: string; className?: string; style: CSSProperties; line?: boolean }) {
  return <span className={`film-art${line ? ' line' : ''}${className ? ` ${className}` : ''}`} style={style}><img src={url} alt={name} decoding="async" /></span>
}

export function useObjectURL(blob?: Blob) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!blob || blob.size === 0) { setUrl(undefined); return }
    let cancelled = false
    let created: string | undefined
    void blob.arrayBuffer().then((buf) => {
      if (cancelled || !buf.byteLength) return
      created = URL.createObjectURL(new Blob([buf], { type: blob.type || 'image/png' }))
      setUrl(created)
    }).catch(() => { if (!cancelled) setUrl(undefined) })
    return () => {
      cancelled = true
      if (created) URL.revokeObjectURL(created)
    }
  }, [blob])
  return url
}

const BODY_COLOR = '#1C1C1E'

/** 카메라 대표 모습: 기기 파일로 둔 사진 → 기본 3D 모형 정지 이미지. 기본 모형은 항상 검정. */
export function CameraCover({ camera, height = 110, fill }: { camera: Camera; height?: number; fill?: boolean }) {
  const wantPhoto = !!(camera.hasPhoto || camera.photo)
  const photo = useCameraPhoto(camera.id, wantPhoto)
  const baked = modelHash(profileFor(camera.brand, camera.model, camera.style))
  const [model, setModel] = useState(`/models/${baked}.png`)
  useEffect(() => {
    if (wantPhoto) return
    setModel(`/models/${baked}.png`)
  }, [wantPhoto, baked])
  const useDrawnModel = () => {
    const profile = profileFor(camera.brand, camera.model, camera.style)
    try { setModel(snapshot(profile, BODY_COLOR)) } catch { setModel(fallbackSnapshot(profile)) }
  }
  if (wantPhoto && !photo) {
    return <div style={{ height, display: 'grid', placeItems: 'center' }}><div className="spinner" /></div>
  }
  const src = photo ?? model
  // 칸을 꽉 채운 사진은 옮겨도 가장자리에 빈틈이 생기지 않게 확대한 만큼만 옮긴다 (세 앱 같음)
  const scale = camera.photoScale ?? 1
  const room = fill ? Math.max(0, scale - 1) / 2 : Infinity
  const shift = (v = 0) => Math.max(-room, Math.min(room, v)) * 100
  return src
    ? <div style={{ overflow: photo ? 'hidden' : undefined }}>
        <img src={src} alt={`${camera.brand} ${camera.model}`} draggable={false}
          onError={photo ? undefined : useDrawnModel}
          style={{ width: '100%', height, objectFit: photo && fill ? 'cover' : 'contain', display: 'block',
            transform: photo ? `translate(${shift(camera.photoOffsetX)}%, ${shift(camera.photoOffsetY)}%) scale(${scale})` : undefined }} />
      </div>
    : <div style={{ height, display: 'grid', placeItems: 'center' }}><div className="spinner" /></div>
}

export function StatusBadge({ status, lab }: { status: RollStatus; lab?: string }) {
  return <span className={`status ${status}`}>{status === 'atLab' && lab === SELF_DEV ? SELF_DEV : statusName[status]}</span>
}

export function Progress({ done, total }: { done: number; total: number }) {
  return <div className="progress" role="progressbar" aria-valuenow={done} aria-valuemax={total}><i style={{ width: `${(done / Math.max(total, 1)) * 100}%` }} /></div>
}

/** 아이폰 메뉴 모양의 고르기 메뉴: 칸마다 하나씩 고르고 칸 사이에 선, 고른 것에 체크 (정렬·그룹·통계 기간) */
export interface PickSection { value: string; options: [string, string][]; onPick: (v: string) => void }
export function PickMenu({ label, trigger, sections, className, align = 'left' }: {
  label: string; trigger: ReactNode; sections: PickSection[]; className?: string; align?: 'left' | 'right'
}) {
  const [at, setAt] = useState<{ x: number; y: number; right: number }>()
  const btn = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!at) return
    const close = (e: Event) => { if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setAt(undefined) }
    const away = () => setAt(undefined)
    document.addEventListener('pointerdown', close)
    window.addEventListener('scroll', away)
    return () => { document.removeEventListener('pointerdown', close); window.removeEventListener('scroll', away) }
  }, [at])
  const toggle = () => {
    if (at) { setAt(undefined); return }
    const r = btn.current!.getBoundingClientRect()
    setAt({ x: r.left, y: r.top, right: window.innerWidth - r.right })
  }
  return (
    <>
      <button ref={btn} type="button" className={className} aria-label={label} aria-expanded={!!at} onClick={toggle}>{trigger}</button>
      {at && createPortal(
        // 칩 줄처럼 잘리는 곳 밖으로: 화면 맨 위층에 띄운다
        <div ref={menu} className="menu pick-menu" role="menu"
          style={{ position: 'fixed', top: at.y, ...(align === 'left' ? { left: Math.max(8, at.x), right: 'auto', transformOrigin: 'top left' } : { right: Math.max(8, at.right), left: 'auto' }), zIndex: 200 }}>
          {sections.map((sec, i) => (
            <div key={i} className={i ? 'pick-section' : undefined}>
              {sec.options.map(([v, name]) => (
                <button key={v} type="button" role="menuitemradio" aria-checked={v === sec.value} className="row"
                  onClick={() => { setAt(undefined); sec.onPick(v) }}>
                  <span className="pick-check">{v === sec.value ? <Icon name="check" size={18} /> : null}</span>
                  <span className="grow">{name}</span>
                </button>
              ))}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  )
}

// --- 표시용 도우미

const pad = (n: number) => String(n).padStart(2, '0')
export const fmtDay = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}` }
export const fmtMonthDay = (ms: number) => { const d = new Date(ms); return `${pad(d.getMonth() + 1)}.${pad(d.getDate())}` }
export const fmtDayTime = (ms: number) => { const d = new Date(ms); return `${fmtDay(ms)} ${pad(d.getHours())}:${pad(d.getMinutes())}` }
export const toInputDate = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
export const toInputDateTime = (ms: number) => `${toInputDate(ms)}T${pad(new Date(ms).getHours())}:${pad(new Date(ms).getMinutes())}`

/** 카메라 이름. 장비를 지운 뒤에는 롤에 적어 둔 이름을 쓴다. 아직 읽는 중이면 빈 칸. */
export const cameraName = (camera: Camera | undefined, roll: Roll) => {
  if (camera) return `${camera.brand} ${camera.model}`
  const recorded = [roll.cameraBrand, roll.cameraModel].filter(Boolean).join(' ')
  if (recorded) return recorded
  return roll.cameraId ? '\u00a0' : '카메라 알 수 없음'
}

export const rollCameraFormat = (camera: Camera | undefined, roll: Roll): FilmFormat =>
  camera?.format ?? roll.cameraFormat ?? '135'

export const rollFilm = (r: Roll) => filmById(r.filmId)
export const rollFilmName = (r: Roll) => filmById(r.filmId) ? filmDisplayName(filmById(r.filmId)) : '필름 알 수 없음'
/** 롤 이름: 붙인 제목, 없으면 필름 이름 */
export const rollName = (r: Roll) => r.title?.trim() || rollFilmName(r)
export const dateUnknown = (r: Roll) => r.isArchive && r.days.length === 0
export const sortedDays = (r: Roll) => [...r.days].sort((a, b) => a.startedAt - b.startedAt)
export const sortedLocations = (r: Roll) => [...r.locations].sort((a, b) => a.startFrame - b.startFrame)
export const rollStart = (r: Roll) => sortedDays(r)[0]?.startedAt ?? r.loadedAt

export function dateRangeText(r: Roll) {
  if (dateUnknown(r)) return '날짜 알 수 없음'
  const days = sortedDays(r).map((d) => d.startedAt)
  if (!days.length) return fmtDay(r.loadedAt)
  const first = days[0], last = days.at(-1)!
  if (new Date(first).toDateString() === new Date(last).toDateString()) return fmtDay(first)
  const sameYear = new Date(first).getFullYear() === new Date(last).getFullYear()
  return `${fmtDay(first)} – ${sameYear ? fmtMonthDay(last) : fmtDay(last)}`
}

/** 내려받을 때 이름: "2026.09.28 HP5 Plus · X-700" */
export function rollTitle(r: Roll, camera?: Camera) {
  const date = dateUnknown(r) ? '날짜 미상' : fmtDay(rollStart(r))
  return `${date} ${filmById(r.filmId)?.name ?? '필름 미상'} · ${camera?.model || r.cameraModel || '카메라 미상'}`
}

export const bytesText = (b?: number) => {
  if (!b) return undefined
  if (b > 1e9) return `${(b / 1e9).toFixed(1)}GB`
  if (b > 1e6) return `${(b / 1e6).toFixed(1)}MB`
  return `${Math.round(b / 1e3)}KB`
}
export const resolutionText = (w?: number, h?: number) =>
  w && h ? `${w} × ${h} · ${((w * h) / 1e6).toFixed(1)}MP` : undefined
