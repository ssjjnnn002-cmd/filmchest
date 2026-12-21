// 개발자 모드 (웹 Settings DevModeRow · core/devMode와 같음): 앱 버전을 5초 누르면 줄이 나타나고, 관리자 코드를 넣으면 켜진다.
// 켜면 '샘플 기록'(진짜 기록과 따로 둔 시험용 롤·사진)을 켜고 끌 수 있다.
import { useState, useSyncExternalStore } from 'react'
import { Pressable, Switch, View } from 'react-native'
import { Text } from './text'
import { Field, Group, Row, RowText, Section } from './kit'
import { Confirm, Sheet, SheetBtn } from './overlay'
import { getPref, isSampleMode, setPref, setSampleMode } from './store'
import { useTheme } from './theme'

const CODE = '125499'
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((fn) => fn())
const sub = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }

export const isDevMode = () => getPref<string>('devMode', '') === '1'
export function useDevMode() { return useSyncExternalStore(sub, isDevMode) }
export function useSample() { return useSyncExternalStore(sub, isSampleMode) }

/** 샘플 기록 켜고 끄기: 저장소를 바꾸고, 비어 있으면 채운다 */
export function switchSample(on: boolean, onSwitched?: () => void) {
  setSampleMode(on)
  emit()
  onSwitched?.()
  if (on) void import('./sampleSeed').then((m) => m.seedSampleIfEmpty()).catch(() => {})
}

/** 설정 > 정보: 앱 버전 줄 (5초 누르면 개발자 모드 줄이 보인다) + 개발자 모드 줄들 */
export function VersionAndDevRows({ version, onSwitched }: { version: string; onSwitched?: () => void }) {
  const c = useTheme()
  const on = useDevMode()
  const sample = useSample()
  const [shown, setShown] = useState(false)
  const [asking, setAsking] = useState(false)
  const [offAsk, setOffAsk] = useState(false)
  const [resetAsk, setResetAsk] = useState(false)
  const [code, setCode] = useState('')
  const [wrong, setWrong] = useState(false)
  const close = () => { setAsking(false); setCode(''); setWrong(false) }
  const submit = () => {
    if (code.trim() !== CODE) { setWrong(true); return }
    setPref('devMode', '1'); emit(); close()
  }
  return (
    <>
      <Pressable delayLongPress={5000} onLongPress={() => setShown(true)}>
        <View style={{ minHeight: 52, paddingVertical: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ flex: 1, fontSize: 17, color: c.ink }}>앱 버전</Text>
          <Text style={{ fontSize: 17, color: c.muted }}>{version}</Text>
        </View>
      </Pressable>
      {on || shown ? <Row value={on ? '켜짐' : undefined} onPress={() => (on ? setOffAsk(true) : setAsking(true))}><RowText>개발자 모드</RowText></Row> : null}
      {on || sample ? (
        <View style={{ minHeight: 52, paddingVertical: 8, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ flex: 1, fontSize: 17, color: c.ink }}>샘플 기록</Text>
          <Switch value={sample} onValueChange={(v) => switchSample(v, onSwitched)} />
        </View>
      ) : null}
      {sample ? <Row onPress={() => setResetAsk(true)}><RowText>샘플 처음대로</RowText></Row> : null}
      {asking ? (
        <Sheet title="개발자 모드" onClose={close} left={<SheetBtn label="취소" onPress={close} />} right={<SheetBtn label="켜기" accent onPress={submit} />}>
          <Section foot={wrong ? '코드가 맞지 않아요.' : undefined} warn={wrong}>
            <Group>
              <Field label="관리자 코드" value={code} autoFocus secureTextEntry keyboardType="number-pad" onChangeText={(t) => { setCode(t); setWrong(false) }} onSubmitEditing={submit} />
            </Group>
          </Section>
        </Sheet>
      ) : null}
      {offAsk ? <Confirm message="개발자 모드를 끌까요?" action="끄기" onCancel={() => setOffAsk(false)}
        onConfirm={() => { setPref('devMode', ''); if (isSampleMode()) switchSample(false, onSwitched); emit(); setOffAsk(false) }} /> : null}
      {resetAsk ? <Confirm message="샘플 기록을 처음 상태로 되돌릴까요? 진짜 기록은 그대로예요." action="처음대로" onCancel={() => setResetAsk(false)}
        onConfirm={() => { setResetAsk(false); void import('./sampleSeed').then((m) => m.resetSample()) }} /> : null}
    </>
  )
}

/** 샘플 기록을 보는 중: 화면 위 가운데 작은 주황 표시 */
export function SampleBadge({ top }: { top: number }) {
  const sample = useSample()
  if (!sample) return null
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: top + 4, left: 0, right: 0, alignItems: 'center', zIndex: 9999 }}>
      <View style={{ paddingHorizontal: 10, paddingVertical: 2, borderRadius: 999, backgroundColor: '#FF8A00' }}>
        <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>샘플</Text>
      </View>
    </View>
  )
}
