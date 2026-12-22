// 웹 pages/Shooting.tsx
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Text } from '../text'
import { db, deleteRoll, kept } from '../data'
import { useLiveQuery } from '../store'
import { useNav } from '../App'
import type { Roll } from '../core/types'
import { cameraName, fmtDay, rollCameraFormat, rollFilm, rollFilmName, sortedLocations } from '../core/display'
import { Btn, CameraCover, Canister, Empty, Skeleton, Sub } from '../kit'
import { Icon } from '../icons'
import { GlassBtn, Page } from '../page'
import { useTheme } from '../theme'
import { LabDropOff, PlaceEdit } from './Editors'
import { Confirm } from '../overlay'
import { ManualRecord } from './ManualRecord'
import { PressMenu } from '../PressMenu'
import { SwipeRow } from '../SwipeRow'
import { weatherText } from '../core/types'
import { SettingsButton } from './Settings'

export function Shooting() {
  const nav = useNav()
  const rolls = useLiveQuery(async () => (await db.rolls.where('status').equals('loaded').reverse().sortBy('loadedAt')).filter(kept), [])
  return (
    <Page title="촬영 중" left={<SettingsButton />} actions={<GlassBtn icon="plus" label="필름 장착하기" onPress={() => nav.loadFilm()} />}>
      {rolls === undefined ? <Skeleton height={160} /> : null}
      {rolls?.length === 0 ? (
        <Empty icon="film" title="장착된 필름이 없어요">
          <Btn label="필름 장착하기" kind="primary" onPress={() => nav.loadFilm()} />
        </Empty>
      ) : null}
      <View style={{ gap: 16 }}>
        {rolls?.map((r) => <LoadedCard key={r.id} roll={r} />)}
      </View>
    </Page>
  )
}

function LoadedCard({ roll }: { roll: Roll }) {
  const [deleting, setDeleting] = useState(false)
  const c = useTheme()
  const nav = useNav()
  const camera = useLiveQuery(() => (roll.cameraId ? db.cameras.get(roll.cameraId) : undefined), [roll.cameraId])
  const [placing, setPlacing] = useState(false)
  const [dropOff, setDropOff] = useState(false)
  const [meter, setMeter] = useState(false)
  const toggle = () => void db.rolls.update(roll.id, { favorite: !roll.favorite })
  const locs = sortedLocations(roll)
  const place = locs.map((l) => l.name).filter(Boolean).join(' → ')
  const weather = locs.at(-1)?.weather
  const places = place ? place + (weather ? ` · ${weatherText(weather)}` : '') : ''
  return (
    <View style={{ backgroundColor: c.cell, borderRadius: 26, overflow: 'hidden' }}>
      {/* 길게 누르면 메뉴, 밀면 즐겨찾기·삭제 (웹·아이폰과 같음) */}
      <SwipeRow favorite={!!roll.favorite} onFavorite={toggle} onDelete={() => setDeleting(true)}>
      <PressMenu items={[{ label: roll.favorite ? '즐겨찾기 해제' : '즐겨찾기', icon: 'star', onPress: toggle }, { label: '삭제', icon: 'trash', danger: true, onPress: () => setDeleting(true) }]}>{(onLongPress) => (
      <Pressable onPress={() => nav.push({ type: 'roll', id: roll.id })} onLongPress={onLongPress} delayLongPress={450} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 18, paddingHorizontal: 16, paddingBottom: 14, opacity: pressed ? 0.85 : 1 })}>
        <View style={{ width: 96 }}>
          {camera ? <CameraCover camera={camera} height={66} /> : <View style={{ height: 66 }} />}
          <View style={{ position: 'absolute', right: 2, bottom: -8 }}><Canister film={rollFilm(roll)} format={rollCameraFormat(camera, roll)} size={44} /></View>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>{cameraName(camera, roll)}</Text>
          <Text numberOfLines={1} style={{ color: c.safelight, fontSize: 15, marginTop: 1, marginBottom: 1 }}>{rollFilmName(roll)}{roll.shotISO ? ` @ ${roll.shotISO}` : ''}</Text>
          <Sub small>{fmtDay(roll.loadedAt)} 장착 · 촬영일 {roll.days.length}일</Sub>
          {places ? <Sub small lines={1}>{places}</Sub> : null}
        </View>
        <Icon name="chev" size={18} color={c.faint} />
      </Pressable>
      )}</PressMenu>
      </SwipeRow>
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 14, paddingTop: 6 }}>
        {roll.locations.length === 0 ? <View style={{ flex: 1 }}><Btn label="장소 추가" icon="pin" kind="soft" size="card" block onPress={() => setPlacing(true)} /></View> : null}
        {/* 상세 기록: 다이얼로 컷마다 기록 (웹·아이폰과 같음) */}
        <View style={{ flex: 1 }}><Btn label="상세 기록" kind="soft" size="card" block onPress={() => setMeter(true)} /></View>
        <View style={{ flex: 1 }}><Btn label="촬영 끝내기" kind="primary" size="card" block onPress={() => setDropOff(true)} /></View>
      </View>
      {placing ? <PlaceEdit roll={roll} onClose={() => setPlacing(false)} /> : null}
      {deleting ? (
        <Confirm message="이 롤 기록을 삭제할까요? 24시간 안에는 설정에서 되돌릴 수 있어요." onCancel={() => setDeleting(false)}
          onConfirm={async () => { setDeleting(false); await deleteRoll(roll.id) }} />
      ) : null}
      {dropOff ? <LabDropOff roll={roll} onClose={(ended) => { setDropOff(false); if (ended) nav.toPending(roll.id) }} /> : null}
      {meter ? <ManualRecord roll={roll} onClose={() => setMeter(false)} /> : null}
    </View>
  )
}
