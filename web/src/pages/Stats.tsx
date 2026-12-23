import { useState } from 'react'
import { NavContext, useNav } from '../App'
import { RollDetail } from './RollDetail'
import { getPref, setPref } from '../platform'
import { RollRow } from '../ui/RollRow'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, frameCounts, kept } from '../db'
import { Canister, EmbeddedPage, Icon, PickMenu, Sheet, fmtDay, rollFilmName, toInputDate } from '../ui/common'
import { filmById } from '../core/films'
import { groupedNumber, priceText, priceValue, type Roll } from '../core/types'
import { avgDaysText, bucketUnit, buckets, colorSplit, donutPath, labelStep, periodRange, rollStartOf, statsPeriodName, topCounts, unitName, type Bucket, type BucketUnit, type StatsPeriod } from '../core/stats'
import { Spending } from './Spending'
import { gearStats } from '../core/gearStats'

/** 통계와 기록: 기간을 골라 보고, 막대를 누르면 그 기간의 롤이 나온다. 장비에 쓴 돈은 따로 크게 (아이폰과 같음) */
export function Stats({ onClose }: { onClose: () => void }) {
  const nav = useNav()
  const all = (useLiveQuery(() => db.rolls.toArray(), []) ?? []).filter(kept)
  const cameras = useLiveQuery(() => db.cameras.toArray(), []) ?? []
  const lenses = useLiveQuery(() => db.lenses.toArray(), []) ?? []
  const accessories = useLiveQuery(() => db.filters.toArray(), []) ?? []
  const lots = useLiveQuery(() => db.filmLots.toArray(), []) ?? []
  const frames = useLiveQuery(frameCounts, [])
  const [period, setPeriodState] = useState<StatsPeriod>(getPref('statsPeriod', 'months12') as StatsPeriod)
  const setPeriod = (p: StatsPeriod) => { setPeriodState(p); setPref('statsPeriod', p); setSelected(undefined) }
  const [selected, setSelected] = useState<string>()
  const [custom, setCustomS] = useState<[number, number]>(() => [Number(getPref('statsFrom', '0')) || Date.now() - 89 * 86_400_000, Number(getPref('statsTo', '0')) || Date.now()])
  const setCustom = (v: [number, number]) => { setCustomS(v); setPref('statsFrom', String(v[0])); setPref('statsTo', String(v[1])); setSelected(undefined) }
  const [spending, setSpending] = useState(false)
  const [openRoll, setOpenRoll] = useState<string>()
  const [tab, setTabS] = useState<StatsTab>((getPref('statsTab', 'overview') as StatsTab) || 'overview')
  const setTab = (t: StatsTab) => { setTabS(t); setPref('statsTab', t) }
  const cameraName = (id?: string, brand?: string, model?: string) => {
    const c = cameras.find((x) => x.id === id)
    return c ? `${c.brand} ${c.model}` : [brand, model].filter(Boolean).join(' ') || undefined
  }
  const lensName = (id?: string) => { const l = lenses.find((x) => x.id === id); return l ? `${l.brand} ${l.model}`.trim() : undefined }

  const range = periodRange(period, all.length ? Math.min(...all.map(rollStartOf)) : undefined, new Date(), custom)
  const rolls = all.filter((r) => { const d = rollStartOf(r); return d >= range[0] && d <= range[1] })
  const unit = bucketUnit(period, range)
  const bars = buckets(rolls, range, unit)
  const framesOf = (list: Roll[]) => { const ids = new Set(list.map((r) => r.id)); return Math.max(list.reduce((n, r) => n + (r.frameCount ?? 0), 0), [...ids].reduce((n, id) => n + (frames?.get(id) ?? 0), 0)) }
  const photos = framesOf(rolls)
  const days = new Set(rolls.flatMap((r) => r.days.map((d) => new Date(d.startedAt).toDateString()))).size
  const split = colorSplit(rolls)
  // 필름은 통 그림을 함께 보여 주려고 id로 센다
  const films = topCounts(rolls.map((r) => r.filmId)).map(([id, n]) => {
    const roll = rolls.find((r) => r.filmId === id)!
    return { name: rollFilmName(roll), count: n, film: filmById(id) }
  })
  const picked = bars.find((b) => b.key === selected)
  const first = rolls.length ? Math.min(...rolls.map(rollStartOf)) : undefined
  const last = rolls.length ? Math.max(...rolls.map(rollStartOf)) : undefined

  const g = gearStats(cameras.filter(kept), lenses, all, rolls, rollStartOf)
  const lensCounts = topCounts(rolls.flatMap((r) => [lensName(r.lensId), ...(r.lensChanges ?? []).map((c) => lensName(c.lensId))]), 999)
  const camCounts = topCounts(rolls.map((r) => cameraName(r.cameraId, r.cameraBrand, r.cameraModel)), 999)
  const tabIndex = STATS_TABS.findIndex(([k]) => k === tab)

  return (
    <Sheet title="통계" onClose={onClose}>
      <div className="ios-form">
      <div className="stats-tabs">
        <div className="segmented slide" role="tablist" aria-label="보기" style={{ '--i': tabIndex, '--n': STATS_TABS.length } as React.CSSProperties}>
          {STATS_TABS.map(([k, name]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{name}</button>)}
        </div>
      </div>
      <div className="section">
        <div className="group">
          {/* 아이폰 메뉴와 같은 모양 */}
          <div className="row static"><span className="grow">기간</span>
            <PickMenu label="기간" align="right" className="pick-trigger" trigger={<>{statsPeriodName[period]}<Icon name="chevUpDown" size={24} /></>}
              sections={[{ value: period, options: (Object.keys(statsPeriodName) as StatsPeriod[]).map((p) => [p, statsPeriodName[p]]), onPick: (v) => setPeriod(v as StatsPeriod) }]} /></div>
          {period === 'custom' && (
            <>
              <div className="field"><label htmlFor="stats-from">시작</label>
                <input id="stats-from" type="date" className="input" value={toInputDate(custom[0])} onChange={(e) => e.target.value && setCustom([new Date(`${e.target.value}T12:00:00`).getTime(), custom[1]])} /></div>
              <div className="field"><label htmlFor="stats-to">끝</label>
                <input id="stats-to" type="date" className="input" value={toInputDate(custom[1])} onChange={(e) => e.target.value && setCustom([custom[0], new Date(`${e.target.value}T12:00:00`).getTime()])} /></div>
            </>
          )}
        </div>
        <p className="footnote">{fmtDay(range[0])} – {fmtDay(range[1])}</p>
      </div>

      {tab === 'overview' && (
        <>
          <div className="stat-tiles">
            <Tile label="롤" value={rolls.length} />
            <Tile label="사진" value={photos} />
            <Tile label="촬영한 날" value={days} />
          </div>
          <div className="section">
            <h2>롤 · {unitName[unit]}별</h2>
            <div className="group">
              <BarChart bars={bars} unit={unit} selected={selected} onPick={(k) => setSelected(selected === k ? undefined : k)} />
              {picked && (
                <div className="picked" key={picked.key}>
                  <div className="picked-head"><b>{picked.title}</b><span>{picked.rolls.length}롤 · 사진 {framesOf(picked.rolls)}장</span></div>
                  {[...picked.rolls].sort((a, b) => rollStartOf(a) - rollStartOf(b)).map((r) => (
                    <button key={r.id} className="row" onClick={() => setOpenRoll(r.id)}><RollRow roll={r} /><Icon name="chev" size={18} /></button>
                  ))}
                </div>
              )}
            </div>
            <p className="footnote">{picked ? '다른 막대를 누르거나, 같은 막대를 다시 누르면 닫혀요.' : '막대를 누르면 그때 찍은 롤을 볼 수 있어요.'}</p>
          </div>
          {rolls.length > 0 && (
            <>
              <div className="section">
                <h2>컬러 · 흑백</h2>
                <div className="group stat-card">
                  <Donut slices={[{ name: '컬러', value: split.color }, { name: '흑백', value: split.bw }].filter((x) => x.value > 0)}
                    colors={['var(--safelight)', 'var(--chart-gray2)']} center={String(rolls.length)} centerLabel="롤" valueText={(v) => `${v}롤`} />
                </div>
              </div>
              <div className="section">
                <h2>가장 많이 쓴</h2>
                <div className="group">
                  {films[0] && <Best kind="필름" name={films[0].name} value={`${films[0].count}롤`} icon={films[0].film && <Canister film={films[0].film} size={28} />} />}
                  {camCounts[0] && <Best kind="카메라" name={camCounts[0][0]} value={`${camCounts[0][1]}롤`} />}
                  {lensCounts[0] && <Best kind="렌즈" name={lensCounts[0][0]} value={`${lensCounts[0][1]}롤`} />}
                </div>
              </div>
            </>
          )}
        </>
      )}

      {tab === 'shooting' && (
        <>
          <RankBars title="자주 쓴 필름" unit="롤" items={films.map((f) => ({ name: f.name, count: f.count, icon: f.film && <Canister film={f.film} size={34} /> }))} />
          {camCounts.length > 0 && (
            <div className="section"><h2>카메라</h2>
              <div className="group stat-card"><Donut slices={fold(camCounts)} center={String(camCounts.length)} centerLabel="대" valueText={(v) => `${v}롤`} /></div></div>
          )}
          {lensCounts.length > 0 && (
            <div className="section"><h2>렌즈</h2>
              <div className="group stat-card"><Donut slices={fold(lensCounts)} center={String(lensCounts.length)} centerLabel="개" valueText={(v) => `${v}롤`} /></div></div>
          )}
          <Cloud title="자주 간 장소" unit="롤" items={topCounts(rolls.flatMap((r) => r.locations.map((l) => l.name || undefined)), 14)} />
          <Cloud title="필터" unit="컷" items={topCounts(rolls.flatMap((r) => (r.meterShots ?? []).flatMap((s) => s.filters ?? [])), 14)} />
          <Cloud title="현상" unit="롤" items={topCounts(rolls.map((r) => r.lab || undefined), 14)} />
          <div className="section">
            <h2>걸린 시간 · 기록</h2>
            <div className="group">
              <Info label="한 롤 다 찍는 데" value={avgDaysText(rolls.map((r) => (r.finishedAt ? r.finishedAt - r.loadedAt : 0)))} />
              <Info label="맡기고 스캔 받기까지" value={avgDaysText(rolls.map((r) => (r.droppedAt && r.importedAt ? r.importedAt - r.droppedAt : 0)))} />
              {first !== undefined && <Info label="첫 롤" value={fmtDay(first)} />}
              {last !== undefined && <Info label="최근 롤" value={fmtDay(last)} />}
              <Info label="즐겨찾기한 롤" value={`${rolls.filter((r) => r.favorite).length}롤`} />
            </div>
          </div>
        </>
      )}

      {tab === 'gear' && <GearStats g={g} />}

      {tab === 'money' && (
        <>
          <SpendingCard period={period} range={range} kinds={[
            ['카메라', cameras.filter(kept)], ['렌즈', lenses], ['액세서리', accessories], ['필름', lots],
          ]} onMore={() => setSpending(true)} />
          <PerRoll rows={g.perRoll} />
        </>
      )}
      </div>
      {spending && <Spending onClose={() => setSpending(false)} />}
      {openRoll && (
        // 아이폰처럼 이 창 안에서 옆으로 넘어간다. 뒤로 가면 통계로 돌아온다
        <Sheet title="롤" bare push onClose={() => setOpenRoll(undefined)}>
          <NavContext.Provider value={{ ...nav, pop: () => setOpenRoll(undefined), setTab: () => setOpenRoll(undefined), toPending: (id) => { onClose(); nav.toPending(id) } }}>
            <EmbeddedPage.Provider value><RollDetail id={openRoll} /></EmbeddedPage.Provider>
          </NavContext.Provider>
        </Sheet>
      )}
    </Sheet>
  )
}

type StatsTab = 'overview' | 'shooting' | 'gear' | 'money'
const STATS_TABS: [StatsTab, string][] = [['overview', '개요'], ['shooting', '촬영'], ['gear', '장비'], ['money', '비용']]

/** 차트 색: 늘 이 순서로 (돌려 쓰지 않음). 다섯 개를 넘으면 넷 + '그 밖' (아이폰 StatsPalette와 같음) */
const PALETTE = ['var(--safelight)', '#298c85', '#526ecc', '#dba32e', '#9961ab']
type Slice = { name: string; value: number }
function fold(pairs: [string, number][], keep = 4): Slice[] {
  const sorted = pairs.filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  if (sorted.length <= keep + 1) return sorted.map(([name, value]) => ({ name, value }))
  return [...sorted.slice(0, keep).map(([name, value]) => ({ name, value })), { name: '그 밖', value: sorted.slice(keep).reduce((n, x) => n + x[1], 0) }]
}

/** 도넛 + 오른쪽 범례(이름 · 값 · %) */
function Donut({ slices, center, centerLabel, valueText, colors = PALETTE }: { slices: Slice[]; center: string; centerLabel: string; valueText: (v: number) => string; colors?: string[] }) {
  const total = Math.max(1, slices.reduce((n, s) => n + s.value, 0))
  const color = (i: number) => (slices[i].name === '그 밖' ? 'var(--chart-gray)' : colors[i % colors.length])
  let at = 0
  return (
    <div className="donut-wrap">
      <div className="donut" role="img" aria-label={slices.map((s) => `${s.name} ${valueText(s.value)}`).join(', ')}>
        <svg viewBox="0 0 118 118">
          {slices.map((s, i) => {
            const from = at / total
            at += s.value
            return <path key={s.name} fill={color(i)} d={donutPath(from, at / total)} />
          })}
        </svg>
        <span className="donut-center"><b>{center}</b><small>{centerLabel}</small></span>
      </div>
      <div className="donut-legend">
        {slices.map((s, i) => (
          <div key={s.name}><i style={{ background: color(i) }} /><span className="grow truncate">{s.name}</span><b>{valueText(s.value)}</b><small>{Math.round((s.value / total) * 100)}%</small></div>
        ))}
      </div>
    </div>
  )
}

/** 많이 쓴 것일수록 크게: 글자 크기로 비교하는 태그 모음 */
function Cloud({ title, unit, items }: { title: string; unit: string; items: [string, number][] }) {
  if (!items.length) return null
  const hi = items[0][1], lo = items[items.length - 1][1]
  return (
    <div className="section">
      <h2>{title}</h2>
      <div className="group stat-card cloud-card"><div className="tag-cloud">
        {items.map(([name, n], i) => (
          <span key={name} className={i === 0 ? 'top' : ''} style={{ fontSize: 13 + 9 * (hi > lo ? (n - lo) / (hi - lo) : 1) }}>{name}<small>{n}{unit}</small></span>
        ))}
      </div></div>
    </div>
  )
}

function Best({ kind, name, value, icon }: { kind: string; name: string; value: string; icon?: React.ReactNode }) {
  return (
    <div className={`row static best-row ${icon ? 'has-icon' : ''}`}>
      {icon}
      <span className="grow" style={{ minWidth: 0 }}><span className="sub" style={{ display: 'block', fontSize: 12 }}>{kind}</span><span className="truncate" style={{ display: 'block' }}>{name}</span></span>
      <b>{value}</b>
    </div>
  )
}

/** 가진 렌즈(회색)와 찍은 롤(주황)을 구간별 비율로 나란히: 주황이 높으면 가진 것보다 자주 쓰는 구간 */
function ShareColumns({ title, rows, short }: { title: string; rows: { name: string; owned: number; used: number }[]; short: string[] }) {
  const ot = Math.max(1, rows.reduce((n, r) => n + r.owned, 0)), ut = Math.max(1, rows.reduce((n, r) => n + r.used, 0))
  return (
    <div className="section">
      <h2>{title}</h2>
      <div className="group stat-card">
        <div className="share-legend"><span><i className="owned" />가진 렌즈</span><span><i />찍은 롤</span></div>
        <div className="share-chart">
          <div className="share-axis"><span>100%</span><span>50%</span><span>0%</span></div>
          <div className="share-plot" style={{ gridTemplateColumns: `repeat(${rows.length}, 1fr)` }}>
            {rows.map((r, i) => (
              <div key={r.name} className="share-col" title={`${r.name} · 가진 렌즈 ${r.owned}개 · 찍은 롤 ${r.used}롤`}>
                <div className="share-bars">
                  <span className="owned" style={{ height: `${(r.owned / ot) * 100}%` }} />
                  <span style={{ height: `${(r.used / ut) * 100}%` }} />
                </div>
                <small>{short[i]}</small>
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="footnote">가진 렌즈 {rows.reduce((n, r) => n + r.owned, 0)}개 · 이 기간 {rows.reduce((n, r) => n + r.used, 0)}롤. 주황이 더 높은 구간을 더 자주 써요.</p>
    </div>
  )
}

/** 롤당 비용: 카메라 값 ÷ 그 카메라로 찍은 롤 (여태까지) */
function PerRoll({ rows }: { rows: { name: string; cost: number; rolls: number }[] }) {
  if (!rows.length) return null
  const max = Math.max(1, ...rows.map((r) => r.cost))
  return (
    <div className="section">
      <h2>롤당 비용</h2>
      <div className="group stat-card">
        {rows.map((r) => (
          <div key={r.name} className="cost-row">
            <span className="truncate">{r.name}</span>
            <span className="cost-track"><span style={{ width: `${(r.cost / max) * 46}%` }} /><b>{priceText(r.cost)} · {r.rolls}롤</b></span>
          </div>
        ))}
      </div>
      <p className="footnote">카메라 구입 금액을 찍은 롤 수로 나눴어요. 많이 찍을수록 내려가요.</p>
    </div>
  )
}

/** 설정 화면 미리보기: 최근 12달 롤 수 · 달별 막대 · 사진 · 가장 많이 쓴 필름 (아이폰 StatsPreviewCard와 같음) */
export function StatsPreview() {
  const all = (useLiveQuery(() => db.rolls.toArray(), []) ?? []).filter(kept)
  const frames = useLiveQuery(frameCounts, [])
  const range = periodRange('months12', undefined, new Date())
  const rolls = all.filter((r) => { const d = rollStartOf(r); return d >= range[0] && d <= range[1] })
  const bars = buckets(rolls, range, 'month')
  const ids = new Set(rolls.map((r) => r.id))
  const photos = Math.max(rolls.reduce((n, r) => n + (r.frameCount ?? 0), 0), [...ids].reduce((n, id) => n + (frames?.get(id) ?? 0), 0))
  const top = topCounts(rolls.map((r) => r.filmId), 1)[0]
  const topRoll = top && rolls.find((r) => r.filmId === top[0])
  const max = Math.max(1, ...bars.map((b) => b.rolls.length))
  return (
    <div className="stats-preview">
      <div className="stats-preview-head"><b>{rolls.length}</b><span className="sub">롤 · 최근 12달</span><span className="grow" /><b className="small">사진 {groupedNumber(photos)}장</b></div>
      <div className="mini-bars" role="img" aria-label={bars.map((b) => `${b.title} ${b.rolls.length}롤`).join(', ')}>
        {bars.map((b) => <div key={b.key} className={b.rolls.length ? 'on' : ''} style={{ height: `${(b.rolls.length / max) * 100}%` }} />)}
      </div>
      <div className="mini-labels">{bars.filter((_, i) => i % 3 === 0).map((b) => <div key={b.key}>{b.label}</div>)}</div>
      {topRoll && (
        <div className="stats-preview-foot">
          {filmById(top[0]) && <Canister film={filmById(top[0])!} size={18} />}
          <span className="sub grow">가장 많이 쓴 필름</span><b className="small truncate">{rollFilmName(topRoll)}</b>
        </div>
      )}
    </div>
  )
}

function Info({ label, value }: { label: string; value: string }) {
  return <div className="row static"><span className="grow">{label}</span><span className="value">{value}</span></div>
}

/** 장비에 쓴 돈: 여태까지 합계를 크게, 기간 구입, 종류별 비율 막대 */
function SpendingCard({ period, range, kinds, onMore }: {
  period: StatsPeriod; range: [number, number]; kinds: [string, { price?: string; purchasedAt?: number }[]][]; onMore: () => void
}) {
  const sums = kinds.map(([name, list]) => ({
    name, total: list.reduce((n, x) => n + priceValue(x.price), 0),
    inPeriod: list.filter((x) => x.purchasedAt !== undefined && x.purchasedAt >= range[0] && x.purchasedAt <= range[1]).reduce((n, x) => n + priceValue(x.price), 0),
  }))
  const total = sums.reduce((n, x) => n + x.total, 0)
  const inPeriod = sums.reduce((n, x) => n + x.inPeriod, 0)
  return (
    <div className="section">
      <h2>장비에 쓴 돈</h2>
      <div className="group">
        <div className="spend-card">
        <span className="sub">여태까지</span>
        <b className="spend-total">{priceText(total)}</b>
        {period !== 'all' && <div className="spend-period">{statsPeriodName[period]} 구입 {priceText(inPeriod)}</div>}
        {total > 0 && (() => {
          const top = sums.reduce((a, b) => (b.total > a.total ? b : a))
          return <div className="spend-donut"><Donut slices={sums.map((x) => ({ name: x.name, value: x.total })).filter((x) => x.value > 0)}
            center={`${Math.round((top.total / total) * 100)}%`} centerLabel={top.name} valueText={priceText} /></div>
        })()}
        </div>
        <button className="row" onClick={onMore}><span className="grow">장비별 · 카메라 조합 자세히</span><Icon name="chev" size={18} /></button>
      </div>
      <p className="footnote">구입 금액을 적은 것만 더해요. 기간 구입은 구입일을 적은 것만이에요.</p>
    </div>
  )
}

/** 내 장비: 보유·판매, 구성, 초점거리·조리개(가진 것 vs 찍은 것), 롤당 비용, 오래 안 쓴 장비 (아이폰과 같음) */
function GearStats({ g }: { g: ReturnType<typeof gearStats> }) {
  return (
    <>
      <div className="section">
        <h2>내 장비</h2>
        <div className="stat-tiles">
          <Tile label="카메라" value={g.owned} />
          <Tile label="렌즈" value={g.lenses} />
          <Tile label="판 장비" value={g.sold} />
        </div>
        {g.digital > 0 && <p className="footnote">디지털 카메라 {g.digital}대 포함</p>}
      </div>
      {g.kinds.length > 0 && (
        <div className="section"><h2>카메라 종류</h2>
          <div className="group stat-card"><Donut slices={fold(g.kinds.map((k) => [k.name, k.count]))} center={String(g.owned)} centerLabel="대" valueText={(v) => `${v}대`} /></div></div>
      )}
      <Cloud title="카메라 브랜드" unit="대" items={g.brands.slice(0, 14).map((x) => [x.name, x.count])} />
      <Cloud title="렌즈 마운트" unit="개" items={g.mounts.slice(0, 14).map((x) => [x.name, x.count])} />
      {g.focal.some((x) => x.owned || x.used) && <ShareColumns title="초점거리 (mm)" rows={g.focal} short={['~23', '24–34', '35–60', '61–135', '136~']} />}
      {g.aperture.some((x) => x.owned || x.used) && <ShareColumns title="최대개방" rows={g.aperture} short={['~1.4', '2', '2.8', '3.5~']} />}
      {g.idle.length > 0 && (
        <div className="section">
          <h2>오래 안 쓴 장비</h2>
          <div className="group">{g.idle.map((x, i) => <Info key={`${x.name}-${i}`} label={x.name} value={x.text} />)}</div>
          <p className="footnote">6개월 넘게 롤에 쓰지 않은 카메라·렌즈예요.</p>
        </div>
      )}
    </>
  )
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="stat-tile">
      <b>{groupedNumber(value)}</b>
      <span>{label}</span>
    </div>
  )
}

/** 기간 막대 (한 가지 색). 누르면 그 막대를 고른다. 가장 많은 막대(또는 고른 막대)에만 숫자 */
function BarChart({ bars, unit, selected, onPick }: { bars: Bucket[]; unit: BucketUnit; selected?: string; onPick: (key: string) => void }) {
  const max = Math.max(1, ...bars.map((m) => m.rolls.length))
  const peak = bars.reduce((a, b) => (b.rolls.length > a.rolls.length ? b : a), bars[0])
  const labelled = selected ? bars.find((b) => b.key === selected) : peak
  // 숫자가 가장 높은 막대 위에 붙으면 그만큼 낮춘다
  const full = labelled && labelled.rolls.length === max ? 114 : 128
  const step = labelStep(unit, bars.length)
  return (
    <div className="bar-chart">
      <div className="bar-plot" role="img" aria-label={bars.map((m) => `${m.title} ${m.rolls.length}롤`).join(', ')}>
        {bars.map((m) => (
          <button key={m.key} type="button" title={`${m.title} · ${m.rolls.length}롤`} onClick={() => onPick(m.key)}>
            {m === labelled && m.rolls.length > 0 && <b>{m.rolls.length}</b>}
            <span style={{ height: (m.rolls.length / max) * full, opacity: selected && selected !== m.key ? 0.35 : 1 }} />
          </button>
        ))}
      </div>
      <div className="bar-labels">
        {bars.filter((_, i) => i % step === 0).map((m, i) => <span key={m.key} style={{ flex: Math.min(step, bars.length - i * step) }}>{m.label}</span>)}
      </div>
    </div>
  )
}

/** 많이 쓴 순위: 이름 · 길이로 비교되는 막대 · 숫자 */
function RankBars({ title, unit, items }: { title: string; unit: string; items: { name: string; count: number; icon?: React.ReactNode }[] }) {
  const max = Math.max(1, ...items.map((i) => i.count))
  return (
    <div className="section">
      <h2>{title}</h2>
      <div className="group rank-card">
        {items.length === 0 ? <div className="row static"><span className="value">기록이 없어요</span></div> : items.map((item) => (
          <div key={item.name} className="rank-row" title={`${item.name} · ${item.count}${unit}`}>
            {item.icon && <span className="rank-icon">{item.icon}</span>}
            <span className="rank-main">
              <span className="rank-name truncate">{item.name}</span>
              <span className="rank-track"><span className="rank-bar" style={{ width: `${(item.count / max) * 100}%` }} /></span>
            </span>
            <span className="rank-value">{item.count}{unit}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
