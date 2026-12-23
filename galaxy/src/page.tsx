// 웹 PageHeader + .page: 위에 동그란 유리 버튼, 아래 큰 제목. 스크롤하면 가운데 작은 제목.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Animated, Pressable, View, type ScrollView } from 'react-native'
import { Text } from './text'
import { dismissOnTap, useScrollFocusedField } from './overlay'
import { Glass } from './glass'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Icon } from './icons'
import { useTheme } from './theme'

/** 화면마다 보던 스크롤 위치, 같은 탭 다시 누르면 맨 위로 */
export interface PageScroll {
  key: string
  saved: Map<string, number>
  toTop: Set<() => void>
}
/** 창 안에서 옆으로 넘어온 화면이면 큰 제목 없이 가운데 작은 제목 (웹 EmbeddedPage와 같음) */
export const EmbeddedPage = createContext(false)
export const PageScrollContext = createContext<PageScroll | null>(null)

/** .glass-btn */
export function GlassBtn({ icon, label, onPress, prominent, back, disabled }: {
  icon?: string; label?: string; onPress: () => void; prominent?: boolean; back?: boolean; disabled?: boolean
}) {
  const c = useTheme()
  const color = prominent ? '#fff' : back ? c.ink : c.safelight
  return (
    <Pressable disabled={disabled} onPress={onPress} accessibilityLabel={label} style={({ pressed }) => ({
      height: 44, minWidth: 44, width: icon ? 44 : undefined,
      paddingHorizontal: icon ? 0 : 14, borderRadius: 22, flexDirection: 'row', gap: 4,
      alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
      backgroundColor: prominent ? c.safelight : c.glass, borderWidth: prominent ? 0 : 0.5, borderColor: c.glassLine,
      boxShadow: prominent ? undefined : c.shadowGlass,
      opacity: disabled ? 0.4 : 1, transform: [{ scale: pressed && !disabled ? 0.94 : 1 }],
    })}>
      {icon ? <Icon name={icon} size={27} color={color} /> : null}
      {label && !icon ? <Text style={{ color, fontSize: 17, fontWeight: prominent ? '600' : '500' }}>{label}</Text> : null}
    </Pressable>
  )
}

/** .glass-group: 오른쪽 위 버튼 여러 개를 한 캡슐에 */
export function GlassGroup({ items }: { items: { icon: string; label: string; onPress: () => void }[] }) {
  const c = useTheme()
  return (
    <View style={{ height: 44, borderRadius: 22, paddingHorizontal: 4, flexDirection: 'row', backgroundColor: c.glass,
      borderWidth: 0.5, borderColor: c.glassLine, boxShadow: c.shadowGlass }}>
      {items.map((it) => (
        <Pressable key={it.label} accessibilityLabel={it.label} onPress={it.onPress}
          style={({ pressed }) => ({ width: 48, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1, transform: [{ scale: pressed ? 0.88 : 1 }] })}>
          <Icon name={it.icon} size={27} color={c.safelight} />
        </Pressable>
      ))}
    </View>
  )
}

/** 화면 하나: 머리 + 스크롤 내용. 내용 좌우 16 여백, 아래는 탭바 자리. */
export function Page({ title, onBack, left, actions, large: wantLarge = true, children, footer, scrollRef, onScrollY, overlay }: {
  title: string; onBack?: () => void; left?: ReactNode; actions?: ReactNode; large?: boolean; children: ReactNode; footer?: ReactNode
  /** 화면이 직접 스크롤을 옮길 때 (롤 보관함 전체 보기의 날짜 막대) */
  scrollRef?: RefObject<ScrollView | null>
  onScrollY?: (y: number) => void
  /** 스크롤과 상관없이 화면 위에 떠 있는 것 */
  overlay?: ReactNode
}) {
  const c = useTheme()
  const embedded = useContext(EmbeddedPage)
  const large = wantLarge && !embedded
  const safe = useSafeAreaInsets()
  const insets = embedded ? { ...safe, top: 10 } : safe
  const pageScroll = useContext(PageScrollContext)
  const scroll = embedded ? null : pageScroll
  const own = useRef<ScrollView>(null)
  const ref = (scrollRef ?? own) as RefObject<ScrollView>
  useScrollFocusedField(ref)
  const y = useRef(new Animated.Value(0)).current
  // 큰 제목은 버튼 밑으로 들어가며 사라지고, 그만큼 머리 바탕과 작은 제목이 나타난다 (아이폰과 같음)
  const fade = (from: number, to: number, a: number, b: number) => y.interpolate({ inputRange: [from, to], outputRange: [a, b], extrapolate: 'clamp' })
  const barIn = large ? fade(4, 28, 0, 1) : 1
  const smallIn = large ? fade(38, 54, 0, 1) : 1
  const largeOut = fade(16, 44, 1, 0)
  // 작은 제목은 양쪽 버튼 가운데 넓은 쪽만큼 비워 늘 화면 한가운데에 둔다
  const [sides, setSides] = useState({ l: 44, r: 44 })
  const sideW = Math.max(sides.l, sides.r) + 24
  useEffect(() => {
    const start = scroll?.saved.get(scroll.key) ?? 0
    if (start > 0) requestAnimationFrame(() => ref.current?.scrollTo({ y: start, animated: false }))
    if (!scroll) return
    const top = () => ref.current?.scrollTo({ y: 0, animated: true })
    scroll.toTop.add(top)
    return () => { scroll.toTop.delete(top) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const head = insets.top + 6 + 44 + 8
  return (
    <View {...dismissOnTap} style={{ flex: 1, backgroundColor: c.paper }}>
      <Animated.ScrollView ref={ref as never} keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y } } }], {
          useNativeDriver: true,
          listener: (e: { nativeEvent: { contentOffset: { y: number } } }) => {
            const v = e.nativeEvent.contentOffset.y
            if (scroll) scroll.saved.set(scroll.key, v)
            onScrollY?.(v)
          },
        })}
        contentContainerStyle={{ paddingTop: head, paddingHorizontal: 16, paddingBottom: 110 + insets.bottom }}>
        {large ? <Animated.View style={{ opacity: largeOut }}><Text style={{ fontSize: 34, fontWeight: '700', letterSpacing: -0.7, color: c.ink, paddingTop: 4, paddingHorizontal: 2, paddingBottom: 10 }}>{title}</Text></Animated.View> : null}
        {children}
      </Animated.ScrollView>
      <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top + 6, paddingBottom: 8, paddingHorizontal: 16 }}>
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: barIn }}>
          <Glass intensity={30} tint={c.dark ? 'dark' : 'light'} style={{ flex: 1, backgroundColor: c.paper }} />
        </Animated.View>
        <View pointerEvents="box-none" style={{ height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Animated.View pointerEvents="none" style={{ position: 'absolute', left: sideW - 16, right: sideW - 16, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', opacity: smallIn }}>
            <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>{title}</Text>
          </Animated.View>
          <View onLayout={(e) => { const l = Math.round(e.nativeEvent.layout.width); setSides((s) => s.l === l ? s : { ...s, l }) }} style={{ flexDirection: 'row', gap: 8 }}>
            {onBack ? <GlassBtn icon="back" label="뒤로" back onPress={onBack} /> : null}
            {left}
          </View>
          <View onLayout={(e) => { const r = Math.round(e.nativeEvent.layout.width); setSides((s) => s.r === r ? s : { ...s, r }) }} style={{ flexDirection: 'row', gap: 8 }}>{actions}</View>
        </View>
      </View>
      {overlay}
      {footer}
    </View>
  )
}
