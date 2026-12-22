// 웹 pages/Library.tsx
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BackupNudge } from '../BackupNudge'
import { Animated, Easing, Image, LayoutAnimation, Pressable, Vibration, View, useWindowDimensions, type LayoutRectangle } from 'react-native'
import { Text } from '../text'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { db, kept } from '../data'
import { getPref, setPref, useLiveQuery } from '../store'
import { useNav } from '../App'
import type { Camera, Roll } from '../core/types'
import { filmById } from '../core/films'
import { rollFilmName } from '../core/display'
import { Btn, CameraCover, Canister, Empty, EmptyText, SearchBox, Segmented } from '../kit'
import { Icon } from '../icons'
import { GlassBtn, GlassGroup, Page } from '../page'
import { useTheme } from '../theme'
import { seedExample } from '../seed'
import { CameraEdit } from './CameraEdit'
import { GearAdd, GearBoard, type GearKind } from './Gear'
import { usePhotoIsCutout } from '../files'
import { FilmLotMenu, GroupMenu, GroupTitle, TagFilter, TagLine, migrateAccessories, tagSections } from '../gearExtras'
import { cameraGroups, cameraKey, groupSections, type GearGroup, filmStockGroupOf, type FilmLotSort } from '../core/gearGroup'
import { Settings } from './Settings'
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

interface Drag { id: string; slot: LayoutRectangle; dx: number; dy: number }

export function Library() {
  const c = useTheme()
  const nav = useNav()
  const cameras = useLiveQuery(() => db.cameras.orderBy('sortOrder').filter((x) => !x.deletedAt && !x.soldAt).toArray(), [])
  // 판 카메라: 목록 맨 아래 따로 (순서 바꾸기·필름 장착에서 빠진다, 아이폰·웹과 같음)
  const soldCameras = useLiveQuery(() => (db.cameras.filter((x) => !x.deletedAt && !!x.soldAt).toArraySync())
    .sort((a, b) => (b.soldAt ?? 0) - (a.soldAt ?? 0)), []) ?? []
  const rolls = useLiveQuery(() => (db.rolls.where('status').equals('loaded').toArraySync()).filter(kept), []) ?? []
  const [adding, setAdding] = useState(false)
  const [gear, setGear] = useState<GearKind | 'camera'>('camera')
  const [tag, setTag] = useState<string>()
  const [search, setSearch] = useState('')
  const [grouped, setGrouped] = useState(getPref('gearGrouped', '' as string) === '1')
  // 묶어 보기 (웹과 같음): 카메라는 태그·브랜드·유형, 필름 재고는 브랜드·ISO·흑백/컬러·35mm/120
  const [cameraGroup, setCameraGroup] = useState<GearGroup>(() => (getPref('gearGroupCamera', '' as string) as GearGroup) || (grouped ? 'tag' : 'none'))
  // 필름 재고: 늘 묶어서 (예전 '묶지 않기'는 브랜드로), 정렬은 알파벳·재고량·자주 사용 + 오름/내림 (웹과 같음)
  const [filmGroup, setFilmGroup] = useState<GearGroup>(() => filmStockGroupOf(getPref('gearGroupFilm', 'brand' as string)))
  const [filmSort, setFilmSort] = useState<FilmLotSort>(() => (getPref('filmLotSort', 'name' as string) as FilmLotSort))
  const [filmSortDesc, setFilmSortDesc] = useState(() => getPref('filmLotSortDesc', '' as string) === '1')
  const query = search.trim().toLowerCase()
  useEffect(() => { void migrateAccessories() }, [])
  const lensTags = useLiveQuery(() => (db.lenses.toArraySync()).flatMap((x) => x.tags ?? []), []) ?? []
  const filterTags = useLiveQuery(() => (db.filters.toArraySync()).flatMap((x) => x.tags ?? []), []) ?? []
  // 탭 이름 옆 개수: 카메라·렌즈·액세서리는 몇 개, 필름은 재고 몇 롤 (아이폰·웹과 같음)
  const tabCounts = useLiveQuery(() => ({
    lens: (db.lenses.toArraySync()).filter((l) => !l.soldAt).length, filter: (db.filters.toArraySync()).length,
    film: (db.filmLots.toArraySync()).reduce((n, l) => n + Math.max(0, l.count ?? 0), 0),
  }), []) ?? { lens: 0, filter: 0, film: 0 }
  const [gearAdd, setGearAdd] = useState(false)
  const [settings, setSettings] = useState<boolean | 'backup'>(false)
  const [layout, setLayout] = useState<string>(getPref('libraryLayout', 'grid'))
  // 순서 편집 중: 카드가 흔들리고, 눌러도 들어가지 않는다.
  const [editing, setEditing] = useState(false)
  const [order, setOrder] = useState<string[]>([])
  const orderRef = useRef<string[]>([])
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const slotsAtStart = useRef<LayoutRectangle[]>([])
  const layouts = useRef(new Map<string, LayoutRectangle>())
  // 재기 전에도 칸 너비를 알아야 카드가 들쭉날쭉하게 나왔다가 바뀌지 않는다 (양옆 여백 16)
  const [width, setWidth] = useState(useWindowDimensions().width - 32)
  const signature = (cameras ?? []).map((x) => x.id).join('|')

  // 저장된 순서가 바뀌면 따라간다 (끄는 중에는 건드리지 않음)
  useEffect(() => {
    if (dragRef.current) return
    const next = signature ? signature.split('|') : []
    orderRef.current = next
    setOrder(next)
  }, [signature])

  const loadedFor = (x: Camera) => rolls.find((r) => r.cameraId === x.id)
  const empty = (cameras ?? []).filter((x) => !loadedFor(x) && !x.digital).length
  const byId = new Map((cameras ?? []).map((x) => [x.id, x]))
  const shown = (order.length ? order : (cameras ?? []).map((x) => x.id))
    .map((id) => byId.get(id))
    .filter((x): x is Camera => !!x)
    .filter((x) => editing || !tag || (x.tags ?? []).includes(tag))
    .filter((x) => editing || !query || searchMatch(query, [x.brand, x.model, x.nickname, x.mount, x.fixedLens, ...(x.tags ?? [])]))

  const toggleLayout = () => {
    const next = layout === 'grid' ? 'list' : 'grid'
    setLayout(next)
    setPref('libraryLayout', next)
  }

  const enterEdit = () => {
    if (editing) return
    setEditing(true)
    nav.toast('끌어서 순서를 바꾸세요')
  }

  const beginDrag = (id: string) => {
    const slot = layouts.current.get(id)
    if (!slot) return
    slotsAtStart.current = orderRef.current.map((x) => layouts.current.get(x)!).filter(Boolean)
    const d = { id, slot, dx: 0, dy: 0 }
    dragRef.current = d
    setDrag(d)
    Vibration.vibrate(12)
  }
  const moveDrag = (dx: number, dy: number) => {
    const cur = dragRef.current
    if (!cur) return
    const d = { ...cur, dx, dy }
    dragRef.current = d
    setDrag(d)
    const rects = slotsAtStart.current
    const cx = cur.slot.x + dx + cur.slot.width / 2
    const cy = cur.slot.y + dy + cur.slot.height / 2
    let best = 0, bestDist = Infinity
    rects.forEach((r, i) => {
      const dist = Math.hypot(cx - (r.x + r.width / 2), cy - (r.y + r.height / 2))
      if (dist < bestDist) { bestDist = dist; best = i }
    })
    const list = orderRef.current
    const from = list.indexOf(cur.id)
    if (from < 0 || best === from) return
    const here = rects[from]
    const hereDist = Math.hypot(cx - (here.x + here.width / 2), cy - (here.y + here.height / 2))
    // 칸 가운데를 분명히 지나갔을 때만 옮긴다. 경계에서 왕복하지 않게.
    if (bestDist + 36 > hereDist) return
    const next = list.slice()
    next.splice(from, 1)
    next.splice(best, 0, cur.id)
    orderRef.current = next
    // 끄는 카드의 출발 칸도 새 자리로 (손가락 위치는 그대로)
    const to = rects[best]
    const moved = { ...d, slot: { ...cur.slot, x: to.x, y: to.y }, dx: d.dx + cur.slot.x - to.x, dy: d.dy + cur.slot.y - to.y }
    dragRef.current = moved
    setDrag(moved)
    LayoutAnimation.configureNext(LayoutAnimation.create(180, 'easeInEaseOut', 'opacity'))
    setOrder(next)
    Vibration.vibrate(4)
  }
  const endDrag = async () => {
    const ordered = orderRef.current.slice()
    dragRef.current = null
    setDrag(null)
    await db.transaction('rw', db.cameras, async () => {
      await Promise.all(ordered.map((id, index) => (byId.get(id)?.sortOrder !== index ? db.cameras.update(id, { sortOrder: index }) : undefined)))
    })
  }

  const grid = layout === 'grid'
  const cols = Math.max(2, Math.floor((width + 14) / (160 + 14)))
  const cell = grid && width ? (width - 14 * (cols - 1)) / cols : undefined
  const dragged = drag ? byId.get(drag.id) : undefined

  const item = (x: Camera, i: number) => (
    <ReorderItem key={x.id} id={x.id} first={i === 0} editing={editing} placeholder={drag?.id === x.id} grid={grid} width={cell}
      onLayout={(r) => layouts.current.set(x.id, r)}
      onLongPress={enterEdit} onStart={beginDrag} onMove={moveDrag} onEnd={endDrag}>
      {grid ? <CameraCard camera={x} roll={loadedFor(x)} editing={editing} /> : <CameraRow camera={x} roll={loadedFor(x)} editing={editing} />}
    </ReorderItem>
  )

  return (
    <Page title="내 장비"
      left={editing ? undefined : <GlassBtn icon="gear" label="설정" onPress={() => setSettings(true)} />}
      actions={editing
        ? <GlassBtn label="완료" prominent onPress={() => setEditing(false)} />
        : <GlassGroup items={[
          { icon: grid ? 'list' : 'grid', label: grid ? '목록으로 보기' : '그리드로 보기', onPress: toggleLayout },
          { icon: 'plus', label: gear === 'camera' ? '카메라 추가' : `${gear === 'lens' ? '렌즈' : gear === 'filter' ? '액세서리' : '필름'} 추가`, onPress: () => gear === 'camera' ? setAdding(true) : setGearAdd(true) },
        ]} />}>

      {!editing ? <BackupNudge onBackup={() => setSettings('backup')} /> : null}
      {!editing && (
        <View style={{ marginTop: 4, marginBottom: 10 }}>
          <Segmented value={gear} options={[['camera', `카메라 ${(cameras ?? []).length}`], ['lens', `렌즈 ${tabCounts.lens}`], ['filter', `액세서리 ${tabCounts.filter}`], ['film', `필름 ${tabCounts.film}`]]} onChange={(g) => { setGear(g); setTag(undefined); setSearch('') }} />
        </View>
      )}
      {!editing ? (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 14 }}>
          <View style={{ flex: 1 }}><SearchBox value={search} onChange={setSearch} placeholder={`${({ camera: '카메라', lens: '렌즈', filter: '액세서리', film: '필름' } as const)[gear]} 검색`} /></View>
          {gear === 'camera' ? <GroupMenu value={cameraGroup} options={cameraGroups} onChange={(g) => { setCameraGroup(g); setPref('gearGroupCamera', g) }} /> : null}
          {gear === 'film' ? <FilmLotMenu group={filmGroup} sort={filmSort} desc={filmSortDesc}
            onGroup={(g) => { setFilmGroup(g); setPref('gearGroupFilm', g) }} onSort={(v) => { setFilmSort(v); setPref('filmLotSort', v) }}
            onDesc={(d) => { setFilmSortDesc(d); setPref('filmLotSortDesc', d ? '1' : '') }} /> : null}
          {gear === 'lens' || gear === 'filter' ? (
            <Pressable accessibilityRole="button" accessibilityLabel="태그별로 묶기" accessibilityState={{ selected: grouped }}
              onPress={() => { setGrouped(!grouped); setPref('gearGrouped', grouped ? '' : '1') }}
              style={{ width: 46, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: grouped ? c.safelight : c.card }}>
              <Icon name="group" size={25} color={grouped ? '#fff' : c.safelight} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {!editing && gear !== 'film' ? (
        <View style={{ marginBottom: 8 }}>
          <TagFilter tags={gear === 'camera' ? (cameras ?? []).flatMap((x) => x.tags ?? []) : gear === 'lens' ? lensTags : filterTags} value={tag} onChange={setTag} />
        </View>
      ) : null}

      {gear !== 'camera' && !editing ? <GearBoard kind={gear} layout={layout} tag={tag} search={search} grouped={grouped} filmGroup={filmGroup} filmSort={filmSort} filmSortDesc={filmSortDesc} /> : null}

      {gear === 'camera' && cameras && cameras.length === 0 ? (
        <Empty icon="camera" title="카메라가 없어요">
          <EmptyText>가진 카메라를 등록해 보세요.</EmptyText>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn label="카메라 추가" kind="primary" onPress={() => setAdding(true)} />
            <Btn label="예시로 둘러보기" kind="soft" onPress={async () => { await seedExample(); nav.toast('예시 카메라와 롤을 넣었어요') }} />
          </View>
        </Empty>
      ) : null}

      {gear === 'camera' && cameras && cameras.length > 0 ? (
        <View style={{ gap: 18 }}>
          <Pressable disabled={editing} onPress={() => nav.loadFilm()} style={({ pressed }) => ({
            flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 16,
            backgroundColor: c.safelight, opacity: editing ? 0.4 : 1, transform: [{ scale: pressed ? 0.98 : 1 }],
          })}>
            {/* 글씨 없는 필름통 그림 (세 앱 같은 그림) */}
            <Image source={require('../../assets/canisters/plain-canister.png')} style={{ width: 44, height: 44 }} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: '#fff', fontSize: 17, fontWeight: '600' }}>필름 장착하기</Text>
              <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 12 }}>{empty > 0 ? `빈 카메라 ${empty}대` : '모든 카메라에 필름이 들어 있어요'}</Text>
            </View>
            <Icon name="right" size={20} color="#fff" />
          </Pressable>

          {shown.length === 0 ? <Empty icon="search" title="맞는 카메라가 없어요" /> : null}
          {cameraGroup !== 'none' && !editing ? (cameraGroup === 'tag' ? tagSections(shown, true) : groupSections(shown, (x) => cameraKey(x, cameraGroup))).map((sec) => (
            <View key={sec.title} style={{ gap: 8 }}>
              <GroupTitle>{`${sec.title} · ${sec.items.length}`}</GroupTitle>
              <View style={grid ? { flexDirection: 'row', flexWrap: 'wrap', gap: 14 } : { backgroundColor: c.cell, borderRadius: 22 }}>
                {sec.items.map((x) => grid
                  ? <View key={x.id} style={{ width: cell }}><CameraCard camera={x} roll={loadedFor(x)} /></View>
                  : <CameraRow key={x.id} camera={x} roll={loadedFor(x)} />)}
              </View>
            </View>
          )) : null}
          <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
            style={cameraGroup !== 'none' && !editing ? { height: 0, overflow: 'hidden' } : grid
              ? { flexDirection: 'row', flexWrap: 'wrap', gap: 14 }
              : { backgroundColor: c.cell, borderRadius: 22 }}>
            {shown.map(item)}
            {drag && dragged ? (
              <View pointerEvents="none" style={{ position: 'absolute', left: drag.slot.x + drag.dx, top: drag.slot.y + drag.dy, width: drag.slot.width, height: drag.slot.height,
                transform: [{ scale: grid ? 1.05 : 1.03 }, { rotate: grid ? '-1deg' : '0deg' }], zIndex: 10, boxShadow: '0px 22px 50px rgba(0,0,0,0.22)',
                shadowColor: '#000', shadowOpacity: 0.22, shadowRadius: 25, shadowOffset: { width: 0, height: 22 },
                backgroundColor: grid ? undefined : c.cell, borderRadius: grid ? 22 : 14 }}>
                {grid ? <CameraCard camera={dragged} roll={loadedFor(dragged)} editing /> : <CameraRow camera={dragged} roll={loadedFor(dragged)} editing />}
              </View>
            ) : null}
          </View>
        </View>
      ) : null}
      {gear === 'camera' && !editing && soldCameras.length > 0 ? (
        <View style={{ gap: 8, marginTop: 18, opacity: 0.7 }}>
          <GroupTitle>{`판 장비 · ${soldCameras.length}`}</GroupTitle>
          <View style={{ backgroundColor: c.cell, borderRadius: 22 }}>{soldCameras.map((x) => <CameraRow key={x.id} camera={x} />)}</View>
        </View>
      ) : null}

      {adding ? <CameraEdit onClose={() => setAdding(false)} /> : null}
      {gearAdd && gear !== 'camera' ? <GearAdd kind={gear} onClose={() => setGearAdd(false)} /> : null}
      {settings ? <Settings openBackup={settings === 'backup'} onClose={() => setSettings(false)} /> : null}
    </Page>
  )
}

/**
 * 카드 하나. 평소엔 길게(0.45초) 누르면 편집 모드로 들어가며 바로 끌기 시작하고,
 * 편집 중엔 살짝만 움직여도 끈다. 편집 중엔 안쪽 버튼이 눌리지 않는다.
 */
function ReorderItem({ id, first, editing, placeholder, grid, width, onLayout, onLongPress, onStart, onMove, onEnd, children }: {
  id: string; first: boolean; editing: boolean; placeholder: boolean; grid: boolean; width?: number
  onLayout: (r: LayoutRectangle) => void
  onLongPress: () => void
  onStart: (id: string) => void
  onMove: (dx: number, dy: number) => void
  onEnd: () => void
  children: ReactNode
}) {
  const c = useTheme()
  const wiggle = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!editing || !grid) { wiggle.setValue(0); return }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(wiggle, { toValue: 1, duration: 280, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(wiggle, { toValue: -1, duration: 280, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [editing, grid, wiggle])
  const start = () => { if (!editing) onLongPress(); onStart(id) }
  const pan = (editing
    ? Gesture.Pan().minDistance(4)
    : Gesture.Pan().activateAfterLongPress(450))
    .runOnJS(true)
    .onStart(() => start())
    .onUpdate((e) => onMove(e.translationX, e.translationY))
    .onFinalize((_e, ok) => { if (ok) void onEnd() })
  return (
    <GestureDetector gesture={pan}>
      <View collapsable={false} onLayout={(e) => onLayout(e.nativeEvent.layout)}
        style={[grid ? { width } : null, placeholder && grid ? { borderRadius: 22, borderWidth: 2, borderStyle: 'dashed', borderColor: `${c.safelight}73` } : null]}>
        <Animated.View pointerEvents={editing ? 'none' : 'auto'} style={{ opacity: placeholder ? 0.18 : 1,
          transform: [{ rotate: wiggle.interpolate({ inputRange: [-1, 1], outputRange: ['-0.8deg', '0.8deg'] }) }] }}>
          {children}
        </Animated.View>
        {!grid && !first ? <View style={{ position: 'absolute', top: 0, left: 18, right: 0, height: 0.5, backgroundColor: c.sep }} /> : null}
        {editing && !grid ? <Text style={{ position: 'absolute', right: 18, top: 0, bottom: 0, textAlignVertical: 'center', fontSize: 22, color: c.faint }}>≡</Text> : null}
      </View>
    </GestureDetector>
  )
}

/** 필름 칸 대신 보여 주는 글자: 판 장비 / 디지털 (아이폰·웹과 같음) */
function cameraState(camera: Camera, roll?: Roll): string | undefined {
  if (camera.soldAt) { const d = new Date(camera.soldAt); return `판매 ${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}` }
  if (camera.digital && !roll) return '디지털'
  return undefined
}

function CameraCard({ camera, roll, editing }: { camera: Camera; roll?: Roll; editing?: boolean }) {
  const c = useTheme()
  // 그냥 사진(배경 안 지운 사진)이면 카드 위쪽·양옆을 꽉 채운다
  const bleed = usePhotoIsCutout(camera.id, !!(camera.hasPhoto || camera.photo)) === false
  const nav = useNav()
  const open = () => nav.push({ type: 'camera', id: camera.id })
  return (
    <View style={{ backgroundColor: c.card, borderRadius: 18, padding: 14, gap: 10, minWidth: 0, overflow: 'hidden',
      borderWidth: 0.5, borderColor: c.sep }}>
      <Pressable key={bleed ? 'fill' : 'fit'} disabled={editing} onPress={open} style={bleed
        ? { height: 124, marginHorizontal: -14, marginTop: -14, overflow: 'hidden' }
        : { height: 110, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        {bleed ? <CameraCover camera={camera} height={124} fill /> : <CameraCover camera={camera} height={110} />}
      </Pressable>
      <Pressable disabled={editing} onPress={open} style={{ minWidth: 0 }}>
        {/* 브랜드는 이름 위에 작게 (필름·렌즈와 같은 방식, 웹·아이폰과 같음) */}
        <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '500', color: c.muted, lineHeight: 15 }}>
          {camera.brand || ' '}{batteryDue(camera) ? <Text style={{ color: c.warn, fontSize: 12, fontWeight: '600' }}>{'  '}배터리 교체</Text> : null}
        </Text>
        <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: '700', color: c.ink }}>{camera.model}</Text>
        <TagLine tags={camera.tags} />
      </Pressable>
      <View style={{ height: 0.5, backgroundColor: c.sep }} />
      {cameraState(camera, roll) ? (
        <View style={{ height: 30, borderRadius: 999, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: c.muted, fontSize: 13, fontWeight: '600' }}>{cameraState(camera, roll)}</Text>
        </View>
      ) : roll ? (
        <Pressable disabled={editing} onPress={() => nav.push({ type: 'roll', id: roll.id })} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 30, minWidth: 0 }}>
          <Canister film={filmById(roll.filmId)} size={30} />
          <Text numberOfLines={1} style={{ flex: 1, color: c.safelight, fontSize: 12.5, fontWeight: '600' }}>{rollFilmName(roll)}</Text>
        </Pressable>
      ) : (
        <Pressable disabled={editing} onPress={() => nav.loadFilm(camera.id)} style={({ pressed }) => ({ height: 30, borderRadius: 999, backgroundColor: c.soft,
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
          <Icon name="plus" size={18} color={c.safelight} />
          <Text style={{ color: c.safelight, fontSize: 13, fontWeight: '600' }}>필름 장착</Text>
        </Pressable>
      )}
    </View>
  )
}

function CameraRow({ camera, roll, editing }: { camera: Camera; roll?: Roll; editing?: boolean }) {
  const c = useTheme()
  // 그냥 사진(배경 안 지운 사진)이면 카드 위쪽·양옆을 꽉 채운다
  const bleed = usePhotoIsCutout(camera.id, !!(camera.hasPhoto || camera.photo)) === false
  const nav = useNav()
  return (
    <View style={{ minHeight: 52, paddingVertical: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Pressable disabled={editing} onPress={() => nav.push({ type: 'camera', id: camera.id })} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0 }}>
        <View style={{ width: 68, borderRadius: 8, overflow: 'hidden' }}><CameraCover camera={camera} height={52} fill={bleed} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          {camera.brand ? <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '500', color: c.muted, lineHeight: 15 }}>{camera.brand}</Text> : null}
          <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>{camera.model || camera.brand}</Text>
          <Text numberOfLines={1} style={{ fontSize: 14, color: roll ? c.safelight : c.muted }}>
            {cameraState(camera, roll) ?? (roll ? rollFilmName(roll) : '비어 있음')}{batteryDue(camera) ? <Text style={{ color: c.warn, fontSize: 12, fontWeight: '600' }}>  배터리 교체</Text> : null}
          </Text>
          <TagLine tags={camera.tags} />
        </View>
      </Pressable>
      {editing ? <View style={{ width: 34 }} /> : cameraState(camera, roll) ? null : roll
        ? <Canister film={filmById(roll.filmId)} thumb={[56, 35]} />
        : <Btn label="필름 장착" kind="soft" size="small" onPress={() => nav.loadFilm(camera.id)} />}
    </View>
  )
}
