import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, kept } from '../db'
import type { Roll } from '../core/types'
import { uid } from '../core/types'
import { filmById } from '../core/films'
import { filmShots, hasExpiredLot, lotShots, lotToUse, stockCount } from '../core/filmStock'
import { CameraEdit } from './CameraEdit'
import { ShotsField } from './Editors'
import { CustomFilmEdit } from './CustomFilmEdit'
import { lensesFor } from '../core/lenses'
import { CameraCover, Confirm, Icon, Sheet, toInputDate, StepRow, rollFilmName } from '../ui/common'
import { currentPlace, locationAvailable, weatherAt } from '../platform'
import { FilmPicker } from '../ui/FilmPicker'

export function LoadFilm({ initialCameraId, onClose }: { initialCameraId?: string; onClose: (loaded?: Roll) => void }) {
  const cameras = useLiveQuery(() => db.cameras.orderBy('sortOrder').filter((c) => !c.deletedAt && !c.soldAt && !c.digital).toArray(), [])
  const rollsLoaded = useLiveQuery(() => db.rolls.orderBy('loadedAt').reverse().toArray(), [])
  const rolls = rollsLoaded ?? []
  const allLenses = useLiveQuery(() => db.lenses.toArray(), []) ?? []
  const [cameraId, setCameraId] = useState(initialCameraId)
  const [filmId, setFilmId] = useState<string>()
  const [lensId, setLensId] = useState('')
  const [newLens, setNewLens] = useState('')
  const [newLensBrand, setNewLensBrand] = useState('')
  const [push, setPush] = useState(0)
  const [today, setToday] = useState(true)
  const [startDay, setStartDay] = useState(toInputDate(Date.now()))
  const isToday = startDay === toInputDate(Date.now())
  // 내가 만든 필름 (바뀌면 다시 그리도록)
  const customRows = useLiveQuery(() => db.customFilms.toArray(), []) ?? []
  const [customEdit, setCustomEdit] = useState<string | 'new' | null>(null)

  // 최근에 쓴 카메라 순서 (쓴 적 없으면 장비 순서), 지금 필름이 들어 있는 카메라는 맨 오른쪽 (아이폰·갤럭시와 같음)
  const isLoaded = (id: string) => rolls.some((r) => r.cameraId === id && r.status === 'loaded' && !r.deletedAt)
  const pickOrder = useMemo(() => {
    const recent = (id: string) => { const i = rolls.findIndex((r) => r.cameraId === id && !r.deletedAt); return i < 0 ? Infinity : i }
    const list = (cameras ?? []).map((c, i) => ({ c, i })).sort((a, b) => recent(a.c.id) - recent(b.c.id) || a.i - b.i).map((x) => x.c)
    return [...list.filter((c) => !isLoaded(c.id)), ...list.filter((c) => isLoaded(c.id))]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameras, rollsLoaded, initialCameraId])

  // 롤 기록까지 읽은 뒤에 기본 카메라를 고른다 (먼저 고르면 이미 장착된 카메라가 잡힌다)
  useEffect(() => {
    if (cameraId || !cameras?.length || !rollsLoaded) return
    setCameraId(pickOrder[0].id)
  }, [cameras, rollsLoaded, cameraId, pickOrder])

  const camera = cameras?.find((c) => c.id === cameraId)

  // 렌즈 교환식이면 그 카메라에 지난번 끼웠던 렌즈를 미리 고른다
  useEffect(() => {
    if (!camera?.mount || !rollsLoaded) return
    const last = rollsLoaded.find((r) => r.cameraId === camera.id && (r.lensChanges?.length || r.lensId))
    const lastLens = last ? ([...(last.lensChanges ?? [])].sort((a, b) => b.startFrame - a.startFrame)[0]?.lensId ?? last.lensId) : undefined
    setLensId(lastLens && allLenses.some((l) => l.id === lastLens) ? lastLens : '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera?.id, !!rollsLoaded, allLenses.length])
  const loaded = rolls.find((r) => kept(r) && r.cameraId === cameraId && r.status === 'loaded')
  const mountLenses = camera?.mount ? allLenses.filter((l) => l.mount.toLowerCase() === camera.mount!.toLowerCase()) : []
  const film = filmById(filmId)
  // 재고에 유통기한이 지난 이 필름이 있으면 장착 전에 한 번 묻는다 (아이폰과 같게)
  const lots = useLiveQuery(() => db.filmLots.toArray(), []) ?? []
  const expired = !!film && hasExpiredLot(lots, film.id)
  const stock = film ? stockCount(lots, film.id) : 0
  // 장수: 뺄 재고에 적힌 장수가 먼저, 없으면 규격 기본값. 직접 고르면 그 값
  const [shotsPick, setShotsPick] = useState<number>()
  const camFormat = camera?.format ?? '135'
  const useLot = film ? lotToUse(lots, film.id, camFormat) : undefined
  const shots = shotsPick ?? (useLot ? lotShots(useLot, camFormat) : filmShots(film?.id, camFormat))
  useEffect(() => setShotsPick(undefined), [filmId, camFormat])
  const [confirmExpired, setConfirmExpired] = useState(false)
  const [addingCamera, setAddingCamera] = useState(false)

  // 렌즈 교환식 카메라는 렌즈를 골라야 장착할 수 있다
  const lensReady = !camera?.mount || (lensId === '__new' ? !!newLens.trim() : !!lensId)
  const shotISO = film && push !== 0 ? Math.round(film.iso * 2 ** push) : undefined

  // '장착'을 빠르게 여러 번 눌러도 롤은 하나만 만든다
  const loading = useRef(false)
  const load = async () => {
    if (!camera || !film || loading.current) return
    loading.current = true
    try { await doLoad() } catch (e) { loading.current = false; throw e } // 실패하면 다시 누를 수 있게
  }
  const doLoad = async () => {
    if (!camera || !film) return
    let lens = mountLenses.find((l) => l.id === lensId)
    if (!lens && newLens.trim() && camera.mount) {
      lens = { id: uid(), brand: newLensBrand.trim() || camera.brand, model: newLens.trim(), mount: camera.mount, createdAt: Date.now() }
      await db.lenses.add(lens)
    }
    if (loaded) await db.rolls.update(loaded.id, { status: 'finished', finishedAt: Date.now() })
    const now = Date.now()
    const start = isToday ? now : new Date(`${startDay}T12:00:00`).getTime()
    const roll: Roll = {
      id: uid(), cameraId: camera.id, cameraBrand: camera.brand, cameraModel: camera.model, cameraFormat: camera.format, cameraFixedLens: camera.fixedLens,
      lensId: lens?.id, filmId: film.id, shotISO, status: 'loaded', loadedAt: today ? start : now,
      days: today ? [{ id: uid(), startedAt: start, startFrame: 1 }] : [], locations: [], favorite: false, isArchive: false,
    }
    if (shots) roll.exposures = shots
    await db.rolls.add(roll)
    // 재고가 있으면 1롤 뺀다
    const lot = lotToUse(lots, film.id, camera.format, shots)
    if (lot) {
      await db.filmLots.update(lot.id, { count: lot.count - 1 })
      // 빈티지 필름: 그 재고의 유통기한을 롤에 남긴다
      if (lot.expiresAt) await db.rolls.update(roll.id, { filmExpiresAt: lot.expiresAt })
    }
    onClose(roll)
    // 위치는 창을 닫은 뒤 채운다
    if (today && isToday && locationAvailable()) {
      const place = await currentPlace()
      if (place) await db.rolls.update(roll.id, { locations: [{ id: uid(), startFrame: 1, name: place.name, point: place.point, weather: weatherAt(place.point) }] })
    }
  }

  return (
    <Sheet title="필름 장착하기" onClose={() => onClose()}
      right={<button className="btn ghost" disabled={!camera || !film || !lensReady} onClick={() => expired ? setConfirmExpired(true) : load()}><b>장착</b></button>}>
      <div className="section">
        <h2>카메라</h2>
        {cameras?.length === 0 && <div className="group"><button className="row accent" onClick={() => setAddingCamera(true)}><Icon name="plus" /> <span className="grow">카메라 추가</span></button></div>}
        {!!cameras?.length && <div className="group"><div className="chips camera-strip">
          {pickOrder.map((c) => {
            return (
              <button key={c.id} className={`camera-pick ${c.id === cameraId ? 'on' : ''}`} onClick={() => { setCameraId(c.id); setLensId('') }}>
                <CameraCover camera={c} height={56} />
                <span className="truncate" style={{ maxWidth: '100%' }}>{c.brand} {c.model}</span>
              </button>
            )
          })}
        </div>{loaded && <div className="row static inline-note"><Icon name="info" size={18} /> <span className="grow">지금 장착된 {rollFilmName(loaded)}은(는) 촬영을 끝낸 롤로 옮겨져요.</span></div>}</div>}
      </div>

      {camera?.mount && (
        <div className="section">
          <h2>렌즈 · {camera.mount}</h2>
          <div className="group">
            <div className="field">
              <label htmlFor="lf-lens">렌즈</label>
              <select id="lf-lens" className="input" value={lensId === '__new' ? '' : lensId} onChange={(e) => setLensId(e.target.value)}>
                <option value="" disabled>렌즈 고르기</option>
                {mountLenses.map((l) => <option key={l.id} value={l.id}>{l.brand} {l.model}</option>)}
              </select>
            </div>
            {lensId !== '__new' && <button type="button" className="row accent" onClick={() => setLensId('__new')}><Icon name="plus" /> <span className="grow">새 렌즈 추가</span></button>}
            {lensId === '__new' && (
              <>
                <div className="field">
                  <label htmlFor="lf-newbrand">제조사</label>
                  <input id="lf-newbrand" className="input" value={newLensBrand} onChange={(e) => setNewLensBrand(e.target.value)} autoComplete="off" />
                </div>
                <div className="field">
                  <label htmlFor="lf-newlens">렌즈</label>
                  <input id="lf-newlens" className="input" value={newLens} onChange={(e) => setNewLens(e.target.value)} autoComplete="off" />
                </div>
                <div className="suggest">
                  {lensesFor(camera.mount, newLens).slice(0, 8).map((l) => (
                    <button key={l} className="chip" onClick={() => setNewLens(l)}>{l}</button>
                  ))}
                </div>
              </>
            )}
          </div>
          {!lensReady && <p className="footnote warn">끼운 렌즈를 골라 주세요. 중간에 바꿔 끼우면 롤 화면에서 기록할 수 있어요.</p>}
        </div>
      )}

      <FilmPicker format={camera?.format ?? '135'} filmId={filmId} onPick={setFilmId}
        onAddCustom={() => setCustomEdit('new')} onEditCustom={(id) => setCustomEdit(id)}
        footer={stock > 0 && <p className="footnote">재고 {stock}롤 · 장착하면 1롤 빼요</p>} />

      {/* 필름을 고르기 전에도 보인다 (감도는 '선택 안 됨') */}
      {(
        <div className="section">
          <div className="group">
            <ShotsField format={camFormat} value={shots} onChange={setShotsPick} />
            <StepRow label="감도" value={film ? `ISO ${shotISO ?? film.iso}${push !== 0 ? ` (${push > 0 ? '+' : ''}${push} 스톱)` : ''}` : '선택 안 됨'} disabled={!film} lowDone={push <= -2} highDone={push >= 3} onStep={(d) => setPush(Math.min(3, Math.max(-2, push + d)))} />
            <label className="toggle">
              <span>오늘을 촬영일로 설정하기</span>
              <input type="checkbox" className="switch" checked={today} onChange={(e) => setToday(e.target.checked)} />
            </label>
            {today && (
              <div className="field">
                <label htmlFor="start-day">날짜</label>
                <input id="start-day" type="date" className="input" max={toInputDate(Date.now())} value={startDay}
                  onChange={(e) => setStartDay(e.target.value || toInputDate(Date.now()))} />
              </div>
            )}
          </div>
          {today && isToday && <p className="footnote">{locationAvailable() ? '지금 시각과 현재 위치를 첫 촬영일로 기록해요.' : '지금 시각을 첫 촬영일로 기록해요. 장소는 롤 화면에서 넣을 수 있어요.'}</p>}
        </div>
      )}
      {addingCamera && <CameraEdit onClose={() => setAddingCamera(false)} />}
      {confirmExpired && <Confirm message="유통기한이 지난 필름이에요." action="그래도 장착" safe onCancel={() => setConfirmExpired(false)} onConfirm={() => { setConfirmExpired(false); void load() }} />}
      {customEdit && (
        <CustomFilmEdit row={customEdit === 'new' ? undefined : customRows.find((r) => r.id === customEdit)}
          onClose={(saved) => { setCustomEdit(null); if (saved !== undefined) setFilmId(saved || undefined) }} />
      )}
    </Sheet>
  )
}
