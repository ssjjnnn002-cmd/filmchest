import { suggestRolls } from '../core/rollMatch'
import { createPortal } from 'react-dom'
import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { useNav } from '../App'
import type { Roll } from '../core/types'
import { uid, lensIdAt } from '../core/types'
import { allFilms, filmDisplayName } from '../core/films'
import { readFiles, reversedSet, type ScanResult } from '../core/zip'
import { DarkroomSave } from '../ui/Darkroom'
import { shrink } from '../ui/smallPhoto'
import { readScanner } from '../core/exif'
import { buildTimeline, locationGap, type FrameInfo } from '../core/timeline'
import { exposureText, meterAlignLimit, meterAlignText, meterFrameTitle, meterShotsInScan, meterShotAt } from '../core/meter'
import { importScans } from '../core/importer'
import { Canister, cameraName, Icon, Progress, Sheet, bytesText, fmtDay, rollCameraFormat, rollFilm, rollFilmName, rollTitle, toInputDate, StepRow } from '../ui/common'
import { RollRow } from '../ui/RollRow'
import { RollGalleryButton } from '../ui/GallerySave'
import { gapText, LabField, LocationGap, rememberLab } from './Editors'
import { features } from '../core/features'
import { nameHints, type NameHints } from '../core/nameHints'

type Phase = 'analyzing' | 'pick' | 'confirm' | 'saving' | 'done' | 'error'

export function ImportFlow({ files, rollId, onClose }: { files: File[]; rollId?: string; onClose: () => void }) {
  const nav = useNav()
  const rolls = useLiveQuery(() => db.rolls.toArray(), []) ?? []
  const [phase, setPhase] = useState<Phase>('analyzing')
  const [scan, setScan] = useState<ScanResult>()
  const [setIndex, setSetIndex] = useState(0)
  const [roll, setRoll] = useState<Roll>()
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  /** 암실 저장 효과: 컷 이미지 주소와 다 됐는지, 다 되면 넘어갈 곳 */
  const [darkroom, setDarkroom] = useState<{ frames: (i: number) => string | undefined; finished: boolean; then?: () => void }>()
  const [error, setError] = useState<string>()
  const [thumbs, setThumbs] = useState<string[]>([])
  const [quick, setQuick] = useState(false)
  // 가져온 파일 이름 (폴더면 폴더 이름, 여러 개면 "첫 이름 외 n개")
  const folderName = files[0]?.webkitRelativePath?.split('/')[0]
  const fileName = folderName || (files.length > 1 ? `${files[0].name} 외 ${files.length - 1}개` : files[0]?.name)
  const hints = useMemo(() => nameHints([folderName, ...files.map((f) => f.name)].filter((n): n is string => !!n)), [files, folderName])

  useEffect(() => {
    let urls: string[] = []
    let cancel = false
    readFiles(files, setProgress).then(async (r) => {
      setScan(r)
      const pre = rollId ? await db.rolls.get(rollId) : undefined
      setRoll(pre)
      setPhase(pre ? 'confirm' : 'pick')
      // 손톱만 한 미리보기에 원본을 그대로 그리면 메모리가 모자라다. 한 장씩 줄여 채운다
      for (const f of r.primary.files.slice(0, 12)) {
        const small = await shrink(new Blob([f.data as BlobPart]), 0, 200).catch(() => undefined)
        if (cancel) return
        if (!small) continue
        urls = [...urls, URL.createObjectURL(small)]
        setThumbs(urls)
      }
    }).catch((e: Error) => { setError(e.message || 'zip 파일을 열 수 없어요.'); setPhase('error') })
    return () => { cancel = true; urls.forEach((u) => URL.revokeObjectURL(u)) }
  }, [files, rollId])

  const sets = scan ? [scan.primary, ...scan.alternatives] : []
  const set = sets[setIndex]
  const scanner = useMemo(() => (set ? readScanner(set.files[0].data).name : undefined), [set])
  const order: Record<string, number> = { atLab: 0, finished: 1, loaded: 2 }
  const candidates = rolls.filter((r) => !r.deletedAt && r.status !== 'imported').sort((a, b) => order[a.status] - order[b.status] || b.loadedAt - a.loadedAt)

  // 파일 이름과 맞을 것 같은 롤 (맨 위에 '추천'으로, 아이폰과 같음)
  const cameras = useLiveQuery(() => db.cameras.toArray(), []) ?? []
  const best = useMemo(() => {
    const ids = suggestRolls([folderName, ...files.map((f) => f.name)].filter((n): n is string => !!n).slice(0, 5), hints, candidates.map((r) => ({
      id: r.id, filmId: r.filmId, model: cameras.find((x) => x.id === r.cameraId)?.model ?? r.cameraModel, places: r.locations.map((l) => l.name), lab: r.lab,
      from: Math.min(r.loadedAt, ...r.days.map((d) => d.startedAt)), to: r.droppedAt ?? r.finishedAt ?? Date.now(),
    })))
    return ids.map((id) => candidates.find((r) => r.id === id)!)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rolls, cameras, hints])
  const groups = ([['추천', best], ...([['atLab', '현상 맡김'], ['finished', '촬영 완료'], ['loaded', '촬영 중']] as const).map(([st, title]) => [title, candidates.filter((r) => r.status === st && !best.includes(r))] as const)] as const).filter(([, list]) => list.length)

  const save = async (meterOffset = 0, reversed = false) => {
    if (!roll || !set) return
    // 프리와인딩: 마지막 파일이 1번 컷
    const files = reversed ? reversedSet(set) : set
    setPhase('saving')
    setProgress({ done: 0, total: set.files.length })
    // 보여 줄 때만 한 장씩 만든다 (전부 만들면 스캔이 메모리에 두 벌씩 올라가 휴대폰에서 화면이 꺼진다)
    const urls = new Map<number, string>()
    const frameAt = (i: number) => {
      const f = files.files[i]
      if (!f) return undefined
      let url = urls.get(i)
      if (!url) {
        urls.forEach((u) => URL.revokeObjectURL(u))
        urls.clear()
        url = URL.createObjectURL(new Blob([f.data as BlobPart], { type: f.type || 'image/jpeg' }))
        urls.set(i, url)
      }
      return url
    }
    setDarkroom({ frames: frameAt, finished: false })
    try {
      const camera = roll.cameraId ? await db.cameras.get(roll.cameraId) : undefined
      const lensMap = new Map((await db.lenses.toArray()).map((l) => [l.id, l]))
      // 상세 기록한 컷은 그 컷에 끼운 렌즈
      const lensAt = (frame: number) => { const id = meterShotAt(roll.meterShots, frame, meterOffset)?.lensId ?? lensIdAt(roll, frame); return id ? lensMap.get(id) : undefined }
      const updated = await importScans(files, roll, camera, lensAt, setProgress, meterOffset)
      setRoll(updated)
      // 불이 켜지면 롤 화면으로
      setDarkroom((d) => d && { ...d, finished: true, then: () => { urls.forEach((u) => URL.revokeObjectURL(u)); nav.toast('롤 보관함에 기록했어요'); nav.showRoll(updated.id); onClose() } })
    } catch (e) {
      urls.forEach((u) => URL.revokeObjectURL(u))
      setDarkroom(undefined)
      setError(`저장하지 못했어요. 브라우저 저장 공간이 부족할 수 있어요. (${(e as Error).message})`)
      setPhase('error')
    }
  }

  const saveCamera = useLiveQuery(() => (roll?.cameraId ? db.cameras.get(roll.cameraId) : undefined), [roll?.cameraId])

  return (
    <Sheet title="스캔 불러오기" onClose={onClose} left={phase === 'saving' ? <span /> : <button className="btn ghost" onClick={onClose}>취소</button>}>
      {phase === 'analyzing' && (
        <div className="empty" role="status">
          <div className="spinner" /><span>스캔 파일 확인 중</span>
          {progress.total > 1 && <div style={{ justifySelf: 'stretch' }}><Progress done={progress.done} total={progress.total} /></div>}
          {progress.total > 1 && <span style={{ fontVariantNumeric: 'tabular-nums' }}>{progress.done} / {progress.total}</span>}
        </div>
      )}
      {phase === 'error' && <div className="empty"><b>불러오지 못했어요</b><span>{error}</span></div>}

      {scan && phase === 'pick' && (
        <>
          <Summary name={fileName} thumbs={thumbs} count={scan.primary.files.length} scanner={scanner} foot={candidates.length > 0 ? '어느 롤의 사진인지 골라 주세요.' : undefined} />
          {groups.map(([title, list]) => (
            <div className="section" key={title}>
              <h2>{title}</h2>
              <div className="group">
                {list.map((r) => <button key={r.id} className="row" onClick={() => { setRoll(r); setPhase('confirm') }}><RollRow roll={r} /></button>)}
              </div>
            </div>
          ))}
          <div className="section">
            <div className="group"><button className="row accent" onClick={() => setQuick(true)}><Icon name="plus" size={22} /> 새 롤로 저장</button></div>
            {candidates.length === 0 && <p className="footnote">기록해 둔 롤이 없어요. 필름과 카메라만 고르면 돼요.</p>}
          </div>
        </>
      )}

      {roll && set && phase === 'confirm' && (
        <Confirmation roll={roll} sets={sets} setIndex={setIndex} onSetIndex={setSetIndex}
          onChangeRoll={rollId ? undefined : () => setPhase('pick')} onRoll={setRoll} onSave={save} />
      )}

      {phase === 'saving' && (
        <div className="empty" style={{ paddingInline: 24 }}>
          <b>사진에 촬영 정보 기록 중</b>
          <div style={{ width: '100%' }}><Progress done={progress.done} total={progress.total} /></div>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{progress.done} / {progress.total}</span>
        </div>
      )}

      {phase === 'done' && roll && (
        <div className="empty">
          <Canister film={rollFilm(roll)} size={110} />
          <b>{roll.frameCount}장 기록 완료</b>
          <span>롤 보관함에 기록했어요. 갤러리에 저장을 누르면 공유 창이 열려요. 이미지 저장을 고르면 사진 앱 최근 항목에 들어가요.</span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            <RollGalleryButton rollId={roll.id} title={rollTitle(roll, saveCamera)} onToast={nav.toast} />
            <button className="btn" onClick={() => { onClose(); nav.setTab('rolls'); nav.push({ type: 'roll', id: roll.id }, 'rolls') }}>롤 보기</button>
          </div>
        </div>
      )}

      {darkroom && <DarkroomSave frames={darkroom.frames} done={progress.done} total={progress.total} finished={darkroom.finished} onLightsOn={() => darkroom.then?.()} />}
      {quick && <QuickRoll hints={hints} onClose={() => setQuick(false)} onCreate={(r) => { setQuick(false); setRoll(r); setPhase('confirm') }} />}
    </Sheet>
  )
}

function Summary({ name, thumbs, count, scanner, foot }: { name?: string; thumbs: string[]; count: number; scanner?: string; foot?: string }) {
  return (
    <div className="section">
      <div className="group">
        <div className="scan-summary">
          {name && <div className="scan-line" style={{ color: 'var(--ink)', fontWeight: 600 }}><span style={{ color: 'var(--safelight)', display: 'grid' }}><Icon name="zip" size={24} /></span><span className="truncate">{name}</span></div>}
          {thumbs.length > 0 && (
            <div className="scan-thumbs">
              {thumbs.map((u, i) => <img key={i} src={u} alt="" />)}
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, minWidth: 0 }}>
            <div className="scan-line"><Icon name="photos" size={22} />{count}장</div>
            {scanner && <div className="scan-line"><Icon name="scanner" size={22} /><span className="truncate">{scanner}</span></div>}
          </div>
        </div>
      </div>
      {foot && <p className="footnote">{foot}</p>}
    </div>
  )
}

function ranges(timeline: FrameInfo[], key: (f: FrameInfo) => string) {
  const out: { key: string; start: number; end: number }[] = []
  for (const f of timeline) {
    const k = key(f)
    const last = out.at(-1)
    if (last && last.key === k) last.end = f.frame
    else out.push({ key: k, start: f.frame, end: f.frame })
  }
  return out.map((r) => ({ label: r.key, frames: r.start === r.end ? `${r.start}번` : `${r.start}–${r.end}번` }))
}

function Confirmation({ roll, sets, setIndex, onSetIndex, onChangeRoll, onRoll, onSave }: {
  roll: Roll; sets: ScanResult['primary'][]; setIndex: number; onSetIndex: (i: number) => void
  onChangeRoll?: () => void; onRoll: (r: Roll) => void; onSave: (meterOffset: number, reversed: boolean) => void
}) {
  const camera = useLiveQuery(() => (roll.cameraId ? db.cameras.get(roll.cameraId) : undefined), [roll.cameraId])
  const [offset, setOffset] = useState(features.frameShift ? roll.meterOffset ?? 0 : 0)
  // 거꾸로 가져오기: 고르지 않았으면 롤 카메라 설정(프리와인딩)을 따른다
  const [rev, setRev] = useState<boolean>()
  const reversed = rev ?? !!camera?.prewind
  const count = sets[setIndex].files.length
  const unknownDate = roll.isArchive && roll.days.length === 0
  const timeline = buildTimeline(roll, count)
  // 사진에 위치가 몇 장 들어가는지
  const located = timeline.filter((f) => f.location?.point).length
  const outOfRange = roll.locations.find((l) => l.startFrame > count)
  const gap = locationGap(timeline)
  const lens = useLiveQuery(() => (roll.lensId ? db.lenses.get(roll.lensId) : undefined), [roll.lensId])
  return (
    <>
      <div className="section">
        <div className="group">
          <div className="row static">
            <Canister film={rollFilm(roll)} format={rollCameraFormat(camera, roll)} size={72} />
            <div className="grow">
              <b style={{ fontWeight: 600 }}>{rollFilmName(roll)}</b>
              <div style={{ fontSize: 15, color: 'var(--muted)' }}>{[cameraName(camera, roll), lens?.model].filter(Boolean).join(' + ')}</div>
              {roll.lab && <div className="sub" style={{ fontSize: 12 }}>{roll.lab}</div>}
            </div>
          </div>
          {onChangeRoll && <button className="row accent" style={{ fontSize: 13 }} onClick={onChangeRoll}>다른 롤 선택</button>}
        </div>
      </div>
      <div className="section">
        <h2>사진 {count}장</h2>
        <div className="group"><ScanStrip files={(reversed ? reversedSet(sets[setIndex]) : sets[setIndex]).files} /></div>
      </div>
      {sets.length > 1 && (
        <div className="section">
          <h2>저장할 파일</h2>
          <div className="group">
            {sets.map((s, i) => (
              <button key={i} className="row" onClick={() => onSetIndex(i)}>
                <span className="grow">{s.label} · {s.files.length}장 · {bytesText(s.totalBytes)}</span>
                {i === setIndex && <span style={{ color: 'var(--safelight)' }}>✓</span>}
              </button>
            ))}
          </div>
        </div>
      )}
      {count > 1 && (
        <div className="section">
          <div className="group">
            <label className="toggle"><span>거꾸로 가져오기</span>
              <input type="checkbox" className="switch" checked={reversed} onChange={(e) => setRev(e.target.checked)} /></label>
          </div>
          <p className="footnote">{reversed ? '마지막 사진이 1번 컷이 돼요. 프리와인딩 카메라로 찍은 롤이에요.' : camera?.prewind ? '이 카메라는 프리와인딩으로 설정돼 있어요.' : '프리와인딩 카메라로 찍었으면 켜 주세요.'}</p>
        </div>
      )}
      <ExposureMap roll={roll} count={count} offset={offset} onOffset={setOffset} />
      <div className="section">
        <h2>촬영일</h2>
        <div className="group">
          {unknownDate
            ? <div className="row static"><span className="grow">알 수 없음</span><span className="value">원본 날짜 유지</span></div>
            : ranges(timeline, (f) => fmtDay(f.date)).map((r) => (
              <div key={r.label + r.frames} className="row static"><span className="grow">{r.label}</span><span className="value">{r.frames}</span></div>
            ))}
        </div>
      </div>
      {count > 0 && (
        <div className="section">
          <h2>장소</h2>
          <div className="group">
            {ranges(timeline, (f) => f.location?.name || '기록 없음').map((r) => (
              <div key={r.label + r.frames} className="row static"><span className="grow">{r.label}</span><span className="value">{r.frames}</span></div>
            ))}
            <div className="row static"><span className="grow">위치가 들어가는 사진</span><span className="value">{count}장 중 {located}장</span></div>
            {gap && <LocationGap row roll={roll} count={count} onSaved={(p) => onRoll({ ...roll, ...p })} />}
          </div>
          {gap && <p className="footnote warn">{gapText(gap)}</p>}
        </div>
      )}
      {outOfRange && <div className="section"><div className="group"><div className="row static" style={{ fontSize: 13, color: 'var(--warn)' }}>'{outOfRange.name}'는 {outOfRange.startFrame}번부터로 기록했는데 스캔은 {count}장이에요.</div></div></div>}
      <div className="section" style={{ marginTop: 35 }}>
        <button className="btn primary block save" onClick={() => onSave(offset, reversed)}>롤 보관함에 {count}장 저장</button>
        <p className="footnote">날짜·장소·카메라를 사진에 넣어 촬영 순서대로 저장돼요.</p>
      </div>
    </>
  )
}

function ExposureMap({ roll, count, offset, onOffset }: { roll: Roll; count: number; offset: number; onOffset: (n: number) => void }) {
  const matched = meterShotsInScan(roll.meterShots, count, offset)
  const recorded = roll.meterShots?.length ?? 0
  if (!recorded) return null
  const nudge = (d: number) => onOffset(Math.min(meterAlignLimit, Math.max(-meterAlignLimit, offset + d)))
  return (
    <div className="section">
      <h2>노출</h2>
      <div className="group">
        {features.frameShift ? <StepRow label="번호 맞추기" value={offset > 0 ? `+${offset}` : String(offset)} lowDone={offset <= -meterAlignLimit} highDone={offset >= meterAlignLimit} onStep={nudge} /> : null}
        {matched.map((s) => (
          <div key={s.pos} className="row static">
            <span className="grow">
              {s.pos + offset}번 사진
              <div className="sub">상세 기록 {meterFrameTitle(s.pos, !!roll.meterPrewind)}</div>
            </span>
            <span className="value">{exposureText(s)}</span>
          </div>
        ))}
      </div>
      <p className="footnote">{features.frameShift ? `${meterAlignText(offset)} 현상소 번호가 다르면 한 칸씩 옮기세요. 기록 없는 칸은 비워요.` : '같은 번호의 사진에 붙어요. 기록 없는 칸은 비워요.'}</p>
      {recorded > matched.length ? (
        <p className="footnote warn">기록 {recorded}장 중 {recorded - matched.length}장은 이 맞춤에서는 사진 밖에 있어요.</p>
      ) : null}
    </div>
  )
}

/** 미리 기록하지 않은 롤을 즉석에서 */
function QuickRoll({ hints, onClose, onCreate }: { hints?: NameHints; onClose: () => void; onCreate: (r: Roll) => void }) {
  const cameras = useLiveQuery(() => db.cameras.orderBy('sortOrder').filter((c) => !c.deletedAt).toArray(), []) ?? []
  const [cameraId, setCameraId] = useState('')
  // 파일 이름에 날짜·필름이 있으면 미리 넣는다
  const [filmId, setFilmId] = useState(hints?.filmId ?? allFilms()[0].id)
  const [date, setDate] = useState(hints?.date ?? Date.now())
  const [place, setPlace] = useState('')
  const [lab, setLab] = useState('')
  const create = async () => {
    rememberLab(lab)
    const camera = cameras.find((c) => c.id === cameraId)
    const r: Roll = {
      id: uid(), cameraId: camera?.id, cameraBrand: camera?.brand, cameraModel: camera?.model, cameraFormat: camera?.format, cameraFixedLens: camera?.fixedLens,
      filmId, status: 'atLab', loadedAt: date,
      days: [{ id: uid(), startedAt: date, startFrame: 1 }],
      locations: place.trim() ? [{ id: uid(), startFrame: 1, name: place.trim() }] : [],
      lab: lab.trim() || undefined, favorite: false, isArchive: false,
    }
    await db.rolls.add(r)
    onCreate(r)
  }
  return (
    <Sheet title="새 롤" onClose={onClose} right={<button className="btn ghost" onClick={create}><b>다음</b></button>}>
      <div className="section"><div className="group">
        <div className="field"><label htmlFor="q-cam">카메라</label>
          <select id="q-cam" className="input" value={cameraId} onChange={(e) => setCameraId(e.target.value)}>
            <option value="">알 수 없음</option>
            {cameras.map((c) => <option key={c.id} value={c.id}>{c.brand} {c.model}</option>)}
          </select></div>
        <div className="field"><label htmlFor="q-film">필름</label>
          <select id="q-film" className="input" value={filmId} onChange={(e) => setFilmId(e.target.value)}>
            {allFilms().map((f) => <option key={f.id} value={f.id}>{filmDisplayName(f)}</option>)}
          </select></div>
        <div className="field"><label htmlFor="q-date">촬영일</label>
          <input id="q-date" type="date" className="input" value={toInputDate(date)}
            onChange={(e) => e.target.value && setDate(new Date(`${e.target.value}T12:00:00`).getTime())} /></div>
        <div className="field"><label htmlFor="q-place">장소 (선택)</label>
          <input id="q-place" className="input" value={place} onChange={(e) => setPlace(e.target.value)} /></div>
        <LabField id="q-lab" value={lab} onChange={setLab} />
      </div></div>
    </Sheet>
  )
}

/** 가져올 사진 전체를 번호와 함께 훑어본다. 누르면 크게. */
export function ScanStrip({ files }: { files: { name: string; data: Uint8Array; type: string }[] }) {
  const urls = useMemo(() => files.map((f) => (/^(jpe?g|png|webp|heic|heif)$/.test(f.type) ? URL.createObjectURL(new Blob([f.data as BlobPart], { type: f.type === 'png' ? 'image/png' : 'image/jpeg' })) : '')), [files])
  useEffect(() => () => urls.forEach((u) => u && URL.revokeObjectURL(u)), [urls])
  const [open, setOpen] = useState<number | null>(null)
  return (
    <>
      <div className="scan-strip">
        {urls.map((u, i) => (
          <button key={i} onClick={() => setOpen(i)} style={{ flex: '0 0 auto', border: 0, padding: 0, background: 'none', display: 'grid', gap: 3, justifyItems: 'center', color: 'var(--muted)', fontSize: 11 }}>
            {u ? <img src={u} alt="" loading="lazy" style={{ width: 96, height: 66, objectFit: 'cover', borderRadius: 6 }} />
              : <span style={{ width: 96, height: 66, display: 'grid', placeItems: 'center', background: '#000', borderRadius: 6 }}>{files[i].type.toUpperCase()}</span>}
            <span>{i + 1}</span>
          </button>
        ))}
      </div>
      {open !== null && createPortal(
        <div className="fullscreen dark" role="dialog" aria-label="사진 미리보기" onClick={() => setOpen(null)}>
          <div className="fs-bar">
            <button className="btn ghost" onClick={() => setOpen(null)}>닫기</button>
            <h2>{open + 1} / {urls.length}</h2>
            <span />
          </div>
          <div style={{ display: 'grid', placeItems: 'center', minHeight: 0, position: 'relative' }} onClick={(e) => e.stopPropagation()}>
            {urls[open] ? <img src={urls[open]} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} /> : <span>미리 볼 수 없는 형식이에요</span>}
            <button className="btn ghost icon-btn" aria-label="이전" disabled={open === 0} onClick={() => setOpen(open - 1)}
              style={{ position: 'absolute', left: 8, top: '50%', color: '#fff', background: 'rgb(0 0 0 / 0.4)' }}>‹</button>
            <button className="btn ghost icon-btn" aria-label="다음" disabled={open === urls.length - 1} onClick={() => setOpen(open + 1)}
              style={{ position: 'absolute', right: 8, top: '50%', color: '#fff', background: 'rgb(0 0 0 / 0.4)' }}>›</button>
          </div>
          <div />
        </div>,
        document.body,
      )}
    </>
  )
}
