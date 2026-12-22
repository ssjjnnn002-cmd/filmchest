import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, deleteRoll } from '../db'
import { useNav } from '../App'
import { cameraAt, cameraHistoryText, expiredSince, expiryLine, isSelfDev, rollShots, weatherText, type Camera, type FilmFormat, type LocationSegment, type MeterShot, type Roll, type ShootingDay } from '../core/types'
import { exposureText, meterFrameTitle, meterProgress, meterShotsByOrder, shotRowMeta } from '../core/meter'
import { ManualRecord, RollShotEdit } from './ManualRecord'
import { features } from '../core/features'
import { RollGalleryButton } from '../ui/GallerySave'
import { CameraCover, Canister, cameraName, Confirm, Sheet, toInputDate, GlassGroup, Icon, PageHeader, StatusBadge, bytesText, dateRangeText, fmtDay, fmtDayTime, resolutionText, rollCameraFormat, rollFilm, rollFilmName, rollName, rollTitle, sortedLocations } from '../ui/common'
import { DayEdit, LabDropOff, LabField, LensChangeEdit, LocationGap, PlaceEdit, rememberLab, ShotsField } from './Editors'
import { RollProjects } from './Projects'
import { CustomFilmEdit } from './CustomFilmEdit'
import { FilmPicker } from '../ui/FilmPicker'
import { filmById } from '../core/films'
import { PressMenu } from '../ui/PressMenu'
import { SwipeRow } from '../ui/SwipeRow'
import { TagField } from '../ui/gearExtras'
import { FramePrint } from './FramePrint'
import { ContactSheetView, FilmStrip, FrameViewer, InlineContactSheet, SheetViewBar } from './RollViewers'
import { getPref, setPref } from '../platform'
import { ScanButton } from './Pending'
import { driveConnected, hasDriveToken, syncPhotosToDrive } from '../core/drive'
import { refreshRollPhotoMeta, reverseRollFrames } from '../core/importer'
import { resolvedDays, span } from '../core/rangeEdit'
import { orderedDays } from '../core/timeline'

export function RollDetail({ id }: { id: string }) {
  const nav = useNav()
  const roll = useLiveQuery(() => db.rolls.get(id), [id])
  usePhotoMetaSync(roll, nav.toast)
  const frames = useLiveQuery(() => db.frames.where('rollId').equals(id).sortBy('index'), [id]) ?? []
  const camera = useLiveQuery(() => (roll?.cameraId ? db.cameras.get(roll.cameraId) : undefined), [roll?.cameraId])
  const lens = useLiveQuery(() => (roll?.lensId ? db.lenses.get(roll.lensId) : undefined), [roll?.lensId])
  const allLenses = useLiveQuery(() => db.lenses.toArray(), []) ?? []
  const lensName = (id?: string) => { const l = allLenses.find((x) => x.id === id); return l ? `${l.brand} ${l.model}` : '렌즈 모름' }
  const [lensEdit, setLensEdit] = useState<'first' | 'new' | { id: string; startFrame: number; lensId: string } | null>(null)
  const [day, setDay] = useState<ShootingDay | 'new' | null>(null)
  const [place, setPlace] = useState<LocationSegment | 'new' | null>(null)
  const [dropOff, setDropOff] = useState(false)
  const [titleEdit, setTitleEdit] = useState<string>()
  const [viewing, setViewing] = useState<number | null>(null)
  const [sheet, setSheet] = useState(false)
  // 사진 보기 방식: 필름 스트립(기본) / 밀착 인화지 (아이폰 rollViewSheet)
  const [sheetMode, setSheetMode] = useState(getPref<string>('rollViewSheet', '0') === '1')
  const setSheetModePref = (v: boolean) => { setSheetMode(v); setPref('rollViewSheet', v ? '1' : '0') }
  const [sheetLoupe, setSheetLoupe] = useState(false)
  const [framePrint, setFramePrint] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [recording, setRecording] = useState(false)
  const [moreMenu, setMoreMenu] = useState(false)
  const [pickCamera, setPickCamera] = useState(false)
  const [reverting, setReverting] = useState(false)
  const [pickFilm, setPickFilm] = useState(false)
  const [askFilm, setAskFilm] = useState(false)
  const [shotEdit, setShotEdit] = useState<number>()
  const [allShots, setAllShots] = useState(false)
  const [labEdit, setLabEdit] = useState(false)
  const [expiryEdit, setExpiryEdit] = useState(false)
  const [shotsEdit, setShotsEdit] = useState(false)
  const [confirmReverse, setConfirmReverse] = useState(false)

  if (!roll) return null
  // 컷 기록: 촬영 중이거나 상세 기록을 남긴 롤
  const showShots = roll.status === 'loaded' || (roll.meterShots?.length ?? 0) > 0
  // 상세 기록이 있으면 컷마다 시간·장소가 있어 촬영일·장소 칸은 따로 두지 않는다
  const noShots = !(roll.meterShots?.length)
  const locs = sortedLocations(roll)
  // 컷 수: 스캔 장 수, 없으면 필름 규격 (범위 표시에)
  const total = roll.frameCount ?? rollShots(roll, rollCameraFormat(camera, roll))
  const days = resolvedDays(roll.days, total)
  const dayRange = (d: ShootingDay) => {
    const i = days.findIndex((x) => x.id === d.id)
    if (i < 0) return ''
    const [a, b] = span(days[i].startFrame ?? 1, days[i + 1]?.startFrame, total)
    const text = a === b ? `${a}번` : `${a}–${b}번`
    return d.startFrame === undefined && i > 0 ? `약 ${text}` : text
  }
  const rangeOf = (i: number) => {
    const s = locs[i].startFrame
    const end = i + 1 < locs.length ? locs[i + 1].startFrame - 1 : total
    if (end && end > s) return `${s}–${end}번`
    if (end === s) return `${s}번`
    return `${s}번부터`
  }

  return (
    <>
      <PageHeader title={rollName(roll)} onBack={nav.pop}
        actions={
          <GlassGroup>
            <button aria-label={roll.favorite ? '즐겨찾기 해제' : '즐겨찾기'} style={{ color: roll.favorite ? '#f5b700' : 'var(--ink)' }}
              onClick={() => db.rolls.update(id, { favorite: !roll.favorite })}>
              <svg width="23" height="23" viewBox="0 0 24 24" fill={roll.favorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
              </svg>
            </button>
            <div style={{ position: 'relative' }}>
              <button aria-label="더 보기" onClick={() => setMoreMenu(!moreMenu)}><Icon name="more" /></button>
              {moreMenu && (
                <div className="menu">
                  <button className="row" onClick={() => { setMoreMenu(false); setPickCamera(true) }}><MenuIcon name="camera" />카메라 바꾸기</button>
                  <button className="row" onClick={() => { setMoreMenu(false); if (roll.status === 'loaded' && roll.cameraId) setAskFilm(true); else setPickFilm(true) }}><MenuIcon name="film" />필름 바꾸기</button>
                  <button className="row" onClick={() => { setMoreMenu(false); setLabEdit(true) }}><MenuIcon name="building" />현상 수정</button>
                  <button className="row" onClick={() => { setMoreMenu(false); setShotsEdit(true) }}><MenuIcon name="film" />필름 장수</button>
                  <button className="row" onClick={() => { setMoreMenu(false); setExpiryEdit(true) }}><MenuIcon name="calendar" />필름 유통기한</button>
                  {(roll.frameCount ?? 0) > 1 && <button className="row" onClick={() => { setMoreMenu(false); setConfirmReverse(true) }}><MenuIcon name="sort" />컷 순서 뒤집기</button>}
                  <button className="row danger" onClick={() => { setMoreMenu(false); setConfirm(true) }}><MenuIcon name="trash" />롤 삭제</button>
                </div>
              )}
            </div>
          </GlassGroup>
        } />

      {/* 맨 위 큰 제목 바로 아래: 제목 편집 (비우면 필름 이름) */}
      <button className="title-edit" onClick={() => setTitleEdit(roll.title ?? '')}><Icon name="pencil" size={15} />제목 편집</button>

      <div className="roll-head" style={{ display: 'flex', gap: 16, alignItems: 'center', margin: '0 16px 16px' }}>
        <Canister film={rollFilm(roll)} format={rollCameraFormat(camera, roll)} size={94} />
        <div style={{ display: 'grid', gap: 3, minWidth: 0, justifyItems: 'start' }}>
          <StatusBadge status={roll.status} lab={roll.lab} />
          <h2 style={{ fontSize: 20, fontWeight: 700 }}>{rollFilmName(roll)}{roll.shotISO ? ` @ ISO ${roll.shotISO}` : ''}</h2>
          <span style={{ fontSize: 15 }}>{cameraName(camera, roll)}</span>
          {cameraHistoryText(roll) && <span className="sub">{cameraHistoryText(roll)}</span>}
          {(lens || camera?.fixedLens || roll.cameraFixedLens) && (
            <span className="sub">
              {lens ? `${lens.brand} ${lens.model}` : camera?.fixedLens || roll.cameraFixedLens}
            </span>
          )}
          {!!roll.exposures && <span className="sub">{roll.exposures}장 필름</span>}
          <span className="sub">{dateRangeText(roll)}</span>
          {/* 빈티지 필름: 유통기한이 얼마나 지났는지 */}
          {roll.filmExpiresAt && (
            <button className="link-btn" style={{ color: expiredSince(roll.filmExpiresAt) ? 'var(--warn)' : 'var(--muted)', fontWeight: 600, fontSize: 13 }}
              onClick={() => setExpiryEdit(true)}>{expiryLine(roll.filmExpiresAt)}</button>
          )}
        </div>
      </div>

      {/* 다음에 할 일을 맨 위에: 상세 기록 / 현상소 고르기 / 스캔 불러오기 (아이폰과 같음) */}
      {roll.status === 'loaded' && <button className="btn primary block next" style={{ margin: '4px 0 8px' }} onClick={() => setRecording(true)}>상세 기록</button>}
      {roll.status === 'finished' && <div className="section"><button className="btn primary block next" onClick={() => setDropOff(true)}>현상 방법 고르기</button><p className="footnote">고르면 현상 단계로 넘어가요.</p></div>}
      {roll.status === 'atLab' && <div className="section"><ScanButton rollId={id} /><p className="footnote">{isSelfDev(roll) ? '스캔한 사진이나 zip을 골라요.' : '현상소에서 받은 zip이나 사진을 골라요.'}</p></div>}

      {roll.status === 'imported' && frames.length > 0 && (
        <div className="section">
          <SheetViewBar sheetMode={sheetMode} onMode={setSheetModePref} loupe={sheetLoupe} onLoupe={setSheetLoupe} />
          {sheetMode ? <InlineContactSheet roll={roll} frames={frames} loupe={sheetLoupe} />
            : <div className="bleed"><FilmStrip roll={roll} frames={frames} onSelect={setViewing} /></div>}
          <div style={{ display: 'grid', gap: 10 }}>
            <button className="btn soft" onClick={() => setSheet(true)}><Icon name="download" size={18} /> 밀착 인화지 내보내기</button>
            {features.framePrint && <button className="btn soft" onClick={() => setFramePrint(true)}><Icon name="photos" size={18} /> 프레임 만들기</button>}
            <RollGalleryButton rollId={roll.id} title={rollTitle(roll, camera)} onToast={nav.toast} className="btn primary block" />
            <LocationGap roll={roll} count={frames.length} />
          </div>
          <p className="footnote">공유 창에서 이미지 저장을 고르면 사진 앱 최근 항목에 들어가요.</p>
        </div>
      )}

      {showShots && <ShotsSection roll={roll} format={rollCameraFormat(camera, roll)} onEdit={setShotEdit} onAll={() => setAllShots(true)} />}

      {noShots && <div className="section">
        <h2>촬영일</h2>
        <div className="group">
          {orderedDays(roll.days).map((d) => (
            // 밀면 삭제, 길게 누르면 수정·삭제 (아이폰과 같음)
            <SwipeRow key={d.id} onDelete={() => void db.rolls.update(id, { days: roll.days.filter((x) => x.id !== d.id) })}>
              <PressMenu items={[{ label: '수정', icon: 'pencil', onPress: () => setDay(d) }, { label: '삭제', icon: 'trash', danger: true, onPress: () => void db.rolls.update(id, { days: roll.days.filter((x) => x.id !== d.id) }) }]}>
                <button className="row" onClick={() => setDay(d)}>
                  <span className="grow">{fmtDayTime(d.startedAt)}</span>
                  <span className="value">{dayRange(d)}</span>
                </button>
              </PressMenu>
            </SwipeRow>
          ))}
          {roll.isArchive && roll.days.length === 0 && <div className="row static sub">알 수 없음 (원본 날짜 유지)</div>}
          <button className="row accent" onClick={() => setDay('new')}><Icon name="plus" /> 촬영일 추가</button>
        </div>
        {roll.days.length > 0 && <p className="footnote">눌러서 수정하거나 삭제할 수 있어요.</p>}
      </div>}

      {camera?.mount && (
        <div className="section">
          <h2>렌즈</h2>
          <div className="group">
            <button className="row" onClick={() => setLensEdit('first')}>
              <span className="grow">{roll.lensId ? lensName(roll.lensId) : '렌즈 고르기'}</span>
              <span className="value">1번부터</span>
            </button>
            {[...(roll.lensChanges ?? [])].sort((a, b) => a.startFrame - b.startFrame).map((c) => (
              <SwipeRow key={c.id} onDelete={() => void db.rolls.update(id, { lensChanges: (roll.lensChanges ?? []).filter((x) => x.id !== c.id) })}>
                <button className="row" onClick={() => setLensEdit(c)}>
                  <span className="grow">{lensName(c.lensId)}</span>
                  <span className="value">{c.startFrame}번부터</span>
                </button>
              </SwipeRow>
            ))}
            <button className="row accent" onClick={() => setLensEdit('new')}><Icon name="plus" /> 렌즈 바꿔 낌</button>
          </div>
          <p className="footnote">중간에 렌즈를 바꿨다면 몇 번 컷부터인지 남겨 두세요. 사진마다 그때 렌즈가 기록돼요.</p>
        </div>
      )}

      {noShots && <div className="section">
        <h2>장소</h2>
        <div className="group">
          {locs.map((l, i) => (
            <SwipeRow key={l.id} onDelete={() => void db.rolls.update(id, { locations: roll.locations.filter((x) => x.id !== l.id) })}>
            <PressMenu items={[{ label: '수정', icon: 'pencil', onPress: () => setPlace(l) }, { label: '삭제', icon: 'trash', danger: true, onPress: () => void db.rolls.update(id, { locations: roll.locations.filter((x) => x.id !== l.id) }) }]}>
            <button className="row" onClick={() => setPlace(l)}>
              {/* 이름만 있고 좌표가 없으면 주황, 장소 미상은 회색 */}
              <span style={{ color: l.point ? 'var(--safelight)' : l.name ? 'var(--warn)' : 'var(--muted)' }}><Icon name="pin" /></span>
              <span className="grow">
                {l.name || '장소 미상'}
                {l.memo && <div className="sub">{l.memo}</div>}
                {l.weather && <div className="sub">{weatherText(l.weather)}</div>}
                {!l.point && l.name && <div className="sub" style={{ color: 'var(--warn)' }}>좌표 없음</div>}
              </span>
              <span className="value">{rangeOf(i)}</span>
            </button>
            </PressMenu>
            </SwipeRow>
          ))}
          <button className="row accent" onClick={() => setPlace('new')}><Icon name="plus" /> 장소 추가</button>
        </div>
        {locs.some((l) => !l.point && l.name) && <p className="footnote warn">주황색 장소는 좌표가 없어 사진에 위치가 기록되지 않아요. 눌러서 좌표를 넣어 주세요.</p>}
      </div>}

      {(roll.status === 'atLab' || roll.status === 'imported' || roll.lab || roll.droppedAt || roll.scanner || resolutionText(roll.scanW, roll.scanH) || roll.frameCount || roll.importedAt) && (
        <div className="section">
          <h2>현상 · 스캔</h2>
          <div className="group">
            <button className="row" onClick={() => setLabEdit(true)}><span className="grow">현상</span><span className="value">{roll.lab || '없음'}</span><Icon name="chev" size={18} /></button>
            {roll.droppedAt && <Info label={isSelfDev(roll) ? '현상한 날' : '맡긴 날'} value={fmtDay(roll.droppedAt)} />}
            {roll.scanner && <Info label="스캐너" value={roll.scanner} />}
            {resolutionText(roll.scanW, roll.scanH) && <Info label="해상도" value={resolutionText(roll.scanW, roll.scanH)!} />}
            {roll.frameCount && <Info label="스캔" value={[`${roll.frameCount}장`, roll.scanFormat, bytesText(roll.scanBytes)].filter(Boolean).join(' · ')} />}
            {roll.importedAt && <Info label="불러온 날" value={fmtDay(roll.importedAt)} />}
          </div>
        </div>
      )}

      {/* 정리: 태그 · 프로젝트 · 메모 */}
      <TagField tags={roll.tags ?? []} setTags={(tags) => db.rolls.update(id, { tags })} />

      <RollProjects roll={roll} />

      <div className="section">
        <h2 className="section-title"><span>메모</span>
          <label className="inline-toggle">목록에서 표시하기
            <input type="checkbox" className="switch" checked={!!roll.noteInList} onChange={(e) => db.rolls.update(id, { noteInList: e.target.checked || undefined })} /></label>
        </h2>
        <div className="group"><div className="field">
          <textarea className="input" aria-label="메모" defaultValue={roll.note ?? ''}
            onBlur={(e) => db.rolls.update(id, { note: e.target.value.trim() || undefined })} />
        </div></div>
      </div>

      {(
        <div className="section">
        <div className="group">
          {roll.status === 'loaded' && <button className="row accent" onClick={() => setDropOff(true)}>촬영 끝내기</button>}
          {roll.status !== 'loaded' && <button className="row accent" onClick={() => setReverting(true)}><Icon name="undo" /> 촬영 중으로 되돌리기</button>}
          {roll.status === 'imported' && <ScanButton rollId={id} label="다시 불러오기" row />}
          {roll.status === 'imported' && <button className="row accent" onClick={() => { void syncPhotoMeta(id, nav.toast) }}>사진 날짜·위치 다시 맞추기</button>}
        </div>
      </div>
      )}

      {askFilm && (
        <Confirm message="이 필름을 다 찍고 바꾸는 건가요?" safe action="다 찍었어요 · 새 필름 장착" extra={{ label: '아직 찍는 중 · 필름 기록만 고치기', onPress: () => { setAskFilm(false); setPickFilm(true) } }}
          onCancel={() => setAskFilm(false)} onConfirm={() => { setAskFilm(false); nav.loadFilm(roll.cameraId) }} />
      )}
      {pickFilm && <RollFilmPick roll={roll} format={rollCameraFormat(camera, roll)} onClose={() => setPickFilm(false)} />}
      {reverting && <RollRevert roll={roll} onClose={() => setReverting(false)} />}
      {pickCamera && <RollCameraPick roll={roll} onClose={() => setPickCamera(false)} />}
      {recording && <ManualRecord roll={roll} onClose={() => setRecording(false)} />}
      {shotEdit !== undefined && <RollShotEdit roll={roll} pos={shotEdit} onClose={() => setShotEdit(undefined)} onToast={nav.toast} />}
      {allShots && (
        <Sheet title="컷 기록" onClose={() => setAllShots(false)} right={<button className="btn ghost" onClick={() => setAllShots(false)}><b>완료</b></button>}>
          <AllShots roll={roll} format={rollCameraFormat(camera, roll)} onEdit={(p) => { setAllShots(false); setShotEdit(p) }} />
        </Sheet>
      )}
      {day && <DayEdit roll={roll} day={day === 'new' ? undefined : day} onClose={() => setDay(null)} />}
      {place && <PlaceEdit roll={roll} segment={place === 'new' ? undefined : place} onClose={() => setPlace(null)} />}
      {titleEdit !== undefined && (
        <Sheet title="롤 제목" onClose={() => setTitleEdit(undefined)}
          right={<button className="btn ghost" onClick={async () => { await db.rolls.update(id, { title: titleEdit.trim() || undefined }); setTitleEdit(undefined) }}><b>저장</b></button>}>
          <div className="group">
            <div className="field">
              <input className="input" autoFocus value={titleEdit} placeholder={rollFilmName(roll)} maxLength={60}
                onChange={(e) => setTitleEdit(e.target.value)}
                onKeyDown={async (e) => { if (e.key === 'Enter') { await db.rolls.update(id, { title: titleEdit.trim() || undefined }); setTitleEdit(undefined) } }} />
            </div>
          </div>
          <p className="footnote">비워 두면 필름 이름으로 보여요.</p>
        </Sheet>
      )}
      {dropOff && <LabDropOff roll={roll} onClose={(ended) => { setDropOff(false); if (ended) nav.toPending(roll.id) }} />}
      {viewing !== null && <FrameViewer frames={frames} start={viewing} onClose={() => setViewing(null)} />}
      {framePrint && <FramePrint roll={roll} frames={frames} onClose={() => setFramePrint(false)} />}
      {sheet && <ContactSheetView roll={roll} frames={frames} onClose={() => setSheet(false)} />}
      {confirm && (
        <Confirm message="이 롤 기록을 삭제할까요? 24시간 안에는 설정에서 되돌릴 수 있어요. 사진 앱에 저장한 사진은 그대로 남아요." onCancel={() => setConfirm(false)}
          onConfirm={async () => { await deleteRoll(id); nav.setTab(nav.tab) }} />
      )}
      {labEdit && <LabEditSheet roll={roll} onClose={() => setLabEdit(false)} />}
      {shotsEdit && <ShotsEditSheet roll={roll} format={rollCameraFormat(camera, roll)} onClose={() => setShotsEdit(false)} />}
      {expiryEdit && <ExpiryEditSheet roll={roll} onClose={() => setExpiryEdit(false)} />}
      {confirmReverse && (
        <Confirm message="컷 순서를 거꾸로 바꿀까요? 마지막 컷이 1번이 돼요. 사진 속 날짜·컷 번호도 새 순서로 다시 써요." action="뒤집기" safe
          onCancel={() => setConfirmReverse(false)}
          onConfirm={async () => { setConfirmReverse(false); if (await reverseRollFrames(id)) { nav.toast('컷 순서를 뒤집었어요'); void syncPhotoMeta(id, nav.toast) } }} />
      )}
      {lensEdit && camera?.mount && (
        <LensChangeEdit roll={roll} mount={camera.mount} brand={camera.brand}
          change={lensEdit === 'new' ? undefined : lensEdit} onClose={() => setLensEdit(null)} />
      )}
    </>
  )
}

/** 현상소만 고친다. 사진 속 현상소 정보도 다시 쓴다 (usePhotoMetaSync) */
function LabEditSheet({ roll, onClose }: { roll: Roll; onClose: () => void }) {
  const [lab, setLab] = useState(roll.lab ?? '')
  const save = async () => {
    rememberLab(lab)
    await db.rolls.update(roll.id, { lab: lab.trim() || undefined })
    onClose()
  }
  return (
    <Sheet title="현상" onClose={onClose} right={<button className="btn ghost" onClick={save}><b>저장</b></button>}>
      <div className="section"><div className="group"><LabField id="lab-edit" value={lab} onChange={setLab} /></div>
        {roll.status === 'imported' && <p className="footnote">사진 속 현상 정보도 바꿔요.</p>}
      </div>
    </Sheet>
  )
}

/** 롤에 넣은 필름이 몇 장짜리인지 */
function ShotsEditSheet({ roll, format, onClose }: { roll: Roll; format: FilmFormat; onClose: () => void }) {
  const [shots, setShots] = useState(rollShots(roll, format))
  return (
    <Sheet title="필름 장수" onClose={onClose} right={<button className="btn ghost" disabled={!shots} onClick={async () => { await db.rolls.update(roll.id, { exposures: shots }); onClose() }}><b>저장</b></button>}>
      <div className="section"><div className="group"><ShotsField format={format} value={shots} onChange={setShots} /></div></div>
    </Sheet>
  )
}

/** 롤에 넣은 필름의 유통기한 (빈티지 필름이면 얼마나 지났는지 본다, 아이폰과 같음) */
function ExpiryEditSheet({ roll, onClose }: { roll: Roll; onClose: () => void }) {
  const [date, setDate] = useState(roll.filmExpiresAt ?? Date.now())
  const past = expiredSince(date)
  return (
    <Sheet title="필름 유통기한" onClose={onClose} right={<button className="btn ghost" onClick={async () => { await db.rolls.update(roll.id, { filmExpiresAt: date }); onClose() }}><b>저장</b></button>}>
      <div className="section"><div className="group">
        <div className="field"><label htmlFor="exp-date">유통기한</label>
          <input id="exp-date" type="date" className="input" value={toInputDate(date)} onChange={(e) => e.target.value && setDate(new Date(`${e.target.value}T12:00:00`).getTime())} /></div>
      </div>
        <p className="footnote">{past ? `장착할 때 ${past} 지난 필름이에요.` : '아직 기한이 남은 필름이에요.'}</p>
      </div>
      {roll.filmExpiresAt && <div className="group"><button className="row" style={{ color: '#c0392b' }} onClick={async () => { await db.rolls.update(roll.id, { filmExpiresAt: undefined }); onClose() }}>유통기한 지우기</button></div>}
    </Sheet>
  )
}

function Info({ label, value }: { label: string; value: string }) {
  return <div className="row static"><span className="grow">{label}</span><span className="value">{value}</span></div>
}

/** 롤에 기록한 필름을 다른 필름으로 고친다 (아이폰 RollFilmPicker와 같음) */
function RollFilmPick({ roll, format, onClose }: { roll: Roll; format: FilmFormat; onClose: () => void }) {
  const [filmId, setFilmId] = useState<string | undefined>(roll.filmId || undefined)
  const [custom, setCustom] = useState<string>()
  const customRows = useLiveQuery(() => db.customFilms.toArray(), []) ?? []
  const save = async () => {
    if (filmId && filmId !== roll.filmId) {
      // 증감 감도가 새 필름 감도와 같으면 따로 적지 않는다. 유통기한은 예전 필름 것이라 비운다
      await db.rolls.update(roll.id, { filmId, filmExpiresAt: undefined, ...(roll.shotISO === filmById(filmId)?.iso ? { shotISO: undefined } : {}) })
    }
    onClose()
  }
  return (
    <Sheet title="필름 바꾸기" onClose={onClose} right={<button className="btn ghost" disabled={!filmId} onClick={() => { void save() }}><b>저장</b></button>}>
      <FilmPicker format={format} filmId={filmId} onPick={(id) => setFilmId(id)} onAddCustom={() => setCustom('new')} onEditCustom={setCustom}
        footer={(roll.frameCount ?? 0) > 0 && <p className="footnote">저장한 사진의 필름 정보도 함께 바꿔요. 휴대폰 갤러리에 이미 저장한 사진은 '갤러리에 저장'을 다시 눌러 주세요.</p>} />
      {custom && <CustomFilmEdit row={custom === 'new' ? undefined : customRows.find((r) => r.id === custom)}
        onClose={(saved) => { setCustom(undefined); if (saved !== undefined) setFilmId(saved || undefined) }} />}
    </Sheet>
  )
}

/** 촬영 완료·현상 맡김·완료한 롤을 다시 촬영 중으로 (아이폰 RollRevertSheet와 같음).
 *  다른 카메라로 옮겨 이어 찍으면 몇 번 컷부터인지 남긴다 (A 카메라에서 찍다 빼서 B 카메라에 넣은 경우) */
function RollRevert({ roll, onClose }: { roll: Roll; onClose: () => void }) {
  const cameras = useLiveQuery(() => db.cameras.orderBy('sortOrder').filter((c) => !c.deletedAt).toArray(), []) ?? []
  const loaded = useLiveQuery(async () => (await db.rolls.where('status').equals('loaded').toArray()).filter((r) => !r.deletedAt && r.id !== roll.id), [roll.id]) ?? []
  const frameCount = useLiveQuery(() => db.frames.where('rollId').equals(roll.id).count(), [roll.id]) ?? 0
  const lens = useLiveQuery(() => (roll.lensId ? db.lenses.get(roll.lensId) : undefined), [roll.lensId])
  const next = Math.max(0, ...(roll.meterShots ?? []).map((s) => s.pos), frameCount, roll.frameCount ?? 0) + 1
  const [cameraId, setCameraId] = useState(roll.cameraId)
  const [start, setStart] = useState(next)
  useEffect(() => { setStart(next) }, [next])
  const moving = !!cameraId && cameraId !== roll.cameraId
  const revert = async () => {
    const c = cameras.find((x) => x.id === cameraId)
    const patch: Partial<Roll> = { status: 'loaded', finishedAt: undefined, droppedAt: undefined }
    if (c) {
      // 그 카메라에 다른 필름이 들어 있으면 그 롤은 촬영 완료로
      for (const other of loaded.filter((r) => r.cameraId === c.id)) await db.rolls.update(other.id, { status: 'finished', finishedAt: Date.now() })
      if (c.id !== roll.cameraId) {
        let changes = roll.cameraChanges ?? []
        if (start > 1) {
          const before = cameraAt(roll, start - 1)
          changes = [...changes.filter((x) => x.startFrame < start), {
            id: crypto.randomUUID(), startFrame: start, cameraId: c.id, cameraBrand: c.brand, cameraModel: c.model,
            fromCameraId: before.cameraId, fromCameraBrand: before.brand ?? '', fromCameraModel: before.model ?? '',
          }].sort((a, b) => a.startFrame - b.startFrame)
        } else changes = []
        // 렌즈가 안 맞으면 이 카메라로 찍는 컷부터 렌즈 기록을 비운다
        const fits = !c.fixedLens && !!lens && (lens.mount ?? '').toLowerCase() === (c.mount ?? '').toLowerCase()
        Object.assign(patch, {
          cameraId: c.id, cameraBrand: c.brand, cameraModel: c.model, cameraFormat: c.format, cameraFixedLens: c.fixedLens, cameraChanges: changes,
          ...(fits ? {} : { lensChanges: (roll.lensChanges ?? []).filter((x) => x.startFrame < start), ...(start <= 1 ? { lensId: undefined } : {}) }),
        })
      }
    }
    await db.rolls.update(roll.id, patch)
    onClose()
  }
  return (
    <Sheet title="촬영 중으로 되돌리기" onClose={onClose} right={<button className="btn ghost" onClick={() => { void revert() }}><b>되돌리기</b></button>}>
      <div className="section">
        <h2>이어서 찍을 카메라</h2>
        <div className="group">
          {cameras.map((c) => {
            const other = loaded.find((r) => r.cameraId === c.id)
            return (
              <button key={c.id} className="row" onClick={() => setCameraId(c.id)}>
                <span style={{ width: 56, flex: 'none' }}><CameraCover camera={c} height={40} /></span>
                <span className="grow">{c.brand} {c.model}{other && <span className="sub">지금 든 {rollFilmName(other)}은 촬영 완료로 옮겨요</span>}</span>
                {c.id === cameraId && <span style={{ color: 'var(--safelight)' }}>✓</span>}
              </button>
            )
          })}
        </div>
      </div>
      {moving && (
        <div className="section">
          <div className="group">
            <div className="row static">
              <span className="grow">이 카메라로 찍는 컷</span>
              <button className="btn ghost small" aria-label="하나 빼기" disabled={start <= 1} onClick={() => setStart((n) => Math.max(1, n - 1))}>−</button>
              <span className="value" style={{ minWidth: 56, textAlign: 'center' }}>{start}번부터</span>
              <button className="btn ghost small" aria-label="하나 더하기" onClick={() => setStart((n) => Math.min(99, n + 1))}>+</button>
            </div>
          </div>
          <p className="footnote">{start <= 1 ? '1번부터면 롤 카메라를 바꿔요.' : `${start - 1}번까지는 ${cameraAt(roll, start - 1).model ?? ''}로 남아요.`}</p>
        </div>
      )}
    </Sheet>
  )
}

/** 롤 카메라 바꾸기: 내 장비 카메라 중에서 (아이폰 RollCameraPicker와 같음). 촬영 중인 롤은 다른 필름이 든 카메라로는 못 옮긴다.
 *  마운트가 다르거나 렌즈 고정형으로 바꾸면 롤 렌즈 기록은 비운다. 바꾸면 저장한 사진 속 카메라 정보도 다시 쓴다 */
function RollCameraPick({ roll, onClose }: { roll: Roll; onClose: () => void }) {
  const cameras = useLiveQuery(() => db.cameras.orderBy('sortOrder').filter((c) => !c.deletedAt).toArray(), []) ?? []
  const busyIds = useLiveQuery(async () => new Set((await db.rolls.where('status').equals('loaded').toArray()).filter((r) => !r.deletedAt && r.id !== roll.id).map((r) => r.cameraId)), [roll.id]) ?? new Set()
  const lens = useLiveQuery(() => (roll.lensId ? db.lenses.get(roll.lensId) : undefined), [roll.lensId])
  const pick = async (c: Camera) => {
    if (c.id !== roll.cameraId) {
      const keepLens = !c.fixedLens && !!lens && (lens.mount ?? '').toLowerCase() === (c.mount ?? '').toLowerCase()
      await db.rolls.update(roll.id, {
        cameraId: c.id, cameraBrand: c.brand, cameraModel: c.model, cameraFormat: c.format, cameraFixedLens: c.fixedLens,
        ...(keepLens ? {} : { lensId: undefined, lensChanges: [] }),
      })
    }
    onClose()
  }
  return (
    <Sheet title="카메라 바꾸기" onClose={onClose}>
      <div className="section">
        <div className="group">
          {cameras.map((c) => {
            const busy = roll.status === 'loaded' && busyIds.has(c.id)
            return (
              <button key={c.id} className="row" disabled={busy} style={{ opacity: busy ? 0.45 : 1 }} onClick={() => { void pick(c) }}>
                <span style={{ width: 56, flex: 'none' }}><CameraCover camera={c} height={40} /></span>
                <span className="grow">{c.brand} {c.model}{busy && <span className="sub">다른 필름이 들어 있어요</span>}</span>
                {c.id === roll.cameraId && <span style={{ color: 'var(--safelight)' }}>✓</span>}
              </button>
            )
          })}
        </div>
        <p className="footnote">저장한 사진의 카메라 정보도 함께 바꿔요. 휴대폰 갤러리에 이미 저장한 사진은 '갤러리에 저장'을 다시 눌러 주세요.</p>
      </div>
    </Sheet>
  )
}

/** 롤 화면의 컷 기록: 최근 5컷, 넘으면 전체 보기 (아이폰과 같음) */
function ShotsSection({ roll, format, onEdit, onAll }: { roll: Roll; format: FilmFormat; onEdit: (pos: number) => void; onAll: () => void }) {
  // 컷 번호 순서 (역순 감기여도 1번부터). 촬영 중이면 최근 5컷, 다 찍은 롤은 전부 (아이폰과 같음)
  const num = (x: MeterShot) => Number(meterFrameTitle(x.pos, !!roll.meterPrewind).replace(/\D/g, '')) || x.pos
  // 큰 번호(최근)부터: 36, 35, 34 … (아이폰과 같음)
  const byNumber = (list: MeterShot[]) => [...list].sort((a, b) => num(b) - num(a))
  const shots = byNumber(roll.meterShots ?? [])
  const recent = roll.status === 'loaded' && shots.length > 6 ? byNumber([...shots].sort((a, b) => b.order - a.order).slice(0, 5)) : shots
  const { capacity } = meterProgress(shots.length, format, roll.exposures)
  return (
    <div className="section">
      <h2 className="section-title"><span>컷 기록</span>{shots.length > 0 && <span className="sub" style={{ fontWeight: 600 }}>{shots.length} / {capacity}컷</span>}</h2>
      <div className="group">
        {shots.length === 0 && <div className="row static sub">상세 기록에서 찍으면 여기에 쌓여요.</div>}
        {recent.map((s) => <ShotRow key={s.pos} shot={s} prewind={!!roll.meterPrewind} onClick={() => onEdit(s.pos)} />)}
        {shots.length > recent.length && <button className="row" onClick={onAll}><span className="grow">전체 {shots.length}컷 보기</span><Icon name="chev" size={16} /></button>}
      </div>
    </div>
  )
}

function ShotRow({ shot, prewind, onClick }: { shot: MeterShot; prewind: boolean; onClick: () => void }) {
  return (
    <button className="row" onClick={onClick}>
      <span className="grow">
        {meterFrameTitle(shot.pos, prewind)}
        <div className="sub">{shotRowMeta(shot)}</div>
      </span>
      <span className="value">{exposureText(shot)}</span>
    </button>
  )
}

/** 컷 기록 전체 (찍은 순서) */
function AllShots({ roll, format, onEdit }: { roll: Roll; format: FilmFormat; onEdit: (pos: number) => void }) {
  // 마지막에 찍은 컷부터 (아이폰과 같음)
  const shots = meterShotsByOrder(roll.meterShots).reverse()
  const { shot, capacity, percent } = meterProgress(shots.length, format, roll.exposures)
  const prewind = !!roll.meterPrewind
  return (
    <>
      <div className="section">
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', padding: '0 4px' }}>
          <b style={{ fontSize: 34, fontVariantNumeric: 'tabular-nums', letterSpacing: -0.5 }}>{percent}%</b>
          <span className="sub">{shot} / {capacity}컷</span>
        </div>
        <div className="progress" aria-hidden="true"><i style={{ width: `${Math.min(percent, 100)}%` }} /></div>
        {shot > capacity && <p className="footnote">{capacity}컷을 넘겨 {shot - capacity}장 더 찍었어요.</p>}
        <p className="footnote">
          {prewind ? '역순으로 기록 중이에요. ' : ''}
          스캔을 불러오면 1번 칸의 기록이 첫 장에, 같은 번호끼리 붙어요.
        </p>
      </div>
      <div className="section">
        <h2>찍은 순서</h2>
        <div className="group">
          {shots.map((s) => <ShotRow key={s.pos} shot={s} prewind={prewind} onClick={() => onEdit(s.pos)} />)}
        </div>
      </div>
    </>
  )
}

/** 촬영일·장소를 고치면 저장한 사진 속 날짜·위치도 새로 쓴다. 드라이브에 연결돼 있으면 새 정보의 사진으로 다시 올린다 */
function usePhotoMetaSync(roll: Roll | undefined, toast: (m: string) => void) {
  const key = roll?.status === 'imported'
    ? JSON.stringify([roll.days.map((d) => [d.startedAt, d.startFrame]), roll.locations.map((l) => [l.startFrame, l.name, l.point?.latitude, l.point?.longitude]), roll.isArchive, roll.cameraId, roll.cameraBrand, roll.cameraModel, roll.lensId, roll.lab, roll.filmId, roll.shotISO,
      (roll.meterShots ?? []).map((x) => [x.pos, x.at, x.place, x.lat, x.lon, x.lensId, x.iso])])
    : ''
  const last = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!key || !roll) return
    if (last.current === undefined || last.current === key) { last.current = key; return }
    last.current = key
    // 여러 칸을 연달아 고칠 때는 다 고친 뒤 한 번만
    const t = setTimeout(() => { void syncPhotoMeta(roll.id, toast) }, 1500)
    return () => clearTimeout(t)
  }, [key])
}

async function syncPhotoMeta(rollId: string, toast: (m: string) => void) {
  const n = await refreshRollPhotoMeta(rollId)
  if (!n) return
  const drive = driveConnected() && hasDriveToken()
  toast(drive ? `사진 정보도 바꿨어요 (${n}장). 드라이브에도 새로 올려요` : `사진 정보도 바꿨어요 (${n}장)`)
  if (drive) void syncPhotosToDrive().catch(() => {})
}

const MenuIcon = ({ name }: { name: string }) => <span style={{ color: 'var(--safelight)', display: 'grid' }}><Icon name={name} size={21} /></span>
