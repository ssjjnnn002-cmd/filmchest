// 웹 styles.css의 기본 부품을 그대로 옮긴 것 (.section, .group, .row, .field, .toggle, .btn, .chip, .segmented, .search, .status ...)
import { Children, createContext, Fragment, isValidElement, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker'
import Slider from '@react-native-community/slider'
import { notifyFieldFocus } from './fieldFocus'
import { ActivityIndicator, Animated, Image, Pressable, ScrollView, View, type ImageSourcePropType, type TextInputProps, type ViewStyle } from 'react-native'
import { FullModal } from './overlay'
import { Text } from './text'
import { TextInput } from './textInput'
import { Icon } from './icons'
import { watchWork } from './core/work'
import { useTheme } from './theme'
import { SELF_DEV, statusName, type Camera, type FilmFormat, type RollStatus, filmPack } from './core/types'
import { formatInfo } from './core/types'
import type { FilmStock } from './core/films'
import { canisterShots } from './canisterShots'
import { modelShots } from './modelShots'
import { modelHash, profileFor } from './core/profiles'
import { b64ToBytes, filePath, fileSize, useCameraPhoto, writeBytes } from './files'
import { webTool } from './webTools'

/** .section: 위아래 22, 회색 제목(15/600), 아래 작은 설명 */
export function Section({ title, right, foot, warn, children, style }: {
  title?: string; right?: ReactNode; foot?: string; warn?: boolean; children: ReactNode; style?: ViewStyle
}) {
  const c = useTheme()
  return (
    <View style={[{ gap: 8, marginVertical: 11 }, style]}>
      {title || right ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, gap: 8 }}>
          <Text style={{ color: c.muted, fontSize: 17, fontWeight: '600', flexShrink: 1 }}>{title}</Text>
          {right}
        </View>
      ) : null}
      {children}
      {foot ? <Footnote warn={warn}>{foot}</Footnote> : null}
    </View>
  )
}

export function Footnote({ children, warn }: { children: ReactNode; warn?: boolean }) {
  const c = useTheme()
  return <Text style={{ color: warn ? c.warn : c.muted, fontSize: 13, lineHeight: 18, paddingHorizontal: 16 }}>{children}</Text>
}

/** .group: 흰 둥근 묶음. 줄 사이에 왼쪽 18 띄운 구분선 */
/** 묶음 안에 있는지 (웹 .suggest: 묶음 안 칩 줄은 여백·작은 회색 칩) */
const InGroup = createContext(false)
export function Group({ children, style, plain, inset }: { /** 구분선이 시작하는 자리 (사진 있는 줄은 글자부터, 아이폰과 같음) */ inset?: number; children: ReactNode; style?: ViewStyle; /** 구분선 없이 */ plain?: boolean }) {
  const c = useTheme()
  const items = Children.toArray(children).filter((x) => isValidElement(x) || typeof x === 'string')
  return (
    <InGroup.Provider value>
      <View style={[{ backgroundColor: c.cell, borderRadius: 26, overflow: 'hidden' }, style]}>
        {items.map((child, i) => (
          <Fragment key={i}>
            {i > 0 && !plain ? <Line inset={inset} /> : null}
            {child}
          </Fragment>
        ))}
      </View>
    </InGroup.Provider>
  )
}

/** 묶음 안 구분선 (여러 줄을 한 부품으로 넣을 때) */
export function Line({ inset = 16 }: { inset?: number }) {
  const c = useTheme()
  return <View style={{ height: 0.5, marginLeft: inset, marginRight: 16, backgroundColor: c.sep }} />
}

/** .row: 누를 수 있는 한 줄 */
export function Row({ children, onPress, onLongPress, accent, danger, chev, value, static: isStatic, style }: {
  children: ReactNode; onPress?: () => void; onLongPress?: () => void; accent?: boolean; danger?: boolean; chev?: boolean; value?: string; static?: boolean; style?: ViewStyle
}) {
  const c = useTheme()
  const color = danger ? c.danger : accent ? c.safelight : c.ink
  const body = (pressed: boolean) => (
    <View style={[{ minHeight: 52, paddingVertical: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12,
      backgroundColor: pressed ? c.fill : 'transparent' }, style]}>
      {typeof children === 'string' ? <Text style={{ flex: 1, fontSize: 17, color }}>{children}</Text> : children}
      {value ? <Text style={{ color: c.muted, fontSize: 17, textAlign: 'right', flexShrink: 1 }} numberOfLines={1}>{value}</Text> : null}
      {chev ? <Icon name="chev" size={18} color={c.faint} /> : null}
    </View>
  )
  if (!onPress || isStatic) return body(false)
  return <Pressable onPress={() => watchWork(onPress())} onLongPress={onLongPress} delayLongPress={450}>{({ pressed }) => body(pressed)}</Pressable>
}

/** 줄 안 글자 (웹 .row 안의 기본 글자) */
export function RowText({ children, color, sub, grow = true, lines = 1 }: { children: ReactNode; color?: string; sub?: string; grow?: boolean; lines?: number }) {
  const c = useTheme()
  return (
    <View style={{ flex: grow ? 1 : undefined, minWidth: 0 }}>
      <Text style={{ fontSize: 17, color: color ?? c.ink }} numberOfLines={lines}>{children}</Text>
      {sub ? <Text style={{ fontSize: 14, color: c.muted }} numberOfLines={1}>{sub}</Text> : null}
    </View>
  )
}

/** .field: 왼쪽 이름, 오른쪽 값. 여러 줄(또는 stack)이면 위에 작은 이름, 아래 입력 */
export function Field({ label, children, stack, suffix, prefix, ...input }: { label: string; children?: ReactNode; stack?: boolean; /** 입력 왼쪽에 늘 보이는 단위 (예: f/) */ prefix?: string; /** 입력 오른쪽에 늘 보이는 단위 (예: mm) */ suffix?: string } & TextInputProps) {
  const c = useTheme()
  const stacked = stack || input.multiline
  if (stacked) {
    return (
      <View style={{ minHeight: 52, paddingVertical: 8, paddingHorizontal: 16, gap: 4 }}>
        <Text style={{ fontSize: 13, color: c.muted }}>{label}</Text>
        {children ?? (
          <TextInput placeholderTextColor={c.faint} {...input} onFocus={(e) => { notifyFieldFocus(); input.onFocus?.(e) }}
            style={[{ fontSize: 17, color: c.ink, paddingVertical: 3, paddingHorizontal: 0 }, input.multiline ? { minHeight: 64, textAlignVertical: 'top', lineHeight: 23 } : null]} />
        )}
      </View>
    )
  }
  return (
    <View style={{ minHeight: 52, paddingVertical: 8, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Text style={{ fontSize: 17, color: c.ink, minWidth: 72, maxWidth: '45%' }} numberOfLines={1}>{label}</Text>
      <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-end', flexDirection: suffix || prefix ? 'row' : 'column', justifyContent: 'flex-end', gap: 4 }}>
        {prefix ? <Text style={{ fontSize: 17, color: c.muted, alignSelf: 'center' }}>{prefix}</Text> : null}
        {children ?? (
          <TextInput placeholderTextColor={c.faint} returnKeyType="done" submitBehavior="blurAndSubmit" {...input}
            onFocus={(e) => { notifyFieldFocus(); input.onFocus?.(e) }}
            style={{ alignSelf: 'stretch', flex: suffix && !prefix ? 1 : undefined, width: prefix ? 120 : undefined, fontSize: 17, color: c.ink, paddingVertical: 3, paddingHorizontal: 0, textAlign: 'right' }} />
        )}
        {suffix ? <Text style={{ fontSize: 17, color: c.muted, alignSelf: 'center' }}>{suffix}</Text> : null}
      </View>
    </View>
  )
}

/** 아이폰 Stepper 줄: 이름 · 값 · [− | +] */
export function StepRow({ label, value, onStep, lowDone, highDone, disabled, children }: {
  label: string; value?: string; onStep: (d: 1 | -1) => void; lowDone?: boolean; highDone?: boolean; disabled?: boolean; children?: ReactNode
}) {
  const c = useTheme()
  const btn = (sign: string, name: string, off: boolean | undefined, d: 1 | -1) => (
    <Pressable accessibilityLabel={`${label} ${name}`} disabled={off} onPress={() => onStep(d)} hitSlop={6}
      style={({ pressed }) => ({ flex: 1, height: 32, alignItems: 'center', justifyContent: 'center', opacity: off ? 0.3 : pressed ? 0.5 : 1 })}>
      <Text style={{ fontSize: 21, lineHeight: 26, color: c.ink }}>{sign}</Text>
    </Pressable>
  )
  return (
    <View style={{ minHeight: 52, paddingVertical: 8, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Text style={{ flex: 1, fontSize: 17, color: c.ink }} numberOfLines={1}>{label}</Text>
      {value !== undefined ? <Text numberOfLines={1} style={{ fontSize: 17, color: c.muted, fontVariant: ['tabular-nums'] }}>{value}</Text> : null}
      {children}
      <View style={{ width: 94, height: 32, borderRadius: 16, backgroundColor: c.fill, flexDirection: 'row', alignItems: 'center' }}>
        {btn('−', '줄이기', disabled || lowDone, -1)}
        <View style={{ width: 1, height: 18, backgroundColor: c.sep }} />
        {btn('+', '늘리기', disabled || highDone, 1)}
      </View>
    </View>
  )
}

/** .toggle: 이름 + 스위치 */
export function Toggle({ label, value, onChange, sub }: { label: string; value: boolean; onChange: (v: boolean) => void; sub?: string }) {
  const c = useTheme()
  return (
    <View style={{ minHeight: 52, paddingVertical: 10, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 17, color: c.ink }}>{label}</Text>
        {sub ? <Text style={{ fontSize: 14, color: c.muted }}>{sub}</Text> : null}
      </View>
      <IosSwitch value={value} onChange={onChange} />
    </View>
  )
}

/** 아이폰 모양 스위치 */
export function IosSwitch({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const c = useTheme()
  const v = useRef(new Animated.Value(value ? 1 : 0)).current
  useEffect(() => { Animated.spring(v, { toValue: value ? 1 : 0, stiffness: 320, damping: 24, mass: 0.7, useNativeDriver: false }).start() }, [value, v])
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: value }} onPress={() => onChange(!value)}>
      <Animated.View style={{ width: 62, height: 28, borderRadius: 14, backgroundColor: v.interpolate({ inputRange: [0, 1], outputRange: [c.dark ? 'rgb(70,66,62)' : 'rgb(200,198,194)', c.safelight], extrapolate: 'clamp' }) }}>
        <Animated.View style={{ position: 'absolute', top: 2, left: 2, width: 38, height: 24, borderRadius: 12, backgroundColor: '#fff', boxShadow: '0px 2px 6px rgba(0,0,0,0.15)', transform: [{ translateX: Animated.multiply(v, 20) }] }} />
      </Animated.View>
    </Pressable>
  )
}

/** .btn */
export function Btn({ label, onPress, kind, size, block, disabled, icon, light }: {
  label: string; onPress: () => void; kind?: 'primary' | 'soft' | 'ghost' | 'danger'; size?: 'small' | 'large' | 'stack' | 'card' | 'next' | 'save'; block?: boolean; disabled?: boolean; icon?: string; /** 덜 강조하는 버튼 (보통 굵기) */ light?: boolean
}) {
  const c = useTheme()
  const bg = kind === 'primary' ? c.safelight : kind === 'soft' ? c.soft : kind === 'ghost' || kind === 'danger' ? 'transparent' : c.fill
  const color = kind === 'primary' ? '#fff' : kind === 'soft' || kind === 'ghost' ? c.safelight : kind === 'danger' ? c.danger : c.ink
  const height = size === 'large' ? 54 : size === 'stack' ? 50 : size === 'small' ? 32 : size === 'card' || size === 'save' ? 34 : size === 'next' ? 46 : 40
  return (
    <Pressable disabled={disabled} onPress={() => watchWork(onPress())} style={({ pressed }) => ({
      height, paddingHorizontal: kind === 'ghost' ? 8 : size === 'small' || size === 'card' ? 12 : 18, borderRadius: size === 'large' || size === 'stack' ? 16 : 999,
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: bg,
      alignSelf: block ? 'stretch' : 'auto', flex: block ? undefined : undefined,
      opacity: disabled ? 0.4 : 1, transform: [{ scale: pressed && !disabled ? 0.97 : 1 }],
    })}>
      {icon ? <Icon name={icon} size={18} color={color} /> : null}
      <Text style={{ color, fontSize: size === 'large' || size === 'next' || size === 'save' ? 17 : size === 'stack' ? 16 : size === 'small' && kind !== 'ghost' ? 14 : 15, fontWeight: light ? '400' : size === 'save' ? '700' : '600', includeFontPadding: false }} numberOfLines={1}>{label}</Text>
    </Pressable>
  )
}

/** .chip */
export function Chip({ label, active, icon, chevron, onPress, flat: flatProp, soft }: {
  /** 묶음 안에서 하나 고르기 (아이폰 .bordered: 고르면 연한 강조색) */ soft?: boolean
  label: string; active?: boolean; icon?: string; chevron?: boolean; onPress: () => void; flat?: boolean
}) {
  const groupFlat = useContext(ChipsFlat)
  const flat = flatProp ?? groupFlat
  const c = useTheme()
  if (soft) return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ height: 34, paddingHorizontal: 12, borderRadius: 17, justifyContent: 'center', backgroundColor: active ? c.soft : c.fill, opacity: pressed ? 0.6 : 1 })}>
      <Text numberOfLines={1} style={{ color: active ? c.safelight : c.muted, fontSize: 17 }}>{label}</Text>
    </Pressable>
  )
  const color = active ? '#fff' : c.ink
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({
      height: 32, paddingHorizontal: 12, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 5,
      backgroundColor: active ? c.safelight : flat ? c.fill : c.cell, opacity: pressed ? 0.8 : 1,
      borderWidth: flat || active ? 0 : 0.5, borderColor: c.sep,
    })}>
      {icon ? <Icon name={icon} size={16} color={color} /> : null}
      <Text style={{ color, fontSize: flat ? 14 : 15, fontWeight: '500' }} numberOfLines={1}>{label}</Text>
      {chevron ? <Icon name="chevDown" size={12} color={color} /> : null}
    </Pressable>
  )
}

/** 이름 알약과 × 알약 (추천·붙인 태그. 아이폰과 같은 모양) */
export function TagPill({ label, active, onPress, onRemove, removeLabel }: { label: string; active?: boolean; onPress: () => void; onRemove: () => void; removeLabel: string }) {
  const c = useTheme()
  const color = active ? c.safelight : c.muted
  const pill = { height: 28, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? c.soft : c.fill } as const
  return (
    <View style={{ flexDirection: 'row', gap: 2 }}>
      <Pressable onPress={onPress} style={{ ...pill, paddingHorizontal: 10 }}><Text numberOfLines={1} style={{ color, fontSize: 15 }}>{label}</Text></Pressable>
      <Pressable onPress={onRemove} hitSlop={6} accessibilityLabel={removeLabel} style={{ ...pill, width: 32 }}><Icon name="close" size={13} color={color} /></Pressable>
    </View>
  )
}

export function Chips({ children }: { children: ReactNode }) {
  const inGroup = useContext(InGroup)
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}
      contentContainerStyle={inGroup ? { gap: 8, paddingHorizontal: 16, paddingVertical: 12 } : { gap: 8, paddingHorizontal: 2, paddingTop: 2, paddingBottom: 4 }}>
      <ChipsFlat.Provider value={inGroup}>{children}</ChipsFlat.Provider>
    </ScrollView>
  )
}
/** 묶음 안 칩 줄의 칩은 웹 .suggest .chip처럼 낮고 회색 */
const ChipsFlat = createContext(false)

/** .segmented: 선택 표시가 미끄러진다 */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const c = useTheme()
  const index = Math.max(0, options.findIndex(([id]) => id === value))
  const slide = useRef(new Animated.Value(index)).current
  const [w, setW] = useState(0)
  useEffect(() => { Animated.spring(slide, { toValue: index, stiffness: 280, damping: 24, mass: 0.8, useNativeDriver: true }).start() }, [index, slide])
  const cell = w ? (w - 4) / options.length : 0
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', backgroundColor: c.fill, borderRadius: 999, padding: 2 }}>
      {cell ? <Animated.View style={{ position: 'absolute', top: 2, bottom: 2, left: 2, width: cell, borderRadius: 999, backgroundColor: c.dark ? '#69696E' : c.cell, boxShadow: '0px 1px 5px rgba(0,0,0,0.08)', transform: [{ translateX: Animated.multiply(slide, cell) }] }} /> : null}
      {options.map(([id, name]) => (
        <Pressable key={id} onPress={() => onChange(id)} style={{ flex: 1, minWidth: 0, height: 28, alignItems: 'center', justifyContent: 'center' }}>
          <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: id === value ? '600' : '500', color: c.ink }}>{name}</Text>
        </Pressable>
      ))}
    </View>
  )
}

/** .search */
export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const c = useTheme()
  return (
    <View style={{ height: 38, borderRadius: 12, backgroundColor: c.card, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 6 }}>
      <Icon name="search" size={20} color={c.muted} />
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={c.faint}
        style={{ flex: 1, minWidth: 0, fontSize: 17, color: c.ink, padding: 0 }} returnKeyType="search" />
    </View>
  )
}

const statusTone: Record<RollStatus, 'safelight' | 'warn' | 'blue' | 'good'> = {
  loaded: 'safelight', finished: 'warn', atLab: 'blue', imported: 'good',
}
/** .status */
export function StatusBadge({ status, lab }: { status: RollStatus; lab?: string }) {
  const c = useTheme()
  const color = c[statusTone[status]]
  return (
    <View style={{ borderRadius: 999, paddingHorizontal: 7, paddingVertical: 3, backgroundColor: `${color}26` }}>
      <Text numberOfLines={1} style={{ color, fontSize: 11, fontWeight: '600' }}>{status === 'atLab' && lab === SELF_DEV ? SELF_DEV : statusName[status]}</Text>
    </View>
  )
}

/** .progress */
export function Progress({ done, total }: { done: number; total: number }) {
  const c = useTheme()
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: c.fill, overflow: 'hidden' }}>
      <View style={{ width: `${(done / Math.max(total, 1)) * 100}%`, height: '100%', backgroundColor: c.safelight }} />
    </View>
  )
}

export function Sub({ children, lines, small }: { children: ReactNode; lines?: number; small?: boolean }) {
  const c = useTheme()
  return <Text style={{ fontSize: small ? 12 : 14, color: c.muted }} numberOfLines={lines}>{children}</Text>
}

/** .empty */
export function Empty({ icon = 'film', title, children }: { icon?: string; title: string; children?: ReactNode }) {
  const c = useTheme()
  return (
    <View style={{ alignItems: 'center', gap: 10, paddingVertical: 64, paddingHorizontal: 16 }}>
      {icon ? <Icon name={icon} size={40} color={c.muted} /> : null}
      <Text style={{ color: c.ink, fontSize: 20, fontWeight: '700', textAlign: 'center' }}>{title}</Text>
      {children}
    </View>
  )
}

export function EmptyText({ children }: { children: ReactNode }) {
  const c = useTheme()
  return <Text style={{ color: c.muted, fontSize: 17, lineHeight: 23, textAlign: 'center' }}>{children}</Text>
}

/** .skeleton */
export function Skeleton({ height }: { height: number }) {
  const c = useTheme()
  return <View style={{ height, borderRadius: 12, backgroundColor: c.fill }} />
}

export function Spinner() {
  const c = useTheme()
  return <ActivityIndicator color={c.muted} />
}

/** .card */
export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const c = useTheme()
  return (
    <View style={[{ backgroundColor: c.card, borderRadius: 22, padding: 14, gap: 10, minWidth: 0,
      boxShadow: c.shadow }, style]}>
      {children}
    </View>
  )
}

/** 필름 통 그림 (웹 canister.ts를 미리 그려 둔 것). 목록에 없는 필름은 색 상자. */
export function Canister({ film, format = '135', size = 48, cover, fill, thumb }: { film?: FilmStock; format?: FilmFormat; size?: number; /** 썸네일처럼 칸 너비에 꽉 채운다 (웹과 같음) */ cover?: boolean; /** 부모가 정한 칸을 빈틈 없이 채운다 (롤 카드 썸네일) */ fill?: boolean; /** 목록 썸네일 [너비, 높이]: 그 칸을 꽉 채운다 */ thumb?: [number, number] }) {
  const c = useTheme()
  if (!film) return <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}><Icon name="film" size={size * 0.6} color={c.muted} /></View>
  // 목록에 있는 필름은 미리 그려 둔 상자 그림 (웹과 같은 그림), 직접 만든 필름은 웹 그림을 그 자리에서 그린다
  const pack = filmPack(format)
  const k = pack === 'roll' ? '120' : format === '110' ? '110' : format === 'sheet-45' ? '45' : format === 'sheet-810' ? '810' : pack === 'instant' ? 'inst' : '135'
  const baked = canisterShots[`${film.id}-${k}`]
  if (!baked) return <DrawnCanister film={film} format={format} size={size} cover={cover} fill={fill} thumb={thumb} />
  return <BoxImage src={baked} name={film.name} size={size} cover={cover} fill={fill} thumb={thumb} />
}

/** 필름 상자 그림을 칸 모양대로 놓는다 (미리 그린 것·직접 만든 필름 모두 같게) */
function BoxImage({ src, name, size, cover, fill, thumb }: { src?: ImageSourcePropType; name: string; size: number; cover?: boolean; fill?: boolean; thumb?: [number, number] }) {
  const c = useTheme()
  // 칸보다 조금 크게 놓고 칸에서 자른다: 화면 배율이 달라도 가장자리에 틈이 안 보인다 (웹·아이폰과 같음)
  const art = src ? <Image source={src} resizeMode="cover" fadeDuration={0} style={{ position: 'absolute', left: '-2%', top: '-2%', width: '104%', height: '104%' }} accessibilityLabel={name} /> : null
  if (thumb) return <View style={{ width: thumb[0], height: thumb[1], borderRadius: thumb[0] > 70 ? 10 : 6, overflow: 'hidden', backgroundColor: src ? undefined : c.fill }}>{art}</View>
  if (fill) return <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, overflow: 'hidden' }}>{art}</View>
  if (cover) return <View style={{ alignSelf: 'stretch', aspectRatio: 1.6, borderRadius: 8, overflow: 'hidden' }}>{art}</View>
  return (
    <View style={{ width: size, height: size, justifyContent: 'center' }}>
      <View style={{ width: size, height: size / 1.6, borderRadius: Math.max(1.5, size * 0.045), overflow: 'hidden' }}>
        {art}
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: Math.max(1.5, size * 0.045), borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.12)' }} />
      </View>
    </View>
  )
}

// 직접 추가한 필름: 웹 canister.ts로 그린 그림
const drawn = new Map<string, string>()
function DrawnCanister({ film, format, ...box }: { film: FilmStock; format: FilmFormat; size: number; cover?: boolean; fill?: boolean; thumb?: [number, number] }) {
  const key = `box|${film.id}|${film.name}|${film.iso}|${film.style.body}|${format}`
  const [uri, setUri] = useState(drawn.get(key))
  useEffect(() => {
    if (drawn.has(key)) { setUri(drawn.get(key)); return }
    let live = true
    webTool<string>('canister', { stock: film, format, size: 360 }).then((u) => { drawn.set(key, u); if (live) setUri(u) }).catch(() => {})
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return <BoxImage src={uri ? { uri } : undefined} name={film.name} {...box} />
}

/** 렌즈 기본 모형 그림 (사진이 없는 렌즈, 웹과 같은 그림) */
const lensShots = new Map<string, string>()
/** 렌즈 그림 모양을 바꾸면 올린다 (남겨 둔 그림을 새로 그리게) */
const LENS_DRAWING = 1
const keyHash = (s: string) => { let a = 5381, b = 52711; for (let i = 0; i < s.length; i++) { a = (a * 33) ^ s.charCodeAt(i); b = (b * 31) ^ s.charCodeAt(i) } return (a >>> 0).toString(36) + (b >>> 0).toString(36) }
const savedDrawing = (name: string) => { const uri = filePath('drawings', name); return fileSize(uri) > 0 ? uri : undefined }
export function LensPicture({ brand, model, mount, width, height }: { brand: string; model: string; mount?: string; width: number | `${number}%`; height: number }) {
  const key = `${brand}|${model}|${mount ?? ''}`
  const name = `lens-${keyHash(`${LENS_DRAWING}|${key}`)}.png`
  const [uri, setUri] = useState(() => lensShots.get(key) ?? savedDrawing(name))
  useEffect(() => {
    const had = lensShots.get(key) ?? savedDrawing(name)
    if (had) { lensShots.set(key, had); setUri(had); return }
    let live = true
    webTool<string>('lensShot', { brand, model, mount: mount ?? '' }).then((u) => {
      let kept = u
      try { kept = writeBytes('drawings', name, b64ToBytes(u.slice(u.indexOf(',') + 1))) } catch { /* 저장 못 하면 이번에만 */ }
      lensShots.set(key, kept); if (live) setUri(kept)
    }).catch(() => {})
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return uri ? <Image source={{ uri }} resizeMode="contain" style={{ width, height }} accessibilityLabel="렌즈 그림" /> : <View style={{ width, height }} />
}

/** 카메라 대표 모습: 기기 파일로 둔 사진 → 기본 3D 모형 정지 이미지 */
export function CameraCover({ camera, height = 110, fill }: { camera: Camera; height?: number; fill?: boolean }) {
  const wantPhoto = !!(camera.hasPhoto || camera.photo)
  const photo = useCameraPhoto(camera.id, wantPhoto)
  const hash = modelHash(profileFor(camera.brand, camera.model, camera.style))
  const model = modelShots[hash] ?? modelShots[modelHash(profileFor('', '', camera.style))]
  if (photo) {
    return <CoverPhoto uri={photo} height={height} camera={camera} fill={fill} />
  }
  if (model) return <Image source={model} resizeMode="contain" style={{ width: '100%', height }} />
  return <View style={{ height, alignItems: 'center', justifyContent: 'center' }}><Spinner /></View>
}

function CoverPhoto({ uri, height, camera, fill }: { uri: string; height: number; camera: Camera; fill?: boolean }) {
  const [w, setW] = useState(0)
  const scale = camera.photoScale ?? 1
  // 칸을 꽉 채운 사진은 옮겨도 가장자리에 빈틈이 생기지 않게 확대한 만큼만 옮긴다 (세 앱 같음)
  const room = fill ? Math.max(0, scale - 1) / 2 : Infinity
  const shift = (v = 0) => Math.max(-room, Math.min(room, v))
  return (
    <View style={{ width: '100%', height, overflow: 'hidden' }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <Image source={{ uri }} resizeMode={fill ? 'cover' : 'contain'} style={{ width: '100%', height,
        transform: [{ translateX: shift(camera.photoOffsetX) * w }, { translateY: shift(camera.photoOffsetY) * height }, { scale }] }} />
    </View>
  )
}

/** 웹 <select class="input">: 오른쪽 회색 글자, 누르면 목록 창 */
export function Select<T extends string>({ value, options, onChange, color, title }: {
  value: T; options: [T, string][]; onChange: (v: T) => void; color?: string; title?: string
}) {
  const c = useTheme()
  const [open, setOpen] = useState(false)
  const name = options.find(([k]) => k === value)?.[1] ?? ''
  return (
    <>
      <Pressable onPress={() => setOpen(true)} hitSlop={8} style={{ alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 4 }}>
        <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 17, color: color ?? c.safelight, textAlign: 'right' }}>{name}</Text>
        <Icon name="chevUpDown" size={16} color={color ?? c.safelight} />
      </Pressable>
      {open ? <OptionsModal title={title} value={value} options={options} onPick={(k) => { setOpen(false); onChange(k) }} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

const pad2 = (n: number) => String(n).padStart(2, '0')
/** 웹 <input type="date|datetime-local">: 값 글자, 누르면 안드로이드 날짜·시간 창 */
export function DateInput({ value, onChange, time, min, max }: { value: number; onChange: (ms: number) => void; time?: boolean; min?: number; max?: number }) {
  const c = useTheme()
  const d = new Date(value)
  const text = `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.${time ? ` ${d.getHours() < 12 ? '오전' : '오후'} ${pad2(((d.getHours() + 11) % 12) + 1)}:${pad2(d.getMinutes())}` : ''}`
  const open = () => {
    DateTimePickerAndroid.open({
      value: d, mode: 'date', minimumDate: min ? new Date(min) : undefined, maximumDate: max ? new Date(max) : undefined,
      onChange: (e, picked) => {
        if (e.type !== 'set' || !picked) return
        if (!time) { const x = new Date(picked); x.setHours(12, 0, 0, 0); onChange(x.getTime()); return }
        DateTimePickerAndroid.open({
          value: picked, mode: 'time',
          onChange: (e2, t) => {
            const x = new Date(picked)
            if (e2.type === 'set' && t) x.setHours(t.getHours(), t.getMinutes(), 0, 0)
            else x.setHours(d.getHours(), d.getMinutes(), 0, 0)
            onChange(x.getTime())
          },
        })
      },
    })
  }
  return (
    <Pressable onPress={open} hitSlop={8} style={{ alignSelf: 'flex-end', minHeight: 34, paddingHorizontal: 12, borderRadius: 999, backgroundColor: c.fill, justifyContent: 'center' }}>
      <Text numberOfLines={1} style={{ fontSize: 17, color: c.ink }}>{text}</Text>
    </Pressable>
  )
}

/** .slider */
export function RangeSlider({ value, min, max, step, onChange }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  const c = useTheme()
  return <Slider style={{ flex: 1, minWidth: 0, height: 32 }} value={value} minimumValue={min} maximumValue={max} step={step}
    onValueChange={onChange} minimumTrackTintColor={c.safelight} maximumTrackTintColor={c.fill} thumbTintColor={c.dark ? '#ddd' : '#fff'} />
}

/** 목록 창 (웹 <select>를 눌렀을 때 뜨는 목록) */
export function OptionsModal<T extends string>({ title, value, options, onPick, onClose }: {
  title?: string; value: T; options: [T, string][]; onPick: (v: T) => void; onClose: () => void
}) {
  const c = useTheme()
  return (
    <FullModal transparent visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.3)', justifyContent: 'center', padding: 32 }}>
        <View style={{ backgroundColor: c.cell, borderRadius: 22, overflow: 'hidden', maxHeight: '80%' }}>
          {title ? <Text style={{ fontSize: 15, fontWeight: '600', color: c.muted, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 6 }}>{title}</Text> : null}
          <ScrollView>
            {options.map(([k, label], i) => (
              <Pressable key={k || '_'} onPress={() => onPick(k)}
                style={({ pressed }) => ({ minHeight: 52, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12,
                  backgroundColor: pressed ? c.fill : 'transparent', borderTopWidth: i ? 0.5 : 0, borderTopColor: c.sep })}>
                <Text style={{ flex: 1, fontSize: 17, color: c.ink }}>{label}</Text>
                {k === value ? <Icon name="check" size={20} color={c.safelight} /> : null}
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Pressable>
    </FullModal>
  )
}
