import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { BackupNudge } from '../ui/BackupNudge'
import { db, kept } from '../db'
import { useNav } from '../App'
import type { Camera, Roll } from '../core/types'
import { filmById } from '../core/films'
import { CameraCover, Canister, GlassGroup, Icon, PageHeader, rollFilmName } from '../ui/common'
import { CameraEdit } from './CameraEdit'
import { GearAdd, GearBoard, type GearKind } from './Gear'
import { usePhotoIsCutout } from '../photoStore'
import { GroupMenu, TagFilter, TagLine, migrateAccessories, tagSections, FilmLotMenu } from '../ui/gearExtras'
import { cameraGroups, cameraKey, groupSections, type GearGroup, filmStockGroupOf, type FilmLotSort } from '../core/gearGroup'
import { Settings } from './Settings'
import { getPref, setPref } from '../platform'
import { cameraPhotoURL } from '../photoStore'
import { seedExample } from '../seed'
import { searchMatch } from '../core/searchAlias'

/** "3개월 전 교체" (아이폰과 같은 말) */
export function batteryAge(at?: number) {
  if (!at) return '기록 없음'
  const days = Math.floor((Date.now() - at) / 86400000)
  const t = days < 1 ? '오늘' : days < 7 ? `${days}일 전` : days < 30 ? `${Math.floor(days / 7)}주 전` : days < 365 ? `${Math.floor(days / 30)}개월 전` : `${Math.floor(days / 365)}년 전`
  return `${t} 교체`
}

export const batteryDue = (c: Camera) =>
  !!c.batteryAt && !(c.battery ?? '').startsWith('필요 없음') && Date.now() - c.batteryAt > 365 * 864e5

/** 끄는 중인 카드 (화면에 떠서 손가락을 따라다니는 복사본의 위치) */
interface Drag {
  id: string
  x: number // 손가락 위치
  y: number
  offX: number // 카드 왼쪽 위에서 손가락까지
  offY: number
  w: number
  h: number
}

export function Library() {
  const nav = useNav()
  const cameras = useLiveQuery(() => db.cameras.orderBy('sortOrder').filter((c) => !c.deletedAt && !c.soldAt).toArray(), [])
  // 판 카메라: 목록 맨 아래 따로 (순서 바꾸기·필름 장착에서 빠진다, 아이폰과 같음)
  const soldCameras = useLiveQuery(async () => (await db.cameras.filter((c) => !c.deletedAt && !!c.soldAt).toArray())
    .sort((a, b) => (b.soldAt ?? 0) - (a.soldAt ?? 0)), []) ?? []
  const rolls = useLiveQuery(async () => (await db.rolls.where('status').equals('loaded').toArray()).filter(kept), []) ?? []
  const [adding, setAdding] = useState(false)
  const [gear, setGear] = useState<GearKind | 'camera'>('camera')
  const [gearAdd, setGearAdd] = useState(false)
  const [tag, setTag] = useState<string>()
  const [search, setSearch] = useState('')
  const [grouped, setGrouped] = useState(getPref('gearGrouped', '' as string) === '1')
  // 카메라·필름 재고 묶어 보기 (브랜드·유형·ISO…). 카메라는 예전 '태그별로 묶기'를 이어받는다 (아이폰과 같음)
  const [cameraGroup, setCameraGroup] = useState<GearGroup>(() => (getPref('gearGroupCamera', '' as string) as GearGroup) || (grouped ? 'tag' : 'none'))
  // 필름 재고: 늘 묶어서 (예전 '묶지 않기'는 브랜드로), 정렬은 알파벳·재고량·자주 사용 + 오름/내림
  const [filmGroup, setFilmGroup] = useState<GearGroup>(() => filmStockGroupOf(getPref('gearGroupFilm', 'brand' as string)))
  const [filmSort, setFilmSort] = useState<FilmLotSort>(() => (getPref('filmLotSort', 'name' as string) as FilmLotSort))
  const [filmSortDesc, setFilmSortDesc] = useState(() => getPref('filmLotSortDesc', '' as string) === '1')
  const query = search.trim().toLowerCase()
  useEffect(() => { void migrateAccessories() }, [])
  const lensTags = useLiveQuery(async () => (await db.lenses.toArray()).flatMap((x) => x.tags ?? []), []) ?? []
  const filterTags = useLiveQuery(async () => (await db.filters.toArray()).flatMap((x) => x.tags ?? []), []) ?? []
  // 탭 이름 옆 개수: 카메라·렌즈·액세서리는 몇 개, 필름은 재고 몇 롤 (아이폰과 같음)
  const tabCounts = useLiveQuery(async () => ({
    lens: await db.lenses.filter((l) => !l.soldAt).count(), filter: await db.filters.count(),
    film: (await db.filmLots.toArray()).reduce((n, l) => n + Math.max(0, l.count ?? 0), 0),
  }), []) ?? { lens: 0, filter: 0, film: 0 }
  const tabCount = (id: 'camera' | 'lens' | 'filter' | 'film') => id === 'camera' ? (cameras ?? []).length : tabCounts[id]
  const [settings, setSettings] = useState<boolean | 'backup'>(false)
  const [layout, setLayout] = useState<string>(getPref('libraryLayout', 'grid'))
  // 순서 편집 중: 카드가 흔들리고, 눌러도 들어가지 않는다. 화면 배치는 그대로 둔다(끄는 카드가 어긋나지 않게).
  const [editing, setEditing] = useState(false)
  const [order, setOrder] = useState<string[]>([])
  const orderRef = useRef<string[]>([])
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const pointerRef = useRef<{ x: number; y: number } | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const slots = useRef(new Map<string, DOMRect>())
  // 격자 칸의 실제 자리. 카드가 움직이는 중에도 이 좌표로만 자리를 고른다.
  const slotRects = useRef<DOMRect[]>([])
  const slotScroll = useRef(0)
  const signature = (cameras ?? []).map((c) => c.id).join('|')

  // 저장된 순서가 바뀌면 따라간다 (끄는 중에는 건드리지 않음)
  useEffect(() => {
    if (dragRef.current) return
    const next = signature ? signature.split('|') : []
    orderRef.current = next
    setOrder(next)
  }, [signature])

  const loadedFor = (c: Camera) => rolls.find((r) => r.cameraId === c.id)
  const empty = (cameras ?? []).filter((c) => !loadedFor(c) && !c.digital).length
  const byId = new Map((cameras ?? []).map((c) => [c.id, c]))
  const shown = (order.length ? order : (cameras ?? []).map((c) => c.id))
    .map((id) => byId.get(id))
    .filter((c): c is Camera => !!c)
    .filter((c) => editing || !tag || (c.tags ?? []).includes(tag))
    .filter((c) => editing || !query || searchMatch(query, [c.brand, c.model, c.nickname, c.mount, c.fixedLens, ...(c.tags ?? [])]))

  const toggleLayout = () => {
    const next = layout === 'grid' ? 'list' : 'grid'
    setLayout(next)
    setPref('libraryLayout', next)
  }

  // 순서가 바뀌면 다른 카드들이 새 자리로 미끄러진다 (끄는 카드는 제외)
  useLayoutEffect(() => {
    const nodes = containerRef.current?.querySelectorAll<HTMLElement>('[data-reorder]') ?? []
    const next = new Map<string, DOMRect>()
    const rects: DOMRect[] = []
    nodes.forEach((node) => {
      const id = node.dataset.reorder!
      node.getAnimations().forEach((anim) => anim.cancel())
      const box = node.getBoundingClientRect()
      rects.push(box)
      const prev = slots.current.get(id)
      if (prev && id !== dragRef.current?.id && (Math.abs(prev.left - box.left) > 1 || Math.abs(prev.top - box.top) > 1)) {
        node.animate(
          [{ transform: `translate(${prev.left - box.left}px, ${prev.top - box.top}px)` }, { transform: 'none' }],
          { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' },
        )
      }
      next.set(id, box)
    })
    slots.current = next
    if (dragRef.current) {
      slotRects.current = rects
      slotScroll.current = window.scrollY
    }
  }, [order.join('|'), layout])

  const beginDrag = (id: string, node: HTMLElement, x: number, y: number) => {
    const nodes = [...(containerRef.current?.querySelectorAll<HTMLElement>('[data-reorder]') ?? [])]
    slotRects.current = nodes.map((item) => item.getBoundingClientRect())
    slotScroll.current = window.scrollY
    pointerRef.current = { x, y }
    const r = node.getBoundingClientRect()
    const d: Drag = { id, x, y, offX: x - r.left, offY: y - r.top, w: r.width, h: r.height }
    dragRef.current = d
    setDrag(d)
    navigator.vibrate?.(12)
  }

  // 끄는 동안: 떠 있는 카드만 손가락을 따라가고, 칸 좌표는 드래그가 시작될 때의 격자를 쓴다.
  useEffect(() => {
    if (!drag) return
    let pointer: { x: number; y: number } | null = null
    let scrollDir = 0
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      if (scrollDir) window.scrollBy(0, scrollDir * 8)
      const cur = dragRef.current
      if (!cur || !pointer) return
      const el = ghostRef.current
      if (el) {
        el.style.left = `${pointer.x - cur.offX}px`
        el.style.top = `${pointer.y - cur.offY}px`
      }
      const rects = slotRects.current
      if (!rects.length) return
      const dy = window.scrollY - slotScroll.current
      const cx = pointer.x - cur.offX + cur.w / 2
      const cy = pointer.y - cur.offY + cur.h / 2
      let best = 0
      let bestDist = Infinity
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i]
        const dist = Math.hypot(cx - (r.left + r.width / 2), cy - (r.top - dy + r.height / 2))
        if (dist < bestDist) { bestDist = dist; best = i }
      }
      const list = orderRef.current
      const from = list.indexOf(cur.id)
      if (from < 0 || best === from) return
      const here = rects[from]
      const hereDist = Math.hypot(cx - (here.left + here.width / 2), cy - (here.top - dy + here.height / 2))
      // 칸 가운데를 분명히 지나갔을 때만 옮긴다. 경계에서 왕복하지 않게.
      if (bestDist + 36 > hereDist) return
      const next = list.slice()
      next.splice(from, 1)
      next.splice(best, 0, cur.id)
      orderRef.current = next
      setOrder(next)
      navigator.vibrate?.(4)
    }
    raf = requestAnimationFrame(tick)
    const onMove = (e: PointerEvent) => {
      pointer = { x: e.clientX, y: e.clientY }
      pointerRef.current = pointer
      scrollDir = e.clientY < 90 ? -1 : e.clientY > window.innerHeight - 130 ? 1 : 0
      e.preventDefault()
    }
    const onUp = async () => {
      cancelAnimationFrame(raf)
      scrollDir = 0
      const ordered = orderRef.current.slice()
      dragRef.current = null
      pointerRef.current = null
      setDrag(null)
      // 손을 뗄 때 생기는 클릭이 카드 안 버튼으로 가지 않게
      const swallow = (ev: Event) => { ev.preventDefault(); ev.stopPropagation() }
      window.addEventListener('click', swallow, true)
      window.setTimeout(() => window.removeEventListener('click', swallow, true), 350)
      // 순서를 기록하기 전에 사진을 파일로 복사해 둔다. 순서 저장이 사진을 지우지 않게.
      await Promise.all(ordered.map((id) => cameraPhotoURL(id)))
      await db.transaction('rw', db.cameras, async () => {
        await Promise.all(ordered.map((id, index) => (byId.get(id)?.sortOrder !== index ? db.cameras.update(id, { sortOrder: index }) : undefined)))
      })
    }
    const blockScroll = (e: TouchEvent) => e.preventDefault()
    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    window.addEventListener('touchmove', blockScroll, { passive: false })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('touchmove', blockScroll)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!drag])

  // 순서가 바뀌며 다시 그려져도, 떠 있는 카드는 손가락 자리에 그대로 둔다.
  useLayoutEffect(() => {
    const cur = dragRef.current
    const el = ghostRef.current
    if (!cur || !el) return
    const x = pointerRef.current?.x ?? cur.x
    const y = pointerRef.current?.y ?? cur.y
    el.style.left = `${x - cur.offX}px`
    el.style.top = `${y - cur.offY}px`
  })

  const enterEdit = () => {
    if (editing) return
    setEditing(true)
    nav.toast('끌어서 순서를 바꾸세요')
  }

  const dragged = drag ? byId.get(drag.id) : undefined
  const item = (c: Camera) => (
    <ReorderItem key={c.id} id={c.id} editing={editing} placeholder={drag?.id === c.id}
      onLongPress={enterEdit} onStart={beginDrag}>
      {layout === 'grid' ? <CameraCard camera={c} roll={loadedFor(c)} /> : <CameraRow camera={c} roll={loadedFor(c)} />}
    </ReorderItem>
  )

  return (
    <>
      <PageHeader title="내 장비"
        left={editing ? undefined : <button className="glass-btn round" onClick={() => setSettings(true)} aria-label="설정"><Icon name="gear" /></button>}
        actions={editing
          ? <button className="glass-btn prominent" onClick={() => setEditing(false)}>완료</button>
          : (
            <GlassGroup>
              <button onClick={toggleLayout} aria-label={layout === 'grid' ? '목록으로 보기' : '그리드로 보기'}>
                <Icon name={layout === 'grid' ? 'list' : 'grid'} />
              </button>
              <button onClick={() => gear === 'camera' ? setAdding(true) : setGearAdd(true)} aria-label={gear === 'camera' ? '카메라 추가' : `${gear === 'lens' ? '렌즈' : gear === 'filter' ? '액세서리' : '필름'} 추가`}><Icon name="plus" /></button>
            </GlassGroup>
          )} />

      {!editing && <BackupNudge onBackup={() => setSettings('backup')} />}
      {!editing && (
        <div className="segmented slide gear-seg" role="tablist" aria-label="장비" style={{ '--i': ['camera', 'lens', 'filter', 'film'].indexOf(gear), '--n': 4 } as React.CSSProperties}>
          {([['camera', '카메라'], ['lens', '렌즈'], ['filter', '액세서리'], ['film', '필름']] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={gear === id} className={gear === id ? 'on' : ''} onClick={() => { setGear(id); setTag(undefined); setSearch('') }}>{label} {tabCount(id)}</button>
          ))}
        </div>
      )}
      {!editing && (
        <div className="gear-tools">
          <label className="search">
            <Icon name="search" size={18} />
            <input type="search" placeholder={`${({ camera: '카메라', lens: '렌즈', filter: '액세서리', film: '필름' } as const)[gear]} 검색`} value={search}
              onChange={(e) => setSearch(e.target.value)} aria-label="장비 검색" />
          </label>
          {gear === 'camera' && <GroupMenu value={cameraGroup} options={cameraGroups} onChange={(g) => { setCameraGroup(g); setPref('gearGroupCamera', g) }} />}
          {gear === 'film' && <FilmLotMenu group={filmGroup} sort={filmSort} desc={filmSortDesc}
            onGroup={(g) => { setFilmGroup(g); setPref('gearGroupFilm', g) }} onSort={(v) => { setFilmSort(v); setPref('filmLotSort', v) }}
            onDesc={(d) => { setFilmSortDesc(d); setPref('filmLotSortDesc', d ? '1' : '') }} />}
          {(gear === 'lens' || gear === 'filter') && (
            <button type="button" className={`icon-toggle ${grouped ? 'on' : ''}`} aria-pressed={grouped} aria-label="태그별로 묶기" title="태그별로 묶기"
              onClick={() => { setGrouped(!grouped); setPref('gearGrouped', grouped ? '' : '1') }}>
              <Icon name="group" size={20} />
            </button>
          )}
        </div>
      )}
      {!editing && gear !== 'film' && (
        <TagFilter tags={gear === 'camera' ? (cameras ?? []).flatMap((c) => c.tags ?? []) : gear === 'lens' ? lensTags : filterTags} value={tag} onChange={setTag} />
      )}

      {gear !== 'camera' && !editing && <GearBoard kind={gear} layout={layout} tag={tag} search={search} grouped={grouped} filmGroup={filmGroup} filmSort={filmSort} filmSortDesc={filmSortDesc} />}

      {gear === 'camera' && cameras && cameras.length === 0 && soldCameras.length === 0 && (
        <div className="empty">
          <Icon name="camera" size={40} />
          <b>카메라가 없어요</b>
          <span>가진 카메라를 등록해 보세요.</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn primary" onClick={() => setAdding(true)}>카메라 추가</button>
            <button className="btn soft" onClick={async () => { await seedExample(); nav.toast('예시 카메라와 롤을 넣었어요') }}>예시로 둘러보기</button>
          </div>
        </div>
      )}

      {gear === 'camera' && cameras && cameras.length > 0 && (
        <div style={{ display: 'grid', gap: 18 }}>
          <button className={`banner ${editing ? 'dimmed' : ''}`} onClick={() => nav.loadFilm()} tabIndex={editing ? -1 : 0}>
            {/* 글씨 없는 필름통 그림 (세 앱 같은 그림) */}
            <img src="/plain-canister.png" width={52} height={52} alt="" />
            <div style={{ flex: 1 }}>
              <b>필름 장착하기</b>
              <span>{empty > 0 ? `빈 카메라 ${empty}대` : '모든 카메라에 필름이 들어 있어요'}</span>
            </div>
            <Icon name="right" />
          </button>

          {shown.length === 0 && <div className="empty"><b>맞는 카메라가 없어요</b></div>}
          {cameraGroup !== 'none' && !editing
            ? (cameraGroup === 'tag' ? tagSections(shown, true) : groupSections(shown, (c) => cameraKey(c, cameraGroup))).map((sec) => (
              <div key={sec.title}>
                <h3 className="group-title">{sec.title} · {sec.items.length}</h3>
                <div className={layout === 'grid' ? 'grid' : 'group'}>
                  {sec.items.map((c) => layout === 'grid'
                    ? <div key={c.id} className="reorder-item"><div className="reorder-inner"><CameraCard camera={c} roll={loadedFor(c)} /></div></div>
                    : <CameraRow key={c.id} camera={c} roll={loadedFor(c)} />)}
                </div>
              </div>
            ))
            : (
              <div ref={containerRef} className={`${layout === 'grid' ? 'grid' : 'group'} ${editing ? 'editing' : ''}`}>
                {shown.map(item)}
              </div>
            )}
        </div>
      )}
      {gear === 'camera' && !editing && soldCameras.length > 0 && (
        <div className="sold-gear">
          <h3 className="group-title">판 장비 · {soldCameras.length}</h3>
          <div className="group">{soldCameras.map((c) => <CameraRow key={c.id} camera={c} />)}</div>
        </div>
      )}

      {drag && dragged && createPortal(
        <div ref={ghostRef} className={`reorder-ghost ${layout === 'grid' ? '' : 'row-ghost'}`}
          style={{ left: drag.x - drag.offX, top: drag.y - drag.offY, width: drag.w, height: drag.h }}>
          {layout === 'grid' ? <CameraCard camera={dragged} roll={loadedFor(dragged)} /> : <CameraRow camera={dragged} roll={loadedFor(dragged)} />}
        </div>,
        document.body,
      )}

      {adding && <CameraEdit onClose={() => setAdding(false)} />}
      {gearAdd && gear !== 'camera' && <GearAdd kind={gear} onClose={() => setGearAdd(false)} />}
      {settings && <Settings openBackup={settings === 'backup'} onClose={() => setSettings(false)} />}
    </>
  )
}

/**
 * 카드 하나. 평소엔 길게(0.45초) 누르면 편집 모드로 들어가며 바로 끌기 시작하고,
 * 편집 중엔 살짝만 움직여도 끈다. 편집 중엔 안쪽 버튼이 눌리지 않는다.
 */
function ReorderItem({ id, editing, placeholder, onLongPress, onStart, children }: {
  id: string; editing: boolean; placeholder: boolean
  onLongPress: () => void
  onStart: (id: string, node: HTMLElement, x: number, y: number) => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 || !ref.current) return
    const node = ref.current
    const sx = e.clientX, sy = e.clientY
    let x = sx, y = sy
    let started = false
    let timer = 0
    const cleanup = () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', cleanup)
      window.removeEventListener('pointercancel', cleanup)
    }
    const start = () => {
      if (started) return
      started = true
      cleanup()
      onStart(id, node, x, y)
    }
    const move = (ev: PointerEvent) => {
      x = ev.clientX; y = ev.clientY
      const dist = Math.hypot(x - sx, y - sy)
      if (editing) { if (dist > 4) start() }
      else if (dist > 10) cleanup() // 길게 누르기 전에 움직이면 스크롤
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', cleanup)
    window.addEventListener('pointercancel', cleanup)
    if (!editing) timer = window.setTimeout(() => { onLongPress(); start() }, 450)
  }

  return (
    <div ref={ref} data-reorder={id} onPointerDown={down} onContextMenu={(e) => e.preventDefault()}
      onClickCapture={(e) => { if (editing) { e.preventDefault(); e.stopPropagation() } }}
      className={`reorder-item ${editing ? 'wiggle' : ''} ${placeholder ? 'placeholder' : ''}`}>
      <div className="reorder-inner" style={editing ? { pointerEvents: 'none' } : undefined}>{children}</div>
    </div>
  )
}

/** 필름 칸 대신 보여 주는 글자: 판 장비 / 디지털 (아이폰 cameraStateText와 같음) */
function cameraState(camera: Camera, roll?: Roll): string | undefined {
  if (camera.soldAt) { const d = new Date(camera.soldAt); return `판매 ${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}` }
  if (camera.digital && !roll) return '디지털'
  return undefined
}

function CameraCard({ camera, roll }: { camera: Camera; roll?: Roll }) {
  const nav = useNav()
  const open = () => nav.push({ type: 'camera', id: camera.id })
  // 그냥 사진(배경 안 지운 사진)이면 카드 위쪽·양옆을 꽉 채운다
  const bleed = usePhotoIsCutout(camera.id, !!camera.hasPhoto) === false
  return (
    <div className="card">
      <div className={`cover ${bleed ? 'bleed' : ''}`} onClick={open}>{bleed ? <CameraCover camera={camera} height={136} fill /> : <CameraCover camera={camera} />}</div>
      <div className="name" onClick={open}>
        {/* 브랜드는 이름 위에 작게 (필름·렌즈와 같은 방식, 아이폰과 같음) */}
        <small className="lot-brand">{camera.brand || '\u00a0'}{batteryDue(camera) && <> <span className="battery-due">배터리 교체</span></>}</small>
        <b className="truncate">{camera.model}</b>
        <TagLine tags={camera.tags} />
      </div>
      <hr />
      {cameraState(camera) ? <div className="state-line">{cameraState(camera)}</div> : roll ? (
        <button className="film-line" onClick={() => nav.push({ type: 'roll', id: roll.id })}>
          <Canister film={filmById(roll.filmId)} size={30} />
          <span className="truncate">{rollFilmName(roll)}</span>
        </button>
      ) : (
        <button className="load-btn" onClick={() => nav.loadFilm(camera.id)}><Icon name="plus" size={18} /> 필름 장착</button>
      )}
    </div>
  )
}

function CameraRow({ camera, roll }: { camera: Camera; roll?: Roll }) {
  const nav = useNav()
  const bleed = usePhotoIsCutout(camera.id, !!camera.hasPhoto) === false
  return (
    <div className="row" style={{ cursor: 'default' }}>
      <button className="row" style={{ padding: 0, minHeight: 0 }} onClick={() => nav.push({ type: 'camera', id: camera.id })}>
        <div style={{ width: 68, borderRadius: 8, overflow: 'hidden', flexShrink: 0 }}><CameraCover camera={camera} height={52} fill={bleed} /></div>
        <div className="grow">
          {camera.brand && <small className="lot-brand">{camera.brand}</small>}
          <b className="truncate" style={{ display: 'block', fontWeight: 600 }}>{camera.model || camera.brand}</b>
          <span className="sub truncate" style={roll ? { color: 'var(--safelight)' } : undefined}>
            {cameraState(camera) ?? (roll ? rollFilmName(roll) : '비어 있음')}{batteryDue(camera) && <span className="battery-due"> · 배터리 교체</span>}
          </span>
          <TagLine tags={camera.tags} />
        </div>
      </button>
      {cameraState(camera) ? null : roll
        ? <Canister film={filmById(roll.filmId)} thumb={[56, 35]} />
        : <button className="btn soft small" onClick={() => nav.loadFilm(camera.id)}>필름 장착</button>}
    </div>
  )
}
