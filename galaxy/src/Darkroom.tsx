// 웹 ui/Darkroom.tsx · 아이폰 DarkroomSaveView와 같음
import { useEffect, useRef, useState } from 'react'
import { Animated, Easing, Image, Modal, View, useWindowDimensions } from 'react-native'
import { Text } from './text'

/** 저장하는 동안: 암실 안전등 아래에서 인화지에 사진이 서서히 떠오르고, 다 끝나면 불이 켜진다.
 *  저장 속도와 상관없이 한 장씩 천천히 보여 주고, 빠르면 가장 최근에 저장된 컷으로 건너뛴다 */
export function DarkroomSave({ frames, done, total, finished, onLightsOn }: {
  frames: string[]; done: number; total: number; finished: boolean; onLightsOn: () => void
}) {
  const [phase, setPhase] = useState<'dark' | 'safelight' | 'lights'>('dark')
  const [shown, setShown] = useState(0)
  const live = useRef({ done, total, finished, shown, onLightsOn })
  live.current = { done, total, finished, shown, onLightsOn }
  const room = useRef(new Animated.Value(0)).current // 0 검정 → 1 붉은 방
  const tint = useRef(new Animated.Value(1)).current // 안전등 빛 (불 켜면 0)

  useEffect(() => {
    let cancelled = false
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    ;(async () => {
      await wait(350)
      if (cancelled) return
      setPhase('safelight')
      Animated.timing(room, { toValue: 1, duration: 800, useNativeDriver: false }).start()
      while (!cancelled) {
        await wait(1500)
        const L = live.current
        const last = Math.max(0, L.total - 1)
        const target = L.finished ? last : Math.min(Math.max(0, L.done - 1), last)
        if (target > L.shown) setShown(target)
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

  const bg = room.interpolate({ inputRange: [0, 1], outputRange: ['#000000', '#330603'] })
  return (
    <Modal visible transparent statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={() => {}}>
      <Animated.View style={{ flex: 1, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}
        accessibilityLiveRegion="polite" accessibilityLabel={phase === 'lights' ? `${total}장 저장 완료` : `저장 중, ${Math.min(done, total)} / ${total}`}>
        {phase !== 'dark' && frames[shown] ? <Print key={shown} uri={frames[shown]} /> : null}
        {/* 안전등: 붉은 빛을 곱해 사진도 붉게 */}
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgb(255,77,51)', mixBlendMode: 'multiply', opacity: tint }} />
        <Text style={{ position: 'absolute', bottom: 48, fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'], color: phase === 'lights' ? 'rgba(255,255,255,0.85)' : 'rgba(255,120,90,0.75)' }}>
          {phase === 'lights' ? `${total}장 저장 완료` : `${Math.min(done, total)} / ${total}`}
        </Text>
      </Animated.View>
    </Modal>
  )
}

/** 인화지 한 장: 흰 종이에서 사진이 서서히 짙어진다 */
function Print({ uri }: { uri: string }) {
  const { width } = useWindowDimensions()
  const w = Math.min(width - 64, 460)
  const [aspect, setAspect] = useState(1.5)
  const rise = useRef(new Animated.Value(0)).current
  const develop = useRef(new Animated.Value(0)).current
  useEffect(() => {
    Image.getSize(uri, (a, b) => b && setAspect(a / b), () => {})
    Animated.spring(rise, { toValue: 1, useNativeDriver: true, speed: 9, bounciness: 4 }).start()
    Animated.timing(develop, { toValue: 1, duration: 1400, easing: Easing.out(Easing.quad), useNativeDriver: true }).start()
  }, [uri])
  const inner = w * 0.86
  return (
    <Animated.View style={{ width: w, paddingTop: w * 0.07, paddingBottom: w * 0.07, alignItems: 'center', backgroundColor: '#fff', boxShadow: '0 6px 20px rgba(0,0,0,0.35)',
      opacity: rise, transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [300, 0] }) }] }}>
      <View style={{ width: inner, height: inner / aspect }}>
        <Animated.Image source={{ uri }} resizeMode="contain" style={{ width: inner, height: inner / aspect, opacity: develop }} />
        {/* 덜 현상된 동안 흐릿하게 (밝은 막이 걷힌다) */}
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#fff', opacity: develop.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }) }} />
      </View>
      <View style={{ height: w * 0.07 }} />
    </Animated.View>
  )
}
