// 웹 ui/Darkroom.tsx · 아이폰 DarkroomSaveView와 같음
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Animated, Easing, Image, Modal, Platform, View, useWindowDimensions } from 'react-native'
import { Icon } from './icons'
import { Text } from './text'

/** 색을 곱하는 기능은 안드로이드 10부터. 그 아래에서는 붉은 막이 화면을 통째로 덮으니 옅게 깐다 */
const canMultiply = Platform.OS !== 'android' || Platform.Version >= 29

/** 저장하는 동안: 암실 안전등 아래에서 인화지에 사진이 서서히 떠오르고, 다 끝나면 불이 켜진다.
 *  저장 속도와 상관없이 한 장씩 천천히 보여 주고, 빠르면 가장 최근에 저장된 컷으로 건너뛴다.
 *  사진을 보여 줄 수 없으면(TIFF 등) 가운데에 몇 %인지 크게 띄운다. 까만 화면만 남지 않게 */
export function DarkroomSave({ frames, done, total, finished, onLightsOn, label = '사진 저장 중' }: {
  frames: string[]; done: number; total: number; finished: boolean; onLightsOn: () => void; label?: string
}) {
  const [phase, setPhase] = useState<'dark' | 'safelight' | 'lights'>('dark')
  /** 지금 보이는 인화지와, 뒤에서 읽는 중인 다음 컷. 다 읽힌 다음에 바꿔야 저장이 바쁠 때 빈 화면이 되지 않는다 */
  const [pic, setPic] = useState<number>()
  const [next, setNext] = useState<number>()
  const settle = useRef<(ok: boolean) => void>(() => {})
  const live = useRef({ done, total, finished, onLightsOn })
  live.current = { done, total, finished, onLightsOn }
  const room = useRef(new Animated.Value(0)).current // 0 검정 → 1 붉은 방
  const tint = useRef(new Animated.Value(canMultiply ? 1 : 0.25)).current // 안전등 빛 (불 켜면 0)

  useEffect(() => {
    let cancelled = false
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    let at = 0
    const show = async (i: number) => {
      at = i
      setNext(i)
      const ok = await Promise.race([new Promise<boolean>((res) => { settle.current = res }), wait(8000).then(() => undefined)])
      if (cancelled) return
      if (ok) setPic(i)
      else if (ok === false) setPic(undefined) // 그릴 수 없는 사진. 늦는 것뿐이면 지금 사진을 그대로 둔다
      setNext(undefined)
    }
    ;(async () => {
      await wait(350)
      if (cancelled) return
      setPhase('safelight')
      Animated.timing(room, { toValue: 1, duration: 800, useNativeDriver: false }).start()
      await show(0)
      while (!cancelled) {
        await wait(1500)
        const L = live.current
        const last = Math.max(0, L.total - 1)
        const target = L.finished ? last : Math.min(Math.max(0, L.done - 1), last)
        if (target > at) await show(target)
        else if (L.finished) break
      }
      await wait(1300)
      if (cancelled) return
      setPhase('lights')
      Animated.parallel([
        Animated.timing(room, { toValue: 0, duration: 900, useNativeDriver: false }),
        Animated.timing(tint, { toValue: 0, duration: 900, useNativeDriver: false }),
      ]).start()
      await wait(1500)
      if (!cancelled) live.current.onLightsOn()
    })()
    return () => { cancelled = true }
  }, [])

  const { width } = useWindowDimensions()
  const count = Math.min(done, total)
  const bg = room.interpolate({ inputRange: [0, 1], outputRange: ['#000000', '#330603'] })
  return (
    <Modal visible transparent statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={() => {}}>
      <Animated.View style={{ flex: 1, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}
        accessibilityLiveRegion="polite" accessibilityLabel={phase === 'lights' ? `${total}장 저장 완료` : `저장 중, ${Math.min(done, total)} / ${total}`}>
        {[pic, next].map((i) => (i !== undefined && frames[i] ? <Print key={i} uri={frames[i]} onReady={(ok) => settle.current(ok)} /> : null))}
        {/* 안전등: 붉은 빛을 곱해 사진도 붉게 */}
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgb(255,77,51)', mixBlendMode: 'multiply', opacity: tint }} />
        {pic === undefined ? (
          <View pointerEvents="none" style={{ position: 'absolute', alignItems: 'center', gap: 18 }}>
            {phase === 'lights' ? <Icon name="check" size={64} color="#fff" /> : (
              <>
                <ActivityIndicator size="large" color="#fff" />
                <Text style={{ fontSize: 44, fontWeight: '700', fontVariant: ['tabular-nums'], color: '#fff' }}>{Math.round(count / Math.max(total, 1) * 100)}%</Text>
              </>
            )}
          </View>
        ) : null}
        <View pointerEvents="none" style={{ position: 'absolute', bottom: 48, width: Math.min(width * 0.56, 260), alignItems: 'center', gap: 10 }}>
          {phase !== 'lights' ? (
            <>
              <Text style={{ fontSize: 17, fontWeight: '600', color: 'rgb(255,150,120)' }}>{label}</Text>
              <View style={{ alignSelf: 'stretch', height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.15)' }}>
                <View style={{ width: `${count / Math.max(total, 1) * 100}%`, height: '100%', backgroundColor: 'rgb(255,150,120)' }} />
              </View>
            </>
          ) : null}
          <Text style={{ fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'], color: phase === 'lights' ? 'rgba(255,255,255,0.85)' : 'rgb(255,150,120)' }}>
            {phase === 'lights' ? `${total}장 저장 완료` : `${count} / ${total}`}
          </Text>
        </View>
      </Animated.View>
    </Modal>
  )
}

/** 인화지 한 장: 흰 종이에서 사진이 서서히 짙어진다 */
function Print({ uri, onReady }: { uri: string; onReady: (ok: boolean) => void }) {
  const { width } = useWindowDimensions()
  const w = Math.min(width - 64, 460)
  const [aspect, setAspect] = useState(1.5)
  const rise = useRef(new Animated.Value(0)).current
  const develop = useRef(new Animated.Value(0)).current
  useEffect(() => {
    Image.getSize(uri, (a, b) => b && setAspect(a / b), () => {})
  }, [uri])
  // 사진이 읽힌 다음에 인화지를 올린다. 못 읽으면 인화지 없이 % 화면
  const ready = () => {
    onReady(true)
    Animated.spring(rise, { toValue: 1, useNativeDriver: true, speed: 9, bounciness: 4 }).start()
    Animated.timing(develop, { toValue: 1, duration: 1400, easing: Easing.out(Easing.quad), useNativeDriver: true }).start()
  }
  const inner = w * 0.86
  return (
    <Animated.View style={{ position: 'absolute', width: w, paddingTop: w * 0.07, paddingBottom: w * 0.07, alignItems: 'center', backgroundColor: '#fff', boxShadow: '0 6px 20px rgba(0,0,0,0.35)',
      opacity: rise, transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [300, 0] }) }] }}>
      <View style={{ width: inner, height: inner / aspect }}>
        <Animated.Image source={{ uri }} onLoad={ready} onError={() => onReady(false)} fadeDuration={0} resizeMode="contain" resizeMethod="resize" style={{ width: inner, height: inner / aspect, opacity: develop }} />
        {/* 덜 현상된 동안 흐릿하게 (밝은 막이 걷힌다) */}
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#fff', opacity: develop.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }) }} />
      </View>
      <View style={{ height: w * 0.07 }} />
    </Animated.View>
  )
}
