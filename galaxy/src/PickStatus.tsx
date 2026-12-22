// 고른 파일을 앱으로 가져오는 동안의 안내 (큰 스캔은 몇 초 걸린다). 못 가져오면 까닭을 알린다
import { useSyncExternalStore } from 'react'
import { Modal, View } from 'react-native'
import { Btn, Progress, Spinner } from './kit'
import { onPickState, pickState, setPickState } from './pick'
import { Text } from './text'
import { useTheme } from './theme'

export function PickStatus() {
  const c = useTheme()
  const s = useSyncExternalStore(onPickState, pickState)
  if (!s) return null
  const close = () => { if (s.error) setPickState(undefined) }
  return (
    <Modal visible transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={close}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: 'rgba(0,0,0,0.35)' }}>
        <View accessibilityLiveRegion="polite" style={{ alignSelf: 'stretch', maxWidth: 420, borderRadius: 24, padding: 24, gap: 14, alignItems: 'center', backgroundColor: c.cell }}>
          {s.error ? (
            <>
              <Text style={{ fontSize: 16, lineHeight: 23, color: c.ink, textAlign: 'center' }}>{s.error}</Text>
              <Btn label="확인" kind="primary" onPress={close} />
            </>
          ) : (
            <>
              <Spinner />
              <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>파일 가져오는 중</Text>
              {s.total > 1 ? <View style={{ alignSelf: 'stretch' }}><Progress done={s.done} total={s.total} /></View> : null}
              {s.total > 1 ? <Text style={{ fontSize: 14, color: c.muted, fontVariant: ['tabular-nums'] }}>{s.done} / {s.total}</Text> : null}
            </>
          )}
        </View>
      </View>
    </Modal>
  )
}
