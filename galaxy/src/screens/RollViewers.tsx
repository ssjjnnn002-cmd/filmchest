// 웹 pages/RollViewers.tsx + ui/Viewers.tsx ZoomView
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ActivityIndicator, Animated, Image, Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { Text } from '../text'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import * as Sharing from 'expo-sharing'
import Svg, { Defs, LinearGradient as SvgLinear, Path, Rect, Stop, SvgXml } from 'react-native-svg'
import { LOUPE_SVG } from '../loupeSvg'
import { db } from '../data'
import { getPref, setPref, useLiveQuery } from '../store'
import { useNav } from '../App'
import type { Camera, Frame, Roll } from '../core/types'
import { formatInfo } from '../core/types'
import { exposureText, meterShotAt } from '../core/meter'
import { edgeMarking } from '../core/films'
import { bytesText, cameraName, dateRangeText, fmtDay, fmtDayTime, resolutionText, rollCameraFormat, rollFilm, rollFilmName, rollName, rollTitle, sortedLocations } from '../core/display'
import { Btn, Field, Group, Section, Segmented, Toggle } from '../kit'
import { Icon } from '../icons'
import { FullModal, iosCurve, Menu, OverlayBoundary, Sheet, SheetBtn } from '../overlay'
import { RollShotEdit } from './ManualRecord'
import { b64ToBytes, bytesToB64, readB64, readBytes, writeBytes } from '../files'
import { saveFileNow } from '../platform'
import { saveImagesToGallery } from '../gallery'
import { webTool } from '../webTools'
import { rotatedFile, rotatedForView } from '../scan'
import { useTheme } from '../theme'
import { GlassBtn } from '../page'

/** 필름 롤을 펼친 모양. 가장자리 구멍은 바탕색으로 뚫는다. */
export function FilmStrip({ roll, frames, onSelect }: { roll: Roll; frames: Frame[]; onSelect: (i: number) => void }) {
  const c = useTheme()
  const camera = useLiveQuery(() => (roll.cameraId ? db.cameras.get(roll.cameraId) : undefined), [roll.cameraId])
  const fmt = formatInfo[rollCameraFormat(camera, roll)]
  const h = 132
  const w = h * fmt.aspect
  const film = rollFilm(roll)
  const fw = w + 8
  const edge = (top: boolean, label: string) => {
    const tw = fw / 8, hy = top ? 4 : 15
    let d = ''
    if (!fmt.is120) {
      for (let k = 0; k < 8; k++) {
        const x = k * tw + (tw - 7) / 2
        d += `M${x + 1.5} ${hy}h4a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-4a1.5 1.5 0 0 1-1.5-1.5v-8a1.5 1.5 0 0 1 1.5-1.5Z`
      }
    }
    return (
      <View style={{ width: fw, height: 30, backgroundColor: c.filmBase }}>
        {d ? <Svg width={fw} height={30} style={{ position: 'absolute' }}><Path d={d} fill={c.paper} /></Svg> : null}
        <Text style={{ position: 'absolute', left: 10, [top ? 'bottom' : 'top']: 2, fontFamily: 'monospace', fontSize: 9, fontWeight: '700', color: c.edgeInk, letterSpacing: 0.7 }}>{label}</Text>
      </View>
    )
  }
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }}>
      {frames.map((f, i) => (
        <Pressable key={f.id} onPress={() => onSelect(i)} accessibilityLabel={`${f.index}번 컷`}>
          {edge(true, film ? edgeMarking(film) : '')}
          <View style={{ backgroundColor: c.filmBase, paddingHorizontal: 4 }}>
            <View style={{ width: w, height: h, backgroundColor: '#000', overflow: 'hidden' }}>
              {f.thumb ? (() => {
                // 돌린 사진은 돌린 채로 칸을 채운다
                const t = (((f.rotation ?? 0) % 4) + 4) % 4
                const side = t % 2 === 1
                return <Image resizeMethod="resize" source={{ uri: f.thumb }} resizeMode="cover"
                  style={t ? { position: 'absolute', width: side ? h : w, height: side ? w : h, left: (w - (side ? h : w)) / 2, top: (h - (side ? w : h)) / 2, transform: [{ rotate: `${t * 90}deg` }] }
                    : { width: '100%', height: '100%' }} />
              })() : null}
              {f.favorite ? <Text style={{ position: 'absolute', top: 5, right: 6, color: c.safelight, fontSize: 13, textShadowColor: '#000', textShadowRadius: 2 }}>♥</Text> : null}
            </View>
          </View>
          {edge(false, `${f.index} ▸ ${f.index}A`)}
        </Pressable>
      ))}
    </ScrollView>
  )
}

/** 확대/이동 보기: 두 손가락 확대, 끌어서 이동, 두 번 눌러 확대/원래대로. onSwipe가 있으면 원래 크기에서 좌우로 밀 때. */
export function ZoomView({ uri, onSwipe, onDrag, background = 'transparent' }: { uri: string; onSwipe?: (dir: 1 | -1) => void; background?: string; /** 원래 크기에서 옆으로 끄는 동안. 넘기지 않으면 0 */ onDrag?: (dx: number, done: boolean) => void }) {
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [nat, setNat] = useState({ w: 0, h: 0 })
  const t = useRef({ s: 1, x: 0, y: 0, fit: 1 })
  const tx = useRef(new Animated.Value(0)).current
  const ty = useRef(new Animated.Value(0)).current
  const sc = useRef(new Animated.Value(1)).current
  const start = useRef({ s: 1, x: 0, y: 0 })
  useEffect(() => { Image.getSize(uri, (w, h) => setNat({ w, h }), () => {}) }, [uri])
  const apply = () => {
    const { s, x, y } = t.current
    // 이미지를 원래 크기로 두고 왼쪽 위 기준으로 옮긴 뒤 키운다
    tx.setValue(x + (nat.w * s - nat.w) / 2)
    ty.setValue(y + (nat.h * s - nat.h) / 2)
    sc.setValue(s)
  }
  const clamp = () => {
    const k = t.current
    const w = nat.w * k.s, h = nat.h * k.s
    k.x = w <= box.w ? (box.w - w) / 2 : Math.min(0, Math.max(box.w - w, k.x))
    k.y = h <= box.h ? (box.h - h) / 2 : Math.min(0, Math.max(box.h - h, k.y))
  }
  const fit = () => {
    if (!box.w || !nat.w) return
    const f = Math.min(box.w / nat.w, box.h / nat.h)
    t.current = { s: f, fit: f, x: (box.w - nat.w * f) / 2, y: (box.h - nat.h * f) / 2 }
    apply()
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(fit, [box.w, box.h, nat.w, nat.h])
  const zoomAt = (px: number, py: number, ns: number) => {
    const k = t.current
    ns = Math.min(Math.max(ns, k.fit), k.fit * 10)
    k.x = px - ((px - k.x) * ns) / k.s
    k.y = py - ((py - k.y) * ns) / k.s
    k.s = ns
    clamp()
    apply()
  }
  const zoomed = () => t.current.s > t.current.fit * 1.01
  const pinch = Gesture.Pinch().runOnJS(true)
    .onStart(() => { start.current = { ...t.current } })
    .onUpdate((e) => zoomAt(e.focalX, e.focalY, start.current.s * e.scale))
  const pan = Gesture.Pan().runOnJS(true).minDistance(6)
    .onStart(() => { start.current = { ...t.current } })
    .onUpdate((e) => {
      if (!zoomed()) { if (e.numberOfPointers <= 1 && start.current.s <= t.current.fit * 1.01) onDrag?.(e.translationX, false); return }
      t.current.x = start.current.x + e.translationX
      t.current.y = start.current.y + e.translationY
      clamp()
      apply()
    })
    .onEnd((e) => {
      if (onSwipe && start.current.s <= t.current.fit * 1.01 && e.numberOfPointers <= 1 && Math.abs(e.translationX) > 50) onSwipe(e.translationX < 0 ? 1 : -1)
      else onDrag?.(0, true)
    })
  const dbl = Gesture.Tap().numberOfTaps(2).runOnJS(true).onEnd((e) => {
    if (t.current.s > t.current.fit * 1.05) fit()
    else zoomAt(e.x, e.y, t.current.fit * 3)
  })
  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, dbl)}>
      <View collapsable={false} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        style={{ flex: 1, overflow: 'hidden', backgroundColor: background }}>
        {nat.w ? (
          <Animated.Image source={{ uri }} style={{ position: 'absolute', left: 0, top: 0, width: nat.w, height: nat.h,
            transform: [{ translateX: tx }, { translateY: ty }, { scale: sc }] }} />
        ) : null}
      </View>
    </GestureDetector>
  )
}

function RoundBtn({ icon, label, onPress, color = '#fff', disabled, bg }: { icon: string; label: string; onPress: () => void; color?: string; disabled?: boolean; bg?: string }) {
  return (
    <Pressable accessibilityLabel={label} disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 })}>
      <Icon name={icon} size={22} color={color} />
    </Pressable>
  )
}

/** 한 장씩 보기: 좌우로 넘기기, 확대, 하트 */
export function FrameViewer({ frames, start, onClose, showInfo }: { frames: Frame[]; start: number; onClose: () => void; showInfo?: boolean }) {
  const c = useTheme()
  const nav = useNav()
  const insets = useSafeAreaInsets()
  const [i, setI] = useState(start)
  const frame = frames[i]
  const original = useLiveQuery(() => (frame ? db.originals.get(frame.id) : undefined), [frame?.id])
  const live = useLiveQuery(() => (frame ? db.frames.get(frame.id) : undefined), [frame?.id])
  const roll = useLiveQuery(() => (frame ? db.rolls.get(frame.rollId) : undefined), [frame?.rollId])
  const infoCamera = useLiveQuery(() => (showInfo && roll?.cameraId ? db.cameras.get(roll.cameraId) : undefined), [showInfo, roll?.cameraId])
  const infoLens = useLiveQuery(() => (showInfo && roll?.lensId ? db.lenses.get(roll.lensId) : undefined), [showInfo, roll?.lensId])
  const [infoOpen, setInfoOpen] = useState(false)
  // 옆으로 넘기기: 손가락을 따라 옆 사진이 밀려 들어온다 (아이폰과 같음)
  const { width } = useWindowDimensions()
  const slide = useRef(new Animated.Value(0)).current
  const step = (d: number) => {
    const next = i + d
    if (next < 0 || next >= frames.length) { Animated.timing(slide, { toValue: 0, duration: 260, easing: iosCurve, useNativeDriver: true }).start(); return }
    Animated.timing(slide, { toValue: -d * width, duration: 300, easing: iosCurve, useNativeDriver: true }).start(() => { setI(next) })
  }
  useLayoutEffect(() => { slide.setValue(0) }, [i, slide])
  const onDrag = (dx: number, done: boolean) => {
    if (done) { Animated.timing(slide, { toValue: 0, duration: 260, easing: iosCurve, useNativeDriver: true }).start(); return }
    const edge = (dx > 0 && i === 0) || (dx < 0 && i === frames.length - 1)
    slide.setValue(edge ? dx / 3 : dx)
  }
  const [menu, setMenu] = useState(false)
  const [shotEdit, setShotEdit] = useState(false)
  const turns = ((live?.rotation ?? frame?.rotation ?? 0) % 4 + 4) % 4
  const src = frame ? (original && !/\.tiff?$/i.test(frame.name ?? '') ? original.blob : frame.thumb) : undefined
  const [rotatedUri, setRotatedUri] = useState<string>()
  useEffect(() => {
    setRotatedUri(undefined)
    if (!src || !turns || !frame) return
    let alive = true
    void rotatedForView(src, turns, frame.id).then((u) => { if (alive) setRotatedUri(u) })
    return () => { alive = false }
  }, [src, turns, frame?.id])
  const rotate = (d: number) => { if (frame) void db.frames.update(frame.id, { rotation: ((turns + d) % 4 + 4) % 4 }) }
  if (!frame) return null
  // 안드로이드가 그릴 수 없는 TIFF 원본은 썸네일로 본다
  const viewable = turns ? rotatedUri : src
  const fav = live?.favorite ?? frame.favorite
  const shot = meterShotAt(roll?.meterShots, frame.index, roll?.meterOffset ?? 0)
  const isCover = (roll?.coverIndex ?? 1) === frame.index
  return (
    <FullModal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#000' }}>
        <StatusBar style="light" />
        <View style={{ paddingTop: insets.top + 10, paddingBottom: 10, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Pressable onPress={onClose} style={{ height: 44, paddingHorizontal: 16, borderRadius: 22, justifyContent: 'center', backgroundColor: 'rgba(40,40,40,0.7)' }}><Text style={{ color: c.safelight, fontSize: 17 }}>닫기</Text></Pressable>
          {showInfo && roll ? (
            <View style={{ alignItems: 'center', flexShrink: 1 }}>
              <Text style={{ color: '#fff', fontSize: 17, fontWeight: '600' }}>{frame.takenAt ? fmtDay(frame.takenAt) : ''}</Text>
              <Text numberOfLines={1} style={{ color: '#fff', fontSize: 12 }}>{rollName(roll)} · {frame.index}번</Text>
            </View>
          ) : <Text style={{ color: '#fff', fontSize: 17, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{i + 1} / {frames.length}</Text>}
          <View style={{ flexDirection: 'row', borderRadius: 22, paddingHorizontal: 4, backgroundColor: 'rgba(40,40,40,0.7)' }}>
            {showInfo ? <RoundBtn icon="info" label="정보" color={infoOpen ? c.safelight : '#fff'} onPress={() => setInfoOpen(!infoOpen)} /> : null}
            <RoundBtn icon="ellipsis" label="더 보기" onPress={() => setMenu(true)} />
            <RoundBtn icon={fav ? 'heartFill' : 'heart'} label={fav ? '즐겨찾기 해제' : '즐겨찾기'} color={fav ? c.safelight : '#fff'} onPress={() => db.frames.update(frame.id, { favorite: !fav })} />
          </View>
        </View>
        <View style={{ flex: 1 }}>
          {showInfo && infoOpen && roll ? (
            <View style={{ position: 'absolute', left: 12, right: 12, bottom: 12, zIndex: 3, padding: 16, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.78)', gap: 6 }}>
              {([
                ['날짜', frame.takenAt ? fmtDayTime(frame.takenAt) : undefined],
                ['장소', sortedLocations(roll).filter((l) => l.startFrame <= frame.index).at(-1)?.name || (roll.locations.length ? '장소 미상' : undefined)],
                ['카메라', cameraName(infoCamera, roll)],
                ['렌즈', infoLens ? `${infoLens.brand} ${infoLens.model}` : infoCamera?.fixedLens],
                ['필름', rollFilmName(roll)],
                ['노출', shot ? exposureText(shot) : undefined],
                ['현상', roll.lab],
              ] as [string, string | undefined][]).filter(([, v]) => v && v.trim()).map(([k, v]) => (
                <View key={k} style={{ flexDirection: 'row', gap: 12 }}>
                  <Text style={{ width: 52, color: 'rgba(255,255,255,0.6)', fontSize: 14 }}>{k}</Text>
                  <Text style={{ flex: 1, color: '#fff', fontSize: 14 }}>{v}</Text>
                </View>
              ))}
              <Pressable onPress={() => { onClose(); nav.showRoll(roll.id) }} hitSlop={8}>
                <Text style={{ color: c.safelight, fontSize: 15, fontWeight: '700', marginTop: 4 }}>이 롤 보기</Text>
              </Pressable>
            </View>
          ) : null}
          <Animated.View style={{ flex: 1, transform: [{ translateX: slide }] }}>
            {i > 0 ? <Side frame={frames[i - 1]} left={-width} /> : null}
            {viewable ? <ZoomView key={`${frame.id}-${turns}`} uri={viewable} background="#000" onSwipe={step} onDrag={onDrag} /> : null}
            {i < frames.length - 1 ? <Side frame={frames[i + 1]} left={width} /> : null}
          </Animated.View>
        </View>
        <View style={{ alignItems: 'center', paddingTop: 10, paddingHorizontal: 16, paddingBottom: insets.bottom + 14 }}>
          {shot ? <Text style={{ color: '#fff', fontSize: 15, fontWeight: '600', marginBottom: 4 }}>{exposureText(shot)}</Text> : null}
          {roll ? <Pressable onPress={() => setShotEdit(true)} style={{ borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: 'rgba(255,255,255,0.14)' }}><Text style={{ color: '#fff', fontSize: 13, fontWeight: '600' }}>{shot ? '촬영 정보' : '촬영 정보 추가'}</Text></Pressable> : null}
          <View style={{ flexDirection: 'row', gap: 14, marginBottom: 2 }}>
            <RoundBtn icon="rotate.left" label="왼쪽으로 돌리기" onPress={() => rotate(-1)} />
            <RoundBtn icon="rotate.right" label="오른쪽으로 돌리기" onPress={() => rotate(1)} />
          </View>
          <Text style={{ color: '#fff', fontSize: 13 }}>{[frame.takenAt ? fmtDayTime(frame.takenAt) : undefined, frame.locationName].filter(Boolean).join(' · ')}</Text>
          <Text style={{ color: '#fff', opacity: 0.6, fontSize: 13 }}>{[resolutionText(frame.w, frame.h), bytesText(frame.bytes)].filter(Boolean).join(' · ')}</Text>
        </View>
        {menu ? <Menu onClose={() => setMenu(false)} items={[
          { label: isCover ? '대표 사진' : '대표 사진으로 지정', checked: isCover, onPress: () => { if (!isCover) void db.rolls.update(frame.rollId, { coverIndex: frame.index }).then(() => nav.toast('대표 사진으로 정했어요')) } },
          { label: '공유', checked: false, onPress: async () => {
            // 원본, 없으면 미리보기 사진. 돌려 둔 사진은 돌린 채로
            const uri = original ? await rotatedFile(original.blob, turns, frame.id) : viewable
            if (!uri || !(await Sharing.isAvailableAsync())) { nav.toast('공유하지 못했어요'); return }
            try { await Sharing.shareAsync(uri, { mimeType: /\.tiff?$/i.test(uri) ? 'image/tiff' : /\.png$/i.test(uri) ? 'image/png' : 'image/jpeg' }) } catch { nav.toast('공유하지 못했어요') }
          } },
          ...(original ? [{ label: '갤러리에 저장', checked: false, onPress: async () => {
            const ext = (frame.name?.split('.').pop() ?? 'jpg').toLowerCase()
            const name = `${String(frame.index).padStart(2, '0')}.${ext}`
            const r = await saveImagesToGallery([{ uri: await rotatedFile(original.blob, frame.rotation, frame.id), name, key: frame.id }])
            nav.toast(r.saved ? '갤러리에 저장했어요' : r.denied ? '사진 저장을 허용해 주세요' : '갤러리에 저장하지 못했어요')
          } }] : []),
        ]} /> : null}
        {shotEdit && roll ? <RollShotEdit roll={roll} pos={frame.index - (roll.meterOffset ?? 0)} create onClose={() => setShotEdit(false)} onToast={nav.toast} /> : null}
      </GestureHandlerRootView>
    </FullModal>
  )
}

/** 옆에서 밀려 들어오는 앞뒤 사진 */
function Side({ frame, left }: { frame: Frame; left: number }) {
  const t = (((frame.rotation ?? 0) % 4) + 4) % 4
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, left, width: Math.abs(left), alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' }}>
      {frame.thumb ? <Image source={{ uri: frame.thumb }} resizeMode="contain" style={{ width: '100%', height: '100%', transform: [{ rotate: `${t * 90}deg` }] }} /> : null}
    </View>
  )
}

function headerFor(roll: Roll, camera?: Camera, lensName?: string) {
  const parts = [rollFilmName(roll) + (roll.shotISO ? ` @ ${roll.shotISO}` : '')]
  const name = cameraName(camera, roll)
  if (name && name !== ' ' && name !== '카메라 알 수 없음') {
    parts.push([name, lensName ?? camera?.fixedLens].filter(Boolean).join(' + '))
  }
  parts.push(dateRangeText(roll))
  const places = sortedLocations(roll).map((l) => l.name).filter(Boolean)
  if (places.length) parts.push(places.join(', '))
  if (roll.lab) parts.push(roll.lab)
  return parts.join('  ·  ')
}

/** 루페: 인화지를 네거티브처럼 뒤집어 놓고, 손가락 자리를 둥근 확대경으로 원래 사진처럼 크게 본다. 손을 떼도 남는다 (웹 LoupeSheet) */
function LoupeSheet({ uri, zoom = 3, diameter = 230, inline = false }: { uri: string; zoom?: number; diameter?: number; inline?: boolean }) {
  const [nat, setNat] = useState<{ w: number; h: number }>()
  const [size, setSize] = useState({ w: 0, h: 0 })
  /** 확대경 가운데 (인화지 안 좌표 0~1). 켜자마자 가운데에 떠 있다 */
  const [spot, setSpot] = useState({ x: 0.5, y: 0.5 })
  const from = useRef({ x: 0.5, y: 0.5 })
  const pop = useRef(new Animated.Value(0)).current
  useEffect(() => { Image.getSize(uri, (w, h) => setNat({ w, h }), () => {}) }, [uri])
  useEffect(() => { Animated.spring(pop, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 8 }).start() }, [pop])

  const aspect = nat ? nat.w / Math.max(nat.h, 1) : 1
  const fit = size.w / Math.max(size.h, 1) > aspect ? { w: size.h * aspect, h: size.h } : { w: size.w, h: size.w / aspect }
  const origin = { x: (size.w - fit.w) / 2, y: (size.h - fit.h) / 2 }
  const clamp = (v: number) => Math.min(Math.max(v, 0), 1)
  // 끄는 만큼 확대경이 따라 움직인다
  const pan = Gesture.Pan().runOnJS(true).minDistance(0)
    .onBegin(() => { from.current = spot })
    .onUpdate((e) => { if (fit.w) setSpot({ x: clamp(from.current.x + e.translationX / fit.w), y: clamp(from.current.y + e.translationY / fit.h) }) })

  // 확대경이 놓인 자리 = 그 자리를 그대로 크게
  const lx = spot.x * fit.w, ly = spot.y * fit.h
  const lens = nat && fit.w > 0 ? (
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', left: origin.x + lx - diameter / 2, top: origin.y + ly - diameter / 2, width: diameter, height: diameter,
      borderRadius: diameter / 2, boxShadow: '0px 8px 28px rgba(0,0,0,0.45)', opacity: pop,
      transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }],
    }}>
      <View style={{ flex: 1, borderRadius: diameter / 2, overflow: 'hidden', backgroundColor: '#000' }}>
        <Image source={{ uri }} style={{ position: 'absolute', left: diameter / 2 - lx * zoom, top: diameter / 2 - ly * zoom, width: fit.w * zoom, height: fit.h * zoom }} />
        <View style={{ position: 'absolute', inset: 0, borderRadius: diameter / 2, borderWidth: 6, borderColor: '#000' }} />
        <View style={{ position: 'absolute', inset: 6, borderRadius: diameter / 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' }} />
      </View>
    </Animated.View>
  ) : null

  return (
    <GestureDetector gesture={pan}>
      <View accessibilityLabel="루페: 끌어서 옮기면 그 자리를 크게 볼 수 있어요" collapsable={false}
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        style={inline ? { width: '100%', aspectRatio: nat ? nat.w / nat.h : 3, overflow: 'visible', zIndex: 5 } : { flex: 1, marginHorizontal: 12, overflow: 'hidden' }}>
        {nat ? <Image source={{ uri }} style={{ position: 'absolute', left: origin.x, top: origin.y, width: fit.w, height: fit.h }} /> : null}
        {lens}
      </View>
    </GestureDetector>
  )
}

/** 밀착 인화지 미리보기. 저장은 만들기를 누른 다음 고른다. (그림은 웹 contactSheet.ts) */
export function ContactSheetView({ roll, frames, onClose }: { roll: Roll; frames: Frame[]; onClose: () => void }) {
  const c = useTheme()
  const nav = useNav()
  const insets = useSafeAreaInsets()
  const camera = useLiveQuery(() => (roll.cameraId ? db.cameras.get(roll.cameraId) : undefined), [roll.cameraId])
  const lens = useLiveQuery(() => (roll.lensId ? db.lenses.get(roll.lensId) : undefined), [roll.lensId])
  const [useTitle, setUseTitle] = useState(!!(roll.title?.trim() || roll.note))
  const [title, setTitle] = useState(roll.title?.trim() || roll.note || '')
  const [info, setInfo] = useState(true)
  const [uri, setUri] = useState<string>()
  const [exporting, setExporting] = useState(false)
  const [canMake, setCanMake] = useState(false)
  const [loupe, setLoupe] = useState(false)
  const [dark, setDark] = useSheetDark()
  const thumbs = useRef<(string | null)[] | null>(null)

  useEffect(() => {
    let cancelled = false
    const t = setTimeout(async () => {
      thumbs.current ??= await Promise.all(frames.map((f) => (f.thumb ? readB64(f.thumb).catch(() => null) : null)))
      const data = await webTool<string>('contactSheet', {
        images: thumbs.current, format: rollCameraFormat(camera, roll), stock: rollFilm(roll),
        options: {
          width: 4200,
          header: info ? headerFor(roll, camera, lens ? `${lens.model}` : undefined) : undefined,
          title: useTitle && title.trim() ? title.trim() : undefined,
          dark,
        },
      }).catch(() => undefined)
      if (cancelled || !data) return
      setUri(writeBytes('sheets', `${roll.id}-${Date.now()}.jpg`, b64ToBytes(data)))
    }, uri ? 350 : 0)
    return () => { cancelled = true; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames, camera, lens, useTitle, title, info, dark])

  useEffect(() => {
    const t = setTimeout(() => setCanMake(true), 500)
    return () => clearTimeout(t)
  }, [])

  const fileName = () => `${(useTitle && title.trim()) || rollTitle(roll, camera)} 밀착.jpg`.replace(/[/\\:]/g, '-')

  const saveGallery = async () => {
    if (!uri) return
    const r = await saveImagesToGallery([{ uri, name: fileName() }])
    nav.toast(r.saved ? '갤러리에 저장했어요' : r.denied ? '사진 저장을 허용해 주세요' : '갤러리에 저장하지 못했어요')
  }

  const saveAsFile = async () => {
    if (!uri) return
    await saveFileNow(fileName(), await readBytes(uri), 'image/jpeg')
  }

  return (
    <FullModal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <OverlayBoundary>
        <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.paper }}>
          <View style={{ paddingTop: insets.top + 10, paddingBottom: 10, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Btn label="닫기" kind="ghost" onPress={onClose} />
            <Text numberOfLines={1} style={{ flexShrink: 1, color: c.ink, fontSize: 17, fontWeight: '600' }}>{rollFilmName(roll)}</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={() => setDark(!dark)} accessibilityLabel={`인화지 배경: ${dark ? '검정' : '흰색'}`}
                style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: c.glass, borderWidth: 0.5, borderColor: c.glassLine, boxShadow: c.shadowGlass }}>
                <PaperDot dark={dark} />
              </Pressable>
              <Pressable accessibilityLabel="루페" accessibilityState={{ selected: loupe }} onPress={() => setLoupe((v) => !v)}
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <LoupeFace on={loupe} size={36} />
              </Pressable>
            </View>
          </View>
          <View style={{ flex: 1 }}>
            {uri ? (loupe ? <LoupeSheet uri={uri} /> : <ZoomView uri={uri} />) : (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                <ActivityIndicator color={c.muted} />
                <Text style={{ color: c.muted, fontSize: 17 }}>펼치는 중…</Text>
              </View>
            )}
          </View>
          <View style={{ paddingTop: 12, paddingHorizontal: 16, paddingBottom: insets.bottom + 12 }}>
            <Btn label="밀착 인화지로 만들기" kind="primary" block disabled={!uri || !canMake} onPress={() => setExporting(true)} />
          </View>
          {exporting ? (
            <Sheet title="밀착 인화지로 만들기" onClose={() => setExporting(false)} left={null} right={<SheetBtn label="완료" accent onPress={() => setExporting(false)} />}>
              <Section>
                <Segmented value={dark ? 'dark' : 'light'} options={[['light', '흰 배경'], ['dark', '검은 배경']]} onChange={(v) => setDark(v === 'dark')} />
              </Section>
              <Section foot={roll.note ? '롤 메모로 제목을 채웠어요.' : undefined}>
                <Group>
                  <Toggle label="제목 넣기" value={useTitle} onChange={setUseTitle} />
                  {useTitle ? <Field label="제목" value={title} onChangeText={setTitle} /> : null}
                </Group>
              </Section>
              <Section foot="필름, 카메라, 날짜, 장소, 현상소가 한 줄로 들어가요. 바꾸면 뒤의 미리보기에 바로 반영돼요.">
                <Group>
                  <Toggle label="촬영 정보 넣기" value={info} onChange={setInfo} />
                </Group>
              </Section>
              <View style={{ gap: 10 }}>
                <Btn label="갤러리에 저장" icon="download" kind="primary" block disabled={!uri} onPress={saveGallery} />
                <Btn label="파일로 저장" block disabled={!uri} onPress={saveAsFile} />
              </View>
            </Sheet>
          ) : null}
        </GestureHandlerRootView>
      </OverlayBoundary>
    </FullModal>
  )
}


/** 만들어 둔 밀착 인화지. 사진이 그대로면 다시 만들지 않고 바로 보여 준다 */
const madeSheets = new Map<string, { uri: string; aspect: number }>()

/** 롤 화면 '밀착 인화지' 보기: 화면 그대로 인화지로 바꿔 본다. 흰/검은 배경, 루페 (웹 InlineContactSheet) */
export function InlineContactSheet({ roll, frames, loupe }: { roll: Roll; frames: Frame[]; loupe: boolean }) {
  const c = useTheme()
  const camera = useLiveQuery(() => (roll.cameraId ? db.cameras.get(roll.cameraId) : undefined), [roll.cameraId])
  // 종이는 앱 테마를 따른다 (밝으면 흰색, 어두우면 검정)
  const dark = c.dark
  const key = [roll.id, dark, rollCameraFormat(camera, roll), roll.filmId, ...frames.map((f) => f.thumb ?? f.id)].join('|')
  const [made, setMade] = useState(madeSheets.get(key))
  const uri = made?.uri, aspect = made?.aspect ?? 3

  useEffect(() => {
    let cancelled = false
    const ready = madeSheets.get(key)
    if (ready) { setMade(ready); return }
    if (!frames.length) return
    void (async () => {
      const images = await Promise.all(frames.map((f) => (f.thumb ? readB64(f.thumb).catch(() => null) : null)))
      const data = await webTool<string>('contactSheet', {
        images, format: rollCameraFormat(camera, roll), stock: rollFilm(roll), options: { width: 2400, dark, marginRatio: 0.035 },
      }).catch(() => undefined)
      if (!data) return
      const u = writeBytes('sheets', `${roll.id}-inline-${Date.now()}.jpg`, b64ToBytes(data))
      const size = await Image.getSize(u).catch(() => ({ width: 3, height: 1 }))
      const next = { uri: u, aspect: size.width / Math.max(size.height, 1) }
      madeSheets.set(key, next)
      if (!cancelled) setMade(next)
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return (
    <View style={{ marginBottom: 12, zIndex: 5 }}>
      {!uri ? <View style={{ height: 160, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={c.muted} /></View>
        : <View style={{ marginHorizontal: -16 }}>{loupe ? <LoupeSheet uri={uri} diameter={200} inline />
          : <Image source={{ uri }} style={{ width: '100%', aspectRatio: aspect }} />}</View>}
    </View>
  )
}

/** 인화지 배경(흰/검정): 롤 화면·내보내기 같은 설정. 바뀌면 열린 화면 모두 따라간다 */
const sheetDarkListeners = new Set<(v: boolean) => void>()
export function useSheetDark(): [boolean, (v: boolean) => void] {
  const [dark, setDark] = useState(getPref<string>('contactSheetDark', '0') === '1')
  useEffect(() => { sheetDarkListeners.add(setDark); return () => { sheetDarkListeners.delete(setDark) } }, [])
  return [dark, (v) => { setPref('contactSheetDark', v ? '1' : '0'); sheetDarkListeners.forEach((f) => f(v)) }]
}

function PaperDot({ dark }: { dark: boolean }) {
  return <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: dark ? '#000' : '#fff', borderWidth: 1, borderColor: dark ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.25)' }} />
}

/** 롤 화면 보기 줄: 왼쪽 기본/밀착 인화지 (아이콘 두 개), 밀착 인화지일 때 오른쪽에 배경·루페 */
export function SheetViewBar({ sheetMode, onMode, loupe, onLoupe }: { sheetMode: boolean; onMode: (v: boolean) => void; loupe: boolean; onLoupe: (v: boolean) => void }) {
  const c = useTheme()
  const seg = (value: boolean, icon: string, label: string) => {
    const on = sheetMode === value
    return (
      <Pressable accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={() => { onMode(value); if (!value) onLoupe(false) }}
        style={{ width: 40, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.card : 'transparent', boxShadow: on ? '0px 1px 2px rgba(0,0,0,0.12)' : undefined }}>
        <Icon name={icon} size={value ? 15 : 16} color={on ? c.safelight : c.muted} />
      </Pressable>
    )
  }
  const chip = { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' } as const
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 32, marginBottom: 10 }}>
      <View style={{ flexDirection: 'row', gap: 2, padding: 2, borderRadius: 16, backgroundColor: c.fill }}>
        {seg(false, 'film', '기본')}
        {seg(true, 'grid', '밀착 인화지')}
      </View>
      {sheetMode ? (
        <Pressable accessibilityLabel="루페" accessibilityState={{ selected: loupe }} onPress={() => onLoupe(!loupe)} style={{ marginLeft: 'auto' }}>
          <LoupeFace on={loupe} size={32} />
        </Pressable>
      ) : null}
    </View>
  )
}

/** 루페 버튼 얼굴: 실제 루페 그림. 꺼짐은 흰 동그라미, 켜짐은 파란 유리 동그라미 (아이폰 LoupeIcon · 웹 LoupeFace와 같음) */
export function LoupeFace({ on, size }: { on: boolean; size: number }) {
  const icon = size * 0.66
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', overflow: 'visible',
      backgroundColor: '#fff', boxShadow: on ? '0 1px 8px rgba(31,112,230,0.35)' : '0 1px 5px rgba(0,0,0,0.14)' }}>
      {on ? (
        <Svg width={size} height={size} style={{ position: 'absolute' }}>
          <Defs><SvgLinear id="lpOn" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#6bc2ff" /><Stop offset="1" stopColor="#1f70e6" /></SvgLinear></Defs>
          <Rect x={0} y={0} width={size} height={size} rx={size / 2} fill="url(#lpOn)" stroke="rgba(255,255,255,0.45)" strokeWidth={0.8} />
        </Svg>
      ) : null}
      <View style={{ transform: [{ scale: on ? 1.06 : 1 }] }}>
        <SvgXml xml={LOUPE_SVG} width={icon} height={icon} />
      </View>
    </View>
  )
}
