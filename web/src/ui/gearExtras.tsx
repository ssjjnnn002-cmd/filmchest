import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { defaultAccessoryKinds, uid } from '../core/types'
import { getPref, setPref } from '../platform'
import { forgetSuggestion, hiddenSet, rememberSuggestion } from '../suggest'
import { filmLotSortTitle, filmStockGroups, groupTitle, type FilmLotSort, type GearGroup } from '../core/gearGroup'
import { Icon, toInputDate } from './common'

const cleanTag = (raw: string) => raw.trim().replace(/^#+/, '').trim()

/** 장비·롤에 붙은 모든 태그 */
export function useAllTags() {
  const lists = useLiveQuery(async () => [
    ...(await db.cameras.toArray()).map((x) => x.tags ?? []),
    ...(await db.lenses.toArray()).map((x) => x.tags ?? []),
    ...(await db.filters.toArray()).map((x) => x.tags ?? []),
    ...(await db.rolls.toArray()).map((x) => x.tags ?? []),
  ], [])
  return useMemo(() => (lists ?? []).flat(), [lists])
}

/** 태그 넣기: 붙인 태그(× 빼기) + 입력 + 예전 태그 추천(× 추천 지우기) */
export function TagField({ tags, setTags }: { tags: string[]; setTags: (t: string[]) => void }) {
  const [text, setText] = useState('')
  const [rev, setRev] = useState(0)
  const used = useAllTags()
  const hits = useMemo(() => {
    const hidden = hiddenSet('tags')
    let known: string[] = []
    try { known = JSON.parse(getPref('tags', '[]')) } catch { /* 없음 */ }
    const seen = new Set(tags.map((t) => t.toLowerCase()))
    const out: string[] = []
    for (const t of [...known, ...used]) {
      const k = t.toLowerCase()
      if (hidden.has(k) || seen.has(k)) continue
      seen.add(k)
      out.push(t)
    }
    const q = cleanTag(text).toLowerCase()
    return out.filter((t) => !q || t.toLowerCase().includes(q)).slice(0, 12)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tags, used, text, rev])
  const add = (raw: string) => {
    const t = cleanTag(raw)
    if (!t) return
    if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) setTags([...tags, t])
    rememberSuggestion('tags', t)
    setText('')
  }
  return (
    <div className="section">
      <h2>태그</h2>
      <div className="group">
        {tags.length > 0 && (
          <div className="suggest">
            {tags.map((t) => (
              <span key={t} className="chip-row active">
                <button type="button" onClick={() => setTags(tags.filter((x) => x !== t))}>#{t}</button>
                <button type="button" className="chip-x" aria-label={`${t} 빼기`} onClick={() => setTags(tags.filter((x) => x !== t))}><Icon name="close" size={13} /></button>
              </span>
            ))}
          </div>
        )}
        <div className="field">
          <input className="input left" placeholder="태그 추가" value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(text) } }} />
          {text.trim() && <button type="button" className="btn small" onClick={() => add(text)}>추가</button>}
        </div>
        {hits.length > 0 && (
          <div className="suggest">
            {hits.map((t) => (
              <span key={t} className="chip-row">
                <button type="button" onClick={() => add(t)}>#{t}</button>
                <button type="button" className="chip-x" aria-label={`${t} 추천 지우기`} onClick={() => { forgetSuggestion('tags', t); setRev((n) => n + 1) }}><Icon name="close" size={13} /></button>
              </span>
            ))}
          </div>
        )}
      </div>
      <p className="footnote">검색과 목록 정리에 써요. 입력하고 완료를 누르면 붙어요.</p>
    </div>
  )
}

/** 태그 칩 줄 (보기만) */
export function TagChips({ tags }: { tags?: string[] }) {
  if (!tags?.length) return null
  return (
    <div className="suggest" style={{ padding: '4px 0' }}>
      {tags.map((t) => <span key={t} className="chip-row active"><span>#{t}</span></span>)}
    </div>
  )
}

/** 태그로 거르는 칩 줄 */
export function TagFilter({ tags, value, onChange }: { tags: string[]; value?: string; onChange: (t?: string) => void }) {
  const list = useMemo(() => {
    const count = new Map<string, number>()
    tags.forEach((t) => count.set(t, (count.get(t) ?? 0) + 1))
    return [...count.keys()].sort((a, b) => (count.get(b)! - count.get(a)!) || (a < b ? -1 : a > b ? 1 : 0))
  }, [tags])
  if (!list.length) return null
  return (
    <div className="chips tag-chips">
      {list.map((t) => (
        <button key={t} className={`chip ${value === t ? 'active' : ''}`} style={{ height: 32, fontSize: 14 }} onClick={() => onChange(value === t ? undefined : t)}>#{t}</button>
      ))}
    </div>
  )
}

/** 액세서리 유형: 기본 + 사용자가 더한 것 */
export function accessoryKinds(): string[] {
  let added: string[] = []
  try { added = JSON.parse(getPref('accessoryKinds', '[]')) } catch { /* 없음 */ }
  return [...defaultAccessoryKinds, ...added.filter((k) => !defaultAccessoryKinds.includes(k))]
}
export function addAccessoryKind(raw: string) {
  const name = raw.trim()
  if (!name || accessoryKinds().includes(name)) return
  let added: string[] = []
  try { added = JSON.parse(getPref('accessoryKinds', '[]')) } catch { /* 없음 */ }
  setPref('accessoryKinds', JSON.stringify([...added, name]))
}

/** 태그별로 묶기. 태그가 여럿이면 여러 묶음에, 태그 없는 것은 맨 아래. 묶지 않으면 제목 없는 한 묶음 */
export function tagSections<T extends { tags?: string[] }>(items: T[], grouped: boolean): { title?: string; items: T[] }[] {
  if (!grouped) return [{ items }]
  const all = [...new Set(items.flatMap((x) => x.tags ?? []))].sort((a, b) => a.localeCompare(b))
  const out: { title?: string; items: T[] }[] = all.map((t) => ({ title: `#${t}`, items: items.filter((x) => x.tags?.includes(t)) }))
  const none = items.filter((x) => !x.tags?.length)
  if (none.length) out.push({ title: '태그 없음', items: none })
  return out
}

/** 블록 안 태그 한 줄. 없어도 자리를 지켜 블록 높이가 같다 */
export function TagLine({ tags }: { tags?: string[] }) {
  return (
    <span className="tag-line" style={{ visibility: tags?.length ? 'visible' : 'hidden' }}>
      {tags?.length ? tags.map((t) => `#${t}`).join(' ') : '#'}
    </span>
  )
}

/** 예전에 카메라 안에 적어 둔 액세서리를 액세서리 탭 장비로 옮긴다 */
export async function migrateAccessories() {
  const cams = await db.cameras.toArray()
  for (const c of cams) {
    if (!c.accessories?.length) continue
    const ids = [...(c.accessoryIds ?? [])]
    for (const a of c.accessories) {
      if (!a.name.trim()) continue
      const id = uid()
      await db.filters.put({ id, kind: accessoryKinds().includes(a.name) ? a.name : '기타', name: a.name, price: a.price, createdAt: Date.now() })
      ids.push(id)
    }
    await db.cameras.update(c.id, { accessories: undefined, accessoryIds: ids })
  }
}

/** 검색 칸 옆 '묶어 보기' 버튼 (고른 기준이 있으면 주황으로 채움). 아이폰 GearGroupMenu와 같다 */
export function GroupMenu({ value, options, onChange }: { value: GearGroup; options: GearGroup[]; onChange: (g: GearGroup) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div style={{ position: 'relative' }}>
      <button type="button" className={`icon-toggle ${value !== 'none' ? 'on' : ''}`} aria-label="묶어 보기" title="묶어 보기"
        aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="group" size={20} />
      </button>
      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 29 }} onClick={() => setOpen(false)} />
          <div className="menu" style={{ top: 46 }} role="menu">
            {options.map((g) => (
              <button key={g} type="button" role="menuitemradio" aria-checked={g === value} className="row"
                onClick={() => { onChange(g); setOpen(false) }}>
                <span style={{ width: 22, color: 'var(--safelight)' }}>{g === value ? '✓' : ''}</span>{groupTitle[g]}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/** 내 장비 필름 탭의 '정렬·묶기' 버튼: 정렬 기준 · 오름/내림 · 묶기 기준 (아이폰 FilmLotMenu와 같음) */
export function FilmLotMenu({ group, sort, desc, onGroup, onSort, onDesc }: {
  group: GearGroup; sort: FilmLotSort; desc: boolean
  onGroup: (g: GearGroup) => void; onSort: (s: FilmLotSort) => void; onDesc: (d: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const item = (on: boolean, label: string, act: () => void) => (
    <button key={label} type="button" role="menuitemradio" aria-checked={on} className="row" onClick={() => { act(); setOpen(false) }}>
      <span style={{ width: 22, color: 'var(--safelight)' }}>{on ? '✓' : ''}</span>{label}
    </button>
  )
  return (
    <div style={{ position: 'relative' }}>
      <button type="button" className="icon-toggle on" aria-label="정렬·묶기" title="정렬·묶기" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="sort" size={20} />
      </button>
      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 29 }} onClick={() => setOpen(false)} />
          <div className="menu" style={{ top: 46 }} role="menu">
            <div className="menu-title">정렬</div>
            {(Object.keys(filmLotSortTitle) as FilmLotSort[]).map((k) => item(k === sort, filmLotSortTitle[k], () => onSort(k)))}
            {item(!desc, '오름차순', () => onDesc(false))}
            {item(desc, '내림차순', () => onDesc(true))}
            <div className="menu-title">묶기</div>
            {filmStockGroups.map((g) => item(g === group, groupTitle[g], () => onGroup(g)))}
          </div>
        </>
      )}
    </div>
  )
}


/** 안 적어도 되는 날짜: 적기 전에는 '기록 안 함', 누르면 오늘로 채우고 고친다 (아이폰·갤럭시와 같음) */
export function OptionalDate({ label, value, onChange }: { label: string; value?: number; onChange: (v?: number) => void }) {
  return (
    <div className="field">
      <label>{label}</label>
      {value === undefined
        ? <button type="button" className="plain-value" onClick={() => { const d = new Date(); d.setHours(12, 0, 0, 0); onChange(d.getTime()) }}>기록 안 함</button>
        : <span className="date-clear">
          <input type="date" className="input" aria-label={label} value={toInputDate(value)} onChange={(e) => onChange(e.target.value ? new Date(`${e.target.value}T12:00:00`).getTime() : undefined)} />
          <button type="button" className="chip-x" aria-label={`${label} 지우기`} onClick={() => onChange(undefined)}><Icon name="close" size={13} /></button>
        </span>}
    </div>
  )
}
