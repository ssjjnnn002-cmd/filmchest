// 웹 pages/Spending.tsx — 장비에 쓴 돈
import { useEffect, useRef, useState } from 'react'
import { Animated, View } from 'react-native'
import { Text } from '../text'
import { db, kept } from '../data'
import { useLiveQuery } from '../store'
import type { Camera, Lens } from '../core/types'
import { kindOf, priceText, priceValue } from '../core/types'
import { filmById, filmDisplayName } from '../core/films'
import { Group, Line, Row, Section } from '../kit'
import { Icon } from '../icons'
import { Sheet } from '../overlay'
import { smooth } from './Stats'
import { useTheme } from '../theme'

export function Spending({ onClose }: { onClose: () => void }) {
  const c = useTheme()
  const cameras = (useLiveQuery(() => db.cameras.orderBy('sortOrder').toArray(), []) ?? []).filter(kept)
  const lenses = useLiveQuery(() => db.lenses.toArray(), []) ?? []
  const accessories = useLiveQuery(() => db.filters.toArray(), []) ?? []
  const lots = useLiveQuery(() => db.filmLots.toArray(), []) ?? []
  const [open, setOpen] = useState<string>()
  const sum = (list: { price?: string }[]) => list.reduce((n, x) => n + priceValue(x.price), 0)
  const cameraSum = sum(cameras), lensSum = sum(lenses), accSum = sum(accessories), filmSum = sum(lots)
  const gearSum = cameraSum + lensSum + accSum
  const lensesFor = (cam: Camera): Lens[] => cam.lensesChosen
    ? (cam.lensIds ?? []).map((id) => lenses.find((l) => l.id === id)).filter((l): l is Lens => !!l)
    : cam.mount ? lenses.filter((l) => l.mount.toLowerCase() === cam.mount!.toLowerCase()) : []
  const accFor = (cam: Camera) => (cam.accessoryIds ?? []).map((id) => accessories.find((a) => a.id === id)).filter((a): a is NonNullable<typeof a> => !!a)
  const won = (p?: string) => (p ? priceText(priceValue(p)) : '금액 없음')
  const line = (label: string, value: string, key?: string, sub?: string, size = 17) => (
    <Row key={key ?? label} static style={sub ? { minHeight: 68 } : undefined}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: size, color: c.ink }}>{label}</Text>
        {sub ? <Text style={{ fontSize: 12, lineHeight: 16, color: c.muted }}>{sub}</Text> : null}
      </View>
      <Text style={{ fontSize: size, color: c.muted, fontVariant: ['tabular-nums'] }}>{value}</Text>
    </Row>
  )
  const after = { marginTop: 31, marginBottom: 0 }, afterFoot = { marginTop: 17, marginBottom: 0 }
  const list = (title: string, items: { id: string; name: string; price?: string }[]) => items.length > 0 ? (
    <Section style={title === '카메라' ? afterFoot : after} title={`${title}별`}>
      <Group>{[...items].sort((a, b) => priceValue(b.price) - priceValue(a.price)).map((x) => line(x.name, won(x.price), x.id, undefined, 15))}</Group>
    </Section>
  ) : null
  return (
    <Sheet title="장비에 쓴 돈" onClose={onClose}>
      <Section style={{ marginTop: 35, marginBottom: 0 }} foot="구입 금액을 적은 것만 더해요.">
        <Group>
          <View style={{ paddingVertical: 20.5, paddingHorizontal: 16, gap: 4 }}>
            <Text style={{ fontSize: 15, lineHeight: 18, color: c.muted }}>여태까지 쓴 돈</Text>
            <Text style={{ fontSize: 34, lineHeight: 41, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] }}>{priceText(gearSum + filmSum)}</Text>
          </View>
          {line('장비', priceText(gearSum))}
          {line('필름', priceText(filmSum))}
        </Group>
      </Section>
      <Section style={afterFoot} title="종류별">
        <Group>
          {line('카메라', priceText(cameraSum), 'c', `${cameras.length}개`)}
          {line('렌즈', priceText(lensSum), 'l', `${lenses.length}개`)}
          {line('액세서리', priceText(accSum), 'a', `${accessories.length}개`)}
          {line('필름', priceText(filmSum), 'f', `${lots.length}개`)}
        </Group>
      </Section>
      {cameras.length > 0 ? (
        <Section style={after} title="카메라 조합" foot="카메라 + 이 카메라에 쓰는 렌즈 + 액세서리. 렌즈를 여러 카메라에 쓰면 각 조합에 모두 들어가요.">
          <Group>
            {cameras.map((cam) => {
              const ls = lensesFor(cam), acc = accFor(cam)
              const total = priceValue(cam.price) + sum(ls) + sum(acc)
              return (
                <View key={cam.id}>
                  <Row onPress={() => { smooth(); setOpen(open === cam.id ? undefined : cam.id) }}>
                    <Text numberOfLines={1} style={{ flex: 1, fontSize: 17, color: c.ink }}>{cam.brand} {cam.model}</Text>
                    <Text style={{ fontSize: 17, color: c.muted, fontVariant: ['tabular-nums'] }}>{priceText(total)}</Text>
                    <Turn open={open === cam.id} color={c.ink} />
                  </Row>
                  {open === cam.id ? (
                    <View>
                      <Line />
                      <View style={{ paddingLeft: 20 }}>
                        {[line('본체', won(cam.price), 'body', undefined, 15),
                          ...ls.map((l) => line(`렌즈 · ${l.brand} ${l.model}`, won(l.price), l.id, undefined, 15)),
                          ...acc.map((a) => line(`${kindOf(a)} · ${a.name}`, won(a.price), a.id, undefined, 15))].map((row, i) => <View key={i}>{i ? <Line /> : null}{row}</View>)}
                      </View>
                    </View>
                  ) : null}
                </View>
              )
            })}
          </Group>
        </Section>
      ) : null}
      {list('카메라', cameras.map((x) => ({ id: x.id, name: `${x.brand} ${x.model}`, price: x.price })))}
      {list('렌즈', lenses.map((l) => ({ id: l.id, name: `${l.brand} ${l.model}`, price: l.price })))}
      {list('액세서리', accessories.map((a) => ({ id: a.id, name: `${kindOf(a)} · ${a.name}`, price: a.price })))}
      {list('필름', lots.map((l) => ({ id: l.id, name: `${filmDisplayName(filmById(l.filmId))} · ${l.count}롤`, price: l.price })))}
    </Sheet>
  )
}

/** 펼치면 아래로 도는 화살표 (아이폰 DisclosureGroup) */
function Turn({ open, color }: { open: boolean; color: string }) {
  const v = useRef(new Animated.Value(open ? 1 : 0)).current
  useEffect(() => { Animated.timing(v, { toValue: open ? 1 : 0, duration: 300, useNativeDriver: true }).start() }, [open, v])
  return <Animated.View style={{ marginRight: -6, transform: [{ rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '90deg'] }) }] }}><Icon name="chev" size={20} color={color} /></Animated.View>
}
