// 갤럭시 저장소. 웹앱(Dexie/IndexedDB)과 같은 모양으로 쓰도록 만든 작은 문서 저장소.
// 웹 화면 코드의 db.rolls.get(...), db.rolls.where('cameraId').equals(id).toArray() 같은 호출을 그대로 옮길 수 있다.
// 실제 저장은 SQLite 한 테이블(docs)에 JSON으로. 바뀌면 useLiveQuery를 쓰는 화면이 다시 읽는다.
import { openDatabaseSync } from 'expo-sqlite'
import { useEffect, useRef, useState } from 'react'
import { addTomb, type Tombs } from './core/syncMerge'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS docs (
    coll TEXT NOT NULL,
    id TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (coll, id)
  );
  CREATE TABLE IF NOT EXISTS prefs (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
`
/** 진짜 기록. 기기 설정(prefs)은 늘 여기에 */
const base = openDatabaseSync('filmchest.db')
base.execSync(SCHEMA)

// ───── 개발자 모드 '샘플 기록': 켜면 기록(docs)만 다른 파일(filmchest-sample.db)에서 읽고 쓴다.
// 진짜 기록에 닿지 않고, 드라이브와 주고받지도 않는다 (웹 core/sampleMode와 같음)
const SAMPLE_KEY = 'sampleMode'
function openSample() {
  const s = openDatabaseSync('filmchest-sample.db')
  s.execSync(SCHEMA)
  return s
}
let sql = base.getFirstSync<{ value: string }>('SELECT value FROM prefs WHERE key = ?', SAMPLE_KEY)?.value === '1' ? openSample() : base
export const isSampleMode = () => sql !== base
const tables = new Set<{ reset(): void }>()
/** 켜고 끄면 저장소를 바꾸고 화면이 모두 다시 읽는다 */
export function setSampleMode(on: boolean) {
  setPref(SAMPLE_KEY, on ? '1' : '')
  if (on === isSampleMode()) return
  sql = on ? openSample() : base
  tables.forEach((t) => t.reset())
  changed()
}

// --- 바뀜 알림

let revision = 0
const listeners = new Set<() => void>()
// 바뀐 표만 알린다: 롤 하나를 고쳤다고 모든 화면이 모든 것을 다시 읽으면 스크롤이 끊긴다
let dirty = new Set<string>()
let everything = false
let queued = false
const queries = new Set<{ tables: Set<string>; run: () => void }>()
/** 읽는 중인 조회들이 어떤 표를 봤는지 적는다 */
const reading = new Set<Set<string>>()
const touch = (name: string) => { reading.forEach((s) => s.add(name)) }
function changed(name?: string) {
  revision += 1
  if (name) dirty.add(name)
  else everything = true
  // 한 번에 여러 번 바뀌어도 화면은 한 번만 다시 읽게
  if (queued) return
  queued = true
  queueMicrotask(() => {
    const names = dirty, all = everything
    dirty = new Set(); everything = false; queued = false
    for (const q of [...queries]) if (all || !q.tables.size || [...q.tables].some((t) => names.has(t))) q.run()
    listeners.forEach((fn) => fn())
  })
}
export const storeRevision = () => revision
export function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

type Doc = Record<string, any>

// ───── 기기 사이 맞추기 (core/syncMerge, 웹 db.ts와 같음): 고친 시각을 붙이고, 지우면 지움 표시를 남긴다.
// 드라이브에서 받은 것을 넣는 동안(applyingRemote)은 받은 시각 그대로 두고 표시도 남기지 않는다
export const SYNC_TABLES = ['cameras', 'lenses', 'filters', 'filmLots', 'customFilms', 'rolls', 'projects']
let remote = 0
export async function applyingRemote<T>(fn: () => Promise<T>): Promise<T> {
  remote += 1
  try { return await fn() } finally { remote -= 1 }
}
export function readTombs(): Tombs {
  try { return JSON.parse(getPref('syncTombs', '{}')) as Tombs } catch { return {} }
}
export const writeTombs = (t: Tombs) => { if (!isSampleMode()) setPref('syncTombs', JSON.stringify(t)) }
const get = (o: Doc, path: string) => !path.includes('.') ? o[path] : path.split('.').reduce((v, k) => v?.[k], o)
const cmp = (a: any, b: any) => (a === b ? 0 : a === undefined ? 1 : b === undefined ? -1 : a < b ? -1 : 1)
const clone = <T,>(o: T): T => (o === undefined ? o : JSON.parse(JSON.stringify(o)))

/** 예전에 JSON에 넣었던 큰 사진 문자열은 메모리에 두지 않는다. 파일(hasPhoto)로 본다. */
function lightDoc<T extends Doc>(row: T): T {
  const photo = row.photo
  if (typeof photo === 'string' && photo.length > 512) {
    const next = { ...row, hasPhoto: true as const }
    delete next.photo
    return next
  }
  return row
}

/** 읽기는 사실 바로 끝난다. 웹과 같은 모양(Promise)으로 주되 값을 함께 실어, 화면이 첫 그림부터 쓸 수 있게 한다 */
type Ready<R> = Promise<R> & { now?: { value: R } }
const ready = <R,>(value: R): Ready<R> => Object.assign(Promise.resolve(value), { now: { value } })

export class Collection<T extends Doc> {
  constructor(private table: Table<T, any>, private pick: (row: T) => boolean, private order?: string, private desc = false, private eq?: { field: string; value: any }) {}
  private rows() {
    const from = this.eq ? this.table.having(this.eq.field, this.eq.value) : this.table.all()
    const list = from.filter(this.pick)
    if (this.order) list.sort((a, b) => cmp(get(a, this.order!), get(b, this.order!)))
    if (this.desc) list.reverse()
    return list
  }
  reverse() { return new Collection(this.table, this.pick, this.order, !this.desc, this.eq) }
  filter(fn: (row: T) => boolean) { return new Collection(this.table, (r) => this.pick(r) && fn(r), this.order, this.desc, this.eq) }
  toArraySync() { return this.rows().map(clone) }
  toArray() { return ready(this.toArraySync()) }
  sortBySync(field: string) {
    const list = this.rows().sort((a, b) => cmp(get(a, field), get(b, field)))
    return (this.desc ? list.reverse() : list).map(clone)
  }
  sortBy(field: string) { return ready(this.sortBySync(field)) }
  /** 고른 하나만 (나머지는 복사하지 않는다) */
  choose(fn: (rows: readonly T[]) => T | undefined) { return ready(clone(fn(this.rows()))) }
  first() { return ready(clone(this.rows()[0]) as T | undefined) }
  countSync() { return this.rows().length }
  count() { return ready(this.rows().length) }
  async delete() {
    const keys = this.rows().map((r) => this.table.keyOf(r))
    for (const k of keys) this.table.remove(k)
    if (keys.length) changed(this.table.name)
    return keys.length
  }
  async modify(patch: Partial<T> | ((row: T) => void)) {
    const rows = this.rows()
    this.table.together(() => {
      for (const r of rows) {
        const next = clone(r)
        if (typeof patch === 'function') patch(next)
        else Object.assign(next, patch)
        this.table.write(next)
      }
    })
    if (rows.length) changed(this.table.name)
    return rows.length
  }
}

export class Table<T extends Doc, K extends string = string> {
  private cache: Map<string, T> | null = null
  constructor(readonly name: string, readonly key: string = 'id') { tables.add(this) }
  /** 저장소를 바꿨을 때 다시 읽게 */
  reset() { this.cache = null; this.index.clear() }
  /** 칸 값으로 미리 묶어 둔 줄 (롤마다 모든 사진을 훑지 않게). 쓰면 버리고 다음에 다시 만든다 */
  private index = new Map<string, Map<any, T[]>>()
  having(field: string, value: any): T[] {
    const rows = this.all()
    let by = this.index.get(field)
    if (!by) {
      by = new Map()
      for (const r of rows) { const v = get(r, field), list = by.get(v); if (list) list.push(r); else by.set(v, [r]) }
      this.index.set(field, by)
    }
    return by.get(value) ?? []
  }
  /** 여러 줄을 한 번에 저장 (줄마다 따로 저장하면 느리다) */
  together(fn: () => void) { sql.withTransactionSync(fn) }
  private one(id: any) { this.all(); return this.cache!.get(String(id)) }

  keyOf(row: T) { return String(row[this.key]) }
  all(): T[] {
    touch(this.name)
    if (!this.cache) {
      this.cache = new Map()
      for (const r of sql.getAllSync<{ id: string; data: string }>('SELECT id, data FROM docs WHERE coll = ?', this.name)) {
        try { this.cache.set(r.id, JSON.parse(r.data)) } catch { /* 깨진 줄은 건너뛴다 */ }
      }
    }
    return [...this.cache.values()]
  }
  write(row: T) {
    this.all()
    if (!remote && SYNC_TABLES.includes(this.name)) row = { ...row, updatedAt: Date.now() }
    this.index.clear()
    const id = this.keyOf(row)
    // undefined 필드는 지운다 (웹 Dexie와 같게)
    const clean = JSON.parse(JSON.stringify(row))
    this.cache!.set(id, clean)
    sql.runSync('INSERT OR REPLACE INTO docs (coll, id, data) VALUES (?, ?, ?)', this.name, id, JSON.stringify(clean))
  }
  remove(id: string) {
    this.all()
    if (!remote && SYNC_TABLES.includes(this.name) && this.cache!.has(id)) writeTombs(addTomb(readTombs(), this.name, id))
    this.index.clear()
    this.cache!.delete(id)
    sql.runSync('DELETE FROM docs WHERE coll = ? AND id = ?', this.name, id)
  }

  get(id: K | undefined | null) { return ready(this.getSync(id)) }
  getSync(id: K | undefined | null) { return id == null ? undefined : clone(this.one(id)) }
  async put(row: T) { this.write(row); changed(this.name); return this.keyOf(row) as K }
  async add(row: T) { return this.put(row) }
  async bulkAdd(rows: T[]) { if (!rows.length) return; this.together(() => { for (const r of rows) this.write(r) }); changed(this.name) }
  async bulkPut(rows: T[]) { return this.bulkAdd(rows) }
  async update(id: K, patch: Partial<T>) {
    const row = this.one(id)
    if (!row) return 0
    const next = { ...clone(row), ...patch }
    for (const k of Object.keys(patch)) if ((patch as Doc)[k] === undefined) delete (next as Doc)[k]
    this.write(next)
    changed(this.name)
    return 1
  }
  async delete(id: K) { this.remove(String(id)); changed(this.name) }
  async clear() {
    this.all()
    this.index.clear()
    this.cache!.clear()
    sql.runSync('DELETE FROM docs WHERE coll = ?', this.name)
    changed(this.name)
  }
  toArray() { return ready(this.toArraySync()) }
  /**
   * 휴지통만. json_extract는 큰 사진 문자열이 든 줄을 통째로 풀다가 메모리가 터질 수 있어서
   * 글자 검색으로 후보만 고르고, 캐시(all)도 건드리지 않는다.
   */
  deletedOnly(): T[] {
    touch(this.name)
    try {
      const rows = sql.getAllSync<{ data: string }>(
        `SELECT data FROM docs WHERE coll = ? AND instr(data, '"deletedAt":') > 0`,
        this.name,
      )
      const out: T[] = []
      for (const row of rows) {
        try {
          const parsed = lightDoc(JSON.parse(row.data) as T)
          if (parsed.deletedAt) out.push(parsed)
        } catch { /* 깨진 줄은 건너뛴다 */ }
      }
      return out
    } catch {
      return []
    }
  }
  countSync() { return this.all().length }
  count() { return ready(this.all().length) }
  toArraySync() { return this.all().map(clone) }
  where(field: string) {
    return {
      equals: (v: any) => new Collection<T>(this, () => true, undefined, false, { field, value: v }),
      anyOf: (list: any[]) => new Collection<T>(this, (r) => list.includes(get(r, field))),
    }
  }
  orderBy(field: string) { return new Collection<T>(this, () => true, field) }
  filter(fn: (row: T) => boolean) { return new Collection<T>(this, fn) }
}

/** 웹 Dexie의 db.transaction('rw', ...tables, fn)과 같은 모양. 여기선 그냥 차례로 실행한다. */
export async function transaction(..._args: any[]) {
  const fn = _args[_args.length - 1] as () => Promise<any>
  return fn()
}

/** 웹 dexie-react-hooks의 useLiveQuery와 같은 모양: 저장소가 바뀌면 다시 읽는다 */
export function useLiveQuery<R>(fn: () => Promise<R> | R, deps?: any[]): R | undefined
export function useLiveQuery<R, D>(fn: () => Promise<R> | R, deps: any[], initial: D): R | D
export function useLiveQuery<R>(fn: () => Promise<R> | R, deps: any[] = [], initial?: any) {
  // 첫 그림: 바로 알 수 있는 값이면 빈 화면 없이 그 값으로 그린다
  const first = useRef<{ tables: Set<string>; revision: number } | undefined>(undefined)
  const [value, setValue] = useState<R | undefined>(() => {
    const tables = new Set<string>()
    const got = readNow(fn, tables)
    if (!got) return initial
    first.current = { tables, revision }
    return got.value
  })
  const fnRef = useRef(fn)
  fnRef.current = fn
  useEffect(() => {
    let alive = true
    let turn = 0
    const known = first.current
    first.current = undefined
    const query = { tables: known?.tables ?? new Set<string>(), run: () => {} }
    query.run = () => {
      const mine = ++turn
      reading.add(query.tables)
      const done = () => { if (mine === turn) reading.delete(query.tables) }
      Promise.resolve().then(() => fnRef.current()).then((v) => { done(); if (alive && mine === turn) setValue(v) }, done)
    }
    queries.add(query)
    // 그리는 사이 바뀐 게 없으면 다시 읽지 않는다
    if (!known || known.revision !== revision) query.run()
    return () => { alive = false; queries.delete(query); reading.delete(query.tables) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return value
}

/** 기다리지 않고 알 수 있는 값이면 돌려준다. 어떤 표를 봤는지도 적는다 */
function readNow<R>(fn: () => Promise<R> | R, tables: Set<string>): { value: R } | undefined {
  reading.add(tables)
  try {
    const r = fn()
    if (!(r instanceof Promise)) return { value: r }
    r.catch(() => {})
    return (r as Ready<R>).now
  } catch { return undefined } finally { reading.delete(tables) }
}

// --- 기기 설정 (웹의 localStorage getPref/setPref 자리)

export function getPref<T extends string>(key: string, fallback: T): T {
  return (base.getFirstSync<{ value: string }>('SELECT value FROM prefs WHERE key = ?', key)?.value as T) ?? fallback
}
export function setPref(key: string, value: string) {
  base.runSync('INSERT INTO prefs (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value)
}

/** 예전 표 옮기기용 (진짜 기록 파일) */
export const rawSql = base
