// 웹 pages/Stats.tsx — 통계와 기록: 기간 고르기, 막대를 누르면 그 기간 롤, 순위, 기록, 장비에 쓴 돈
import { useRef, useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { useNav } from '../App'
import { RollRow } from '../RollRow'
import { Text } from '../text'
import { db, kept } from '../data'
import { getPref, setPref, useLiveQuery } from '../store'
import { fmtDay, rollFilmName } from '../core/display'
import { filmById } from '../core/films'
import { groupedNumber, priceText, priceValue, type Roll } from '../core/types'
import { avgDaysText, bucketUnit, buckets, colorSplit, periodRange, rollStartOf, statsPeriodName, topCounts, unitName, type Bucket, type StatsPeriod } from '../core/stats'
import { Canister, DateInput, Field, Group, Row, RowText, Section, Segmented, Sub } from '../kit'
import Svg, { Circle } from 'react-native-svg'
import { Icon } from '../icons'
import { Menu, Sheet, SheetBtn, measureAnchor, type MenuAnchor } from '../overlay'
import { useTheme } from '../theme'
import { Spending } from './Spending'
import { gearStats } from '../core/gearStats'

export function Stats({ onClose }: { onClose: () => void }) {
  const c = useTheme()
  const nav = useNav()
  const all = (useLiveQuery(() => db.rolls.toArray(), []) ?? []).filter(kept)
  const cameras = useLiveQuery(() => db.cameras.toArray(), []) ?? []
  const lenses = useLiveQuery(() => db.lenses.toArray(), []) ?? []
  const accessories = useLiveQuery(() => db.filters.toArray(), []) ?? []
  const lots = useLiveQuery(() => db.filmLots.toArray(), []) ?? []
  const frames = useLiveQuery(() => db.frames.toArray(), []) ?? []
  const [period, setPeriodState] = useState<StatsPeriod>(getPref('statsPeriod', 'months12') as StatsPeriod)
  const setPeriod = (p: StatsPeriod) => { setPeriodState(p); setPref('statsPeriod', p); setSelected(undefined) }
  const [selected, setSelected] = useState<string>()
  const [custom, setCustomS] = useState<[number, number]>(() => [Number(getPref('statsFrom', '0')) || Date.now() - 89 * 86_400_000, Number(getPref('statsTo', '0')) || Date.now()])
  const setCustom = (v: [number, number]) => { setCustomS(v); setPref('statsFrom', String(v[0])); setPref('statsTo', String(v[1])); setSelected(undefined) }
  const [periodMenu, setPeriodMenu] = useState<MenuAnchor>()
  const periodRef = useRef<View>(null)
  const [spending, setSpending] = useState(false)
  const [tab, setTabS] = useState<StatsTab>((getPref('statsTab', 'overview') as StatsTab) || 'overview')
  const setTab = (t: StatsTab) => { setTabS(t); setPref('statsTab', t) }
  const cameraName = (id?: string, brand?: string, model?: string) => {
    const x = cameras.find((k) => k.id === id)
    return x ? `${x.brand} ${x.model}` : [brand, model].filter(Boolean).join(' ') || undefined
  }
  const lensName = (id?: string) => { const l = lenses.find((x) => x.id === id); return l ? `${l.brand} ${l.model}`.trim() : undefined }

  // 웹과 같은 계산 (core/stats)
  const range = periodRange(period, all.length ? Math.min(...all.map(rollStartOf)) : undefined, new Date(), custom)
  const rolls = all.filter((r) => { const d = rollStartOf(r); return d >= range[0] && d <= range[1] })
  const unit = bucketUnit(period, range)
  const bars = buckets(rolls, range, unit)
  const framesOf = (list: Roll[]) => { const ids = new Set(list.map((r) => r.id)); return Math.max(list.reduce((n, r) => n + (r.frameCount ?? 0), 0), frames.filter((f) => ids.has(f.rollId)).length) }
  const photos = framesOf(rolls)
  const days = new Set(rolls.flatMap((r) => r.days.map((d) => new Date(d.startedAt).toDateString()))).size
  const split = colorSplit(rolls)
  const films = topCounts(rolls.map((r) => r.filmId)).map(([id, n]) => {
    const roll = rolls.find((r) => r.filmId === id)!
    const film = filmById(id)
    return { name: rollFilmName(roll), count: n, icon: film ? <Canister film={film} size={34} /> : undefined }
  })
  const picked = bars.find((b) => b.key === selected)
  const g = gearStats(cameras.filter(kept), lenses, all, rolls, rollStartOf)
  const lensCounts = topCounts(rolls.flatMap((r) => [lensName(r.lensId), ...(r.lensChanges ?? []).map((x) => lensName(x.lensId))]), 999)
  const camCounts = topCounts(rolls.map((r) => cameraName(r.cameraId, r.cameraBrand, r.cameraModel)), 999)
  const first = rolls.length ? Math.min(...rolls.map(rollStartOf)) : undefined
  const last = rolls.length ? Math.max(...rolls.map(rollStartOf)) : undefined
  const tile = (label: string, value: number) => (
    <View style={{ flex: 1, backgroundColor: c.card, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 12, gap: 2 }}>
      <Text style={{ fontSize: 28, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] }}>{groupedNumber(value)}</Text>
      <Text style={{ fontSize: 13, color: c.muted }}>{label}</Text>
    </View>
  )
  const info = (label: string, value: string) => <Row key={label} static value={value}><RowText>{label}</RowText></Row>
  if (spending) return <Spending onClose={() => setSpending(false)} />
  const menu = periodMenu ? (
    <Menu anchor={periodMenu} onClose={() => setPeriodMenu(undefined)}
      items={(Object.keys(statsPeriodName) as StatsPeriod[]).map((p) => ({ label: statsPeriodName[p], checked: p === period, onPress: () => setPeriod(p) }))} />
  ) : null

  return (
    <Sheet title="통계" onClose={onClose} left={null} right={<SheetBtn label="완료" accent onPress={onClose} />}>
      {menu}
      <View style={{ marginBottom: 12 }}><Segmented value={tab} options={STATS_TABS} onChange={setTab} /></View>
      <Section foot={`${fmtDay(range[0])} – ${fmtDay(range[1])}`}>
        <Group>
          {/* 아이폰 메뉴와 같은 모양 */}
          <Row onPress={async () => setPeriodMenu(await measureAnchor(periodRef))}>
            <RowText>기간</RowText>
            <View ref={periodRef} collapsable={false} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={{ fontSize: 17, color: c.safelight }}>{statsPeriodName[period]}</Text>
              <Icon name="chevDown" size={14} color={c.safelight} />
            </View>
          </Row>
          {period === 'custom' ? (
            <>
              <Field label="시작"><DateInput value={custom[0]} onChange={(v) => setCustom([v, custom[1]])} /></Field>
              <Field label="끝"><DateInput value={custom[1]} onChange={(v) => setCustom([custom[0], v])} /></Field>
            </>
          ) : null}
        </Group>
      </Section>

      {tab === 'overview' ? (
        <>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, marginBottom: 18 }}>
            {tile('롤', rolls.length)}
            {tile('사진', photos)}
            {tile('촬영한 날', days)}
          </View>
          <Section title={`롤 · ${unitName[unit]}별`} foot={picked ? '다른 막대를 누르거나, 같은 막대를 다시 누르면 닫혀요.' : '막대를 누르면 그때 찍은 롤을 볼 수 있어요.'}>
            <Group><BarChart bars={bars} selected={selected} onPick={(k) => setSelected(selected === k ? undefined : k)} /></Group>
            {picked ? (
              <Group style={{ marginTop: 8 }}>
                <Row static><RowText sub={`${picked.rolls.length}롤 · 사진 ${framesOf(picked.rolls)}장`}>{picked.title}</RowText></Row>
                {[...picked.rolls].sort((a, b) => rollStartOf(a) - rollStartOf(b)).map((r) => (
                  <Row key={r.id} chev onPress={() => { onClose(); nav.showRoll(r.id) }} style={{ minHeight: 0, paddingVertical: 5, paddingLeft: 14 }}><RollRow roll={r} /></Row>
                ))}
              </Group>
            ) : null}
          </Section>
          {rolls.length > 0 ? (
            <>
              <Section title="컬러 · 흑백">
                <Group><Donut slices={[{ name: '컬러', value: split.color }, { name: '흑백', value: split.bw }].filter((x) => x.value > 0)}
                  colors={[c.safelight, chartGray(c.dark)]} center={String(rolls.length)} centerLabel="롤" valueText={(v) => `${v}롤`} /></Group>
              </Section>
              <Section title="가장 많이 쓴">
                <Group>
                  {films[0] ? <Best kind="필름" name={films[0].name} value={`${films[0].count}롤`} icon={films[0].icon} /> : null}
                  {camCounts[0] ? <Best kind="카메라" name={camCounts[0][0]} value={`${camCounts[0][1]}롤`} /> : null}
                  {lensCounts[0] ? <Best kind="렌즈" name={lensCounts[0][0]} value={`${lensCounts[0][1]}롤`} /> : null}
                </Group>
              </Section>
            </>
          ) : null}
        </>
      ) : null}

      {tab === 'shooting' ? (
        <>
          <RankBars title="자주 쓴 필름" unit="롤" items={films} />
          {camCounts.length > 0 ? <Section title="카메라"><Group><Donut slices={fold(camCounts)} center={String(camCounts.length)} centerLabel="대" valueText={(v) => `${v}롤`} /></Group></Section> : null}
          {lensCounts.length > 0 ? <Section title="렌즈"><Group><Donut slices={fold(lensCounts)} center={String(lensCounts.length)} centerLabel="개" valueText={(v) => `${v}롤`} /></Group></Section> : null}
          <Cloud title="자주 간 장소" unit="롤" items={topCounts(rolls.flatMap((r) => r.locations.map((l) => l.name || undefined)), 14)} />
          <Cloud title="필터" unit="컷" items={topCounts(rolls.flatMap((r) => (r.meterShots ?? []).flatMap((s) => s.filters ?? [])), 14)} />
          <Cloud title="현상소" unit="롤" items={topCounts(rolls.map((r) => r.lab || undefined), 14)} />
          <Section title="걸린 시간 · 기록">
            <Group>
              {info('한 롤 다 찍는 데', avgDaysText(rolls.map((r) => (r.finishedAt ? r.finishedAt - r.loadedAt : 0))))}
              {info('맡기고 스캔 받기까지', avgDaysText(rolls.map((r) => (r.droppedAt && r.importedAt ? r.importedAt - r.droppedAt : 0))))}
              {first !== undefined ? info('첫 롤', fmtDay(first)) : null}
              {last !== undefined ? info('최근 롤', fmtDay(last)) : null}
              {info('즐겨찾기한 롤', `${rolls.filter((r) => r.favorite).length}롤`)}
            </Group>
          </Section>
        </>
      ) : null}

      {tab === 'gear' ? (
        <>
          <Section title="내 장비" foot={g.digital > 0 ? `디지털 카메라 ${g.digital}대 포함` : undefined}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {tile('카메라', g.owned)}
              {tile('렌즈', g.lenses)}
              {tile('판 장비', g.sold)}
            </View>
          </Section>
          {g.kinds.length > 0 ? <Section title="카메라 종류"><Group><Donut slices={fold(g.kinds.map((k) => [k.name, k.count]))} center={String(g.owned)} centerLabel="대" valueText={(v) => `${v}대`} /></Group></Section> : null}
          <Cloud title="카메라 브랜드" unit="대" items={g.brands.slice(0, 14).map((x) => [x.name, x.count])} />
          <Cloud title="렌즈 마운트" unit="개" items={g.mounts.slice(0, 14).map((x) => [x.name, x.count])} />
          {g.focal.some((x) => x.owned || x.used) ? <ShareColumns title="초점거리 (mm)" rows={g.focal} short={['~23', '24–34', '35–60', '61–135', '136~']} /> : null}
          {g.aperture.some((x) => x.owned || x.used) ? <ShareColumns title="최대개방" rows={g.aperture} short={['~1.4', '2', '2.8', '3.5~']} /> : null}
          {g.idle.length > 0 ? (
            <Section title="오래 안 쓴 장비" foot="6개월 넘게 롤에 쓰지 않은 카메라·렌즈예요.">
              <Group>{g.idle.map((x, i) => <Row key={`${x.name}-${i}`} static value={x.text}><RowText>{x.name}</RowText></Row>)}</Group>
            </Section>
          ) : null}
        </>
      ) : null}

      {tab === 'money' ? (
        <>
          <SpendingCard period={period} range={range} kinds={[
            ['카메라', cameras.filter(kept)], ['렌즈', lenses], ['액세서리', accessories], ['필름', lots],
          ]} onMore={() => setSpending(true)} />
          <PerRoll rows={g.perRoll} />
        </>
      ) : null}
    </Sheet>
  )
}

/** 장비에 쓴 돈: 여태까지 합계를 크게, 기간 구입, 종류별 비율 막대 (웹과 같음) */
function SpendingCard({ period, range, kinds, onMore }: {
  period: StatsPeriod; range: [number, number]; kinds: [string, { price?: string; purchasedAt?: number }[]][]; onMore: () => void
}) {
  const c = useTheme()
  const sums = kinds.map(([name, list]) => ({
    name, total: list.reduce((n, x) => n + priceValue(x.price), 0),
    inPeriod: list.filter((x) => x.purchasedAt !== undefined && x.purchasedAt >= range[0] && x.purchasedAt <= range[1]).reduce((n, x) => n + priceValue(x.price), 0),
  }))
  const total = sums.reduce((n, x) => n + x.total, 0)
  const inPeriod = sums.reduce((n, x) => n + x.inPeriod, 0)
  return (
    <Section title="장비에 쓴 돈" foot="구입 금액을 적은 것만 더해요. 기간 구입은 구입일을 적은 것만이에요.">
      <Group>
        <View style={{ padding: 14 }}>
          <Text style={{ fontSize: 14, color: c.muted }}>여태까지</Text>
          <Text style={{ fontSize: 30, fontWeight: '800', color: c.ink, fontVariant: ['tabular-nums'] }}>{priceText(total)}</Text>
          {period !== 'all' ? <Text style={{ fontSize: 15, fontWeight: '600', color: c.safelight }}>{statsPeriodName[period]} 구입 {priceText(inPeriod)}</Text> : null}
        </View>
        {total > 0 ? ((top) => (
          <Donut slices={sums.map((x) => ({ name: x.name, value: x.total })).filter((x) => x.value > 0)}
            center={`${Math.round((top.total / total) * 100)}%`} centerLabel={top.name} valueText={priceText} />
        ))(sums.reduce((a, b) => (b.total > a.total ? b : a))) : <View />}
      </Group>
      <Group style={{ marginTop: 8 }}>
        <Row chev onPress={onMore}><RowText>장비별 · 카메라 조합 자세히</RowText></Row>
      </Group>
    </Section>
  )
}

function Legend({ color, label, value }: { color: string; label: string; value: string }) {
  const c = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color }} />
      <Text style={{ fontSize: 14, color: c.muted }}>{label} <Text style={{ color: c.ink, fontWeight: '600' }}>{value}</Text></Text>
    </View>
  )
}

/** 기간 막대 (한 가지 색). 누르면 그 막대를 고른다. 가장 많은 막대(또는 고른 막대)에만 숫자 (웹과 같음) */
function BarChart({ bars, selected, onPick }: { bars: Bucket[]; selected?: string; onPick: (key: string) => void }) {
  const c = useTheme()
  const max = Math.max(1, ...bars.map((m) => m.rolls.length))
  const peak = bars.reduce((a, b) => (b.rolls.length > a.rolls.length ? b : a), bars[0])
  const every = Math.max(1, Math.ceil(bars.length / 7))
  return (
    <View style={{ padding: 14, paddingBottom: 10 }} accessibilityLabel={bars.map((m) => `${m.title} ${m.rolls.length}롤`).join(', ')}>
      <View style={{ flexDirection: 'row', gap: 4, height: 120, alignItems: 'flex-end' }}>
        {bars.map((m) => {
          const on = selected === m.key
          return (
            <Pressable key={m.key} onPress={() => onPick(m.key)} style={{ flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' }}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: c.ink, minHeight: 16 }}>{(on || (!selected && m === peak)) && m.rolls.length > 0 ? String(m.rolls.length) : ''}</Text>
              <View style={{ width: '100%', maxWidth: 18, minHeight: m.rolls.length ? 4 : 0, height: `${(m.rolls.length / max) * 82}%`, backgroundColor: c.safelight, opacity: selected && !on ? 0.35 : 1, borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
            </Pressable>
          )
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: 4, marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: c.sep }}>
        {bars.map((m, i) => (
          <Text key={m.key} numberOfLines={1} style={{ flex: 1, fontSize: 11, color: c.muted, textAlign: 'center' }}>{i % every === 0 ? m.label : ''}</Text>
        ))}
      </View>
    </View>
  )
}

/** 많이 쓴 순위: 이름 · 길이로 비교되는 막대 · 숫자 */
function RankBars({ title, unit, items }: { title: string; unit: string; items: { name: string; count: number; icon?: ReactNode }[] }) {
  const c = useTheme()
  const max = Math.max(1, ...items.map((i) => i.count))
  return (
    <Section title={title}>
      <Group>
        {items.length === 0 ? <Row static><Sub>기록이 없어요</Sub></Row> : (
          <View style={{ paddingHorizontal: 14, paddingVertical: 4 }}>
            {items.map((item, i) => (
              <View key={item.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: i ? 0.5 : 0, borderTopColor: c.sep }}>
                {item.icon ? <View style={{ width: 34, alignItems: 'center' }}>{item.icon}</View> : null}
                <View style={{ flex: 1, gap: 6 }}>
                  <Text numberOfLines={1} style={{ fontSize: 15, color: c.ink }}>{item.name}</Text>
                  <View style={{ height: 6, backgroundColor: c.fill, borderRadius: 4, overflow: 'hidden' }}>
                    <View style={{ width: `${(item.count / max) * 100}%`, height: '100%', backgroundColor: c.safelight, borderRadius: 4 }} />
                  </View>
                </View>
                <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink, minWidth: 44, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{item.count}{unit}</Text>
              </View>
            ))}
          </View>
        )}
      </Group>
    </Section>
  )
}

type StatsTab = 'overview' | 'shooting' | 'gear' | 'money'
const STATS_TABS: [StatsTab, string][] = [['overview', '개요'], ['shooting', '촬영'], ['gear', '장비'], ['money', '비용']]

/** 차트 색: 늘 이 순서로 (돌려 쓰지 않음). 다섯 개를 넘으면 넷 + '그 밖' (아이폰·웹과 같음) */
const PALETTE_REST = ['#298c85', '#526ecc', '#dba32e', '#9961ab']
const chartGray = (dark: boolean) => (dark ? '#636366' : '#c7c7cc')
type Slice = { name: string; value: number }
function fold(pairs: [string, number][], keep = 4): Slice[] {
  const sorted = pairs.filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  if (sorted.length <= keep + 1) return sorted.map(([name, value]) => ({ name, value }))
  return [...sorted.slice(0, keep).map(([name, value]) => ({ name, value })), { name: '그 밖', value: sorted.slice(keep).reduce((n, x) => n + x[1], 0) }]
}

/** 도넛 + 오른쪽 범례(이름 · 값 · %) */
function Donut({ slices, center, centerLabel, valueText, colors }: { slices: Slice[]; center: string; centerLabel: string; valueText: (v: number) => string; colors?: string[] }) {
  const c = useTheme()
  const pal = colors ?? [c.safelight, ...PALETTE_REST]
  const total = Math.max(1, slices.reduce((n, s) => n + s.value, 0))
  const r = 47, C = 2 * Math.PI * r, gap = slices.length > 1 ? 2.2 : 0
  const color = (i: number) => (slices[i].name === '그 밖' ? chartGray(c.dark) : pal[i % pal.length])
  let at = 0
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18, padding: 14 }} accessibilityLabel={slices.map((s) => `${s.name} ${valueText(s.value)}`).join(', ')}>
      <View style={{ width: 118, height: 118 }}>
        <Svg width={118} height={118} viewBox="0 0 120 120">
          {slices.map((s, i) => {
            const len = (s.value / total) * C
            const el = <Circle key={s.name} cx={60} cy={60} r={r} fill="none" stroke={color(i)} strokeWidth={17}
              strokeDasharray={`${Math.max(0, len - gap)} ${C}`} strokeDashoffset={-at} rotation={-90} origin="60, 60" />
            at += len
            return el
          })}
        </Svg>
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
          <Text numberOfLines={1} style={{ fontSize: 20, fontWeight: '800', color: c.ink, fontVariant: ['tabular-nums'] }}>{center}</Text>
          <Text numberOfLines={1} style={{ fontSize: 11, color: c.muted }}>{centerLabel}</Text>
        </View>
      </View>
      <View style={{ flex: 1, gap: 9 }}>
        {slices.map((s, i) => (
          <View key={s.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: color(i) }} />
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 15, color: c.ink }}>{s.name}</Text>
            <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] }}>{valueText(s.value)}</Text>
            <Text style={{ width: 34, textAlign: 'right', fontSize: 12, color: c.muted, fontVariant: ['tabular-nums'] }}>{Math.round((s.value / total) * 100)}%</Text>
          </View>
        ))}
      </View>
    </View>
  )
}

/** 많이 쓴 것일수록 크게: 글자 크기로 비교하는 태그 모음 */
function Cloud({ title, unit, items }: { title: string; unit: string; items: [string, number][] }) {
  const c = useTheme()
  if (!items.length) return null
  const hi = items[0][1], lo = items[items.length - 1][1]
  return (
    <Section title={title}>
      <Group>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 14 }}>
          {items.map(([name, n], i) => (
            <View key={name} style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999,
              backgroundColor: i === 0 ? c.safelight + '29' : c.fill }}>
              <Text numberOfLines={1} style={{ fontSize: 13 + 9 * (hi > lo ? (n - lo) / (hi - lo) : 1), fontWeight: i === 0 ? '800' : '600', color: i === 0 ? c.safelight : c.ink }}>{name}</Text>
              <Text style={{ fontSize: 11, fontWeight: '600', color: c.muted }}>{n}{unit}</Text>
            </View>
          ))}
        </View>
      </Group>
    </Section>
  )
}

function Best({ kind, name, value, icon }: { kind: string; name: string; value: string; icon?: ReactNode }) {
  const c = useTheme()
  return (
    <Row static>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
        {icon ? <View style={{ width: 30, alignItems: 'center' }}>{icon}</View> : null}
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 12, color: c.muted }}>{kind}</Text>
          <Text numberOfLines={1} style={{ fontSize: 16, color: c.ink }}>{name}</Text>
        </View>
        <Text style={{ fontSize: 16, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] }}>{value}</Text>
      </View>
    </Row>
  )
}

/** 가진 렌즈(회색)와 찍은 롤(주황)을 구간별 비율로 나란히: 주황이 높으면 가진 것보다 자주 쓰는 구간 */
function ShareColumns({ title, rows, short }: { title: string; rows: { name: string; owned: number; used: number }[]; short: string[] }) {
  const c = useTheme()
  const ot = Math.max(1, rows.reduce((n, r) => n + r.owned, 0)), ut = Math.max(1, rows.reduce((n, r) => n + r.used, 0))
  const H = 140
  return (
    <Section title={title} foot={`가진 렌즈 ${rows.reduce((n, r) => n + r.owned, 0)}개 · 이 기간 ${rows.reduce((n, r) => n + r.used, 0)}롤. 주황이 더 높은 구간을 더 자주 써요.`}>
      <Group>
        <View style={{ padding: 14 }}>
          <View style={{ flexDirection: 'row', gap: 14, marginBottom: 8 }}>
            <Legend color={chartGray(c.dark)} label="가진 렌즈" value="" />
            <Legend color={c.safelight} label="찍은 롤" value="" />
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <View style={{ height: H, justifyContent: 'space-between', marginTop: -6 }}>
              {['100%', '50%', '0%'].map((t) => <Text key={t} style={{ fontSize: 11, color: c.muted }}>{t}</Text>)}
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ height: H, flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: c.sep }}>
                <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 1, backgroundColor: c.sep }} />
                <View style={{ position: 'absolute', left: 0, right: 0, top: H / 2, height: 1, backgroundColor: c.sep }} />
                {rows.map((r) => (
                  <View key={r.name} style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 3 }}>
                    <View style={{ width: '36%', maxWidth: 22, height: (r.owned / ot) * H, backgroundColor: chartGray(c.dark), borderTopLeftRadius: 3, borderTopRightRadius: 3 }} />
                    <View style={{ width: '36%', maxWidth: 22, height: (r.used / ut) * H, backgroundColor: c.safelight, borderTopLeftRadius: 3, borderTopRightRadius: 3 }} />
                  </View>
                ))}
              </View>
              <View style={{ flexDirection: 'row', marginTop: 4 }}>
                {short.map((t) => <Text key={t} numberOfLines={1} style={{ flex: 1, textAlign: 'center', fontSize: 11, color: c.muted }}>{t}</Text>)}
              </View>
            </View>
          </View>
        </View>
      </Group>
    </Section>
  )
}

/** 롤당 비용: 카메라 값 ÷ 그 카메라로 찍은 롤 (여태까지) */
function PerRoll({ rows }: { rows: { name: string; cost: number; rolls: number }[] }) {
  const c = useTheme()
  if (!rows.length) return null
  const max = Math.max(1, ...rows.map((r) => r.cost))
  return (
    <Section title="롤당 비용" foot="카메라 구입 금액을 찍은 롤 수로 나눴어요. 많이 찍을수록 내려가요.">
      <Group>
        <View style={{ padding: 14, gap: 10 }}>
          {rows.map((r) => (
            <View key={r.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text numberOfLines={1} style={{ width: '34%', fontSize: 14, color: c.ink }}>{r.name}</Text>
              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: `${(r.cost / max) * 55}%`, minWidth: 3, height: 16, backgroundColor: c.safelight, borderTopRightRadius: 3, borderBottomRightRadius: 3 }} />
                <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '700', color: c.muted, fontVariant: ['tabular-nums'] }}>{priceText(r.cost)} · {r.rolls}롤</Text>
              </View>
            </View>
          ))}
        </View>
      </Group>
    </Section>
  )
}

/** 설정 화면 미리보기: 최근 12달 롤 수 · 달별 막대 · 사진 · 가장 많이 쓴 필름 (아이폰·웹과 같음) */
export function StatsPreview() {
  const c = useTheme()
  const all = (useLiveQuery(() => db.rolls.toArray(), []) ?? []).filter(kept)
  const frames = useLiveQuery(() => db.frames.toArray(), []) ?? []
  const range = periodRange('months12', undefined, new Date())
  const rolls = all.filter((r) => { const d = rollStartOf(r); return d >= range[0] && d <= range[1] })
  const bars = buckets(rolls, range, 'month')
  const ids = new Set(rolls.map((r) => r.id))
  const photos = Math.max(rolls.reduce((n, r) => n + (r.frameCount ?? 0), 0), frames.filter((f) => ids.has(f.rollId)).length)
  const top = topCounts(rolls.map((r) => r.filmId), 1)[0]
  const topRoll = top && rolls.find((r) => r.filmId === top[0])
  const film = top ? filmById(top[0]) : undefined
  const max = Math.max(1, ...bars.map((b) => b.rolls.length))
  return (
    <View style={{ paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: c.sep }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
        <Text style={{ fontSize: 30, fontWeight: '800', color: c.ink, fontVariant: ['tabular-nums'] }}>{rolls.length}</Text>
        <Text style={{ fontSize: 14, color: c.muted }}>롤 · 최근 12달</Text>
        <View style={{ flex: 1 }} />
        <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>사진 {groupedNumber(photos)}장</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 54, marginTop: 8 }}>
        {bars.map((b) => <View key={b.key} style={{ flex: 1, height: Math.max(3, Math.round((b.rolls.length / max) * 54)), backgroundColor: b.rolls.length ? c.safelight : c.fill, borderTopLeftRadius: 2, borderTopRightRadius: 2 }} />)}
      </View>
      <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
        {bars.map((b, i) => <Text key={b.key} numberOfLines={1} style={{ flex: 1, fontSize: 11, color: c.muted, overflow: 'visible' }}>{i % 3 === 0 ? b.label : ''}</Text>)}
      </View>
      {topRoll ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
          {film ? <Canister film={film} size={20} /> : null}
          <Text style={{ flex: 1, fontSize: 13, color: c.muted }}>가장 많이 쓴 필름</Text>
          <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>{rollFilmName(topRoll)}</Text>
        </View>
      ) : null}
    </View>
  )
}
