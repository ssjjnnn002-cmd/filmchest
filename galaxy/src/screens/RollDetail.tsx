// 웹 pages/RollDetail.tsx
import { useEffect, useRef, useState } from 'react'
import { Pressable, Switch, View } from 'react-native'
import { Text } from '../text'
import { TextInput } from '../textInput'
import Svg, { Path } from 'react-native-svg'
import { db, deleteRoll } from '../data'
import { getPref, setPref, useLiveQuery } from '../store'
import { useNav } from '../App'
import { cameraAt, cameraHistoryText, expiredSince, expiryLine, isSelfDev, rollShots, uid, weatherText, type Camera, type FilmFormat, type LocationSegment, type MeterShot, type Roll, type ShootingDay } from '../core/types'
import { exposureText, meterFrameTitle, meterProgress, meterShotsByOrder, shotRowMeta } from '../core/meter'
import { ManualRecord, RollShotEdit } from './ManualRecord'
import { bytesText, cameraName, dateRangeText, fmtDay, fmtDayTime, resolutionText, rollCameraFormat, rollFilm, rollFilmName, rollName, rollTitle, sortedLocations } from '../core/display'
import { resolvedDays, span } from '../core/rangeEdit'
import { orderedDays } from '../core/timeline'
import { Btn, CameraCover, Canister, DateInput, Field, Footnote, Group, Progress, Row, RowText, Section, Segmented, StatusBadge, Sub } from '../kit'
import { Icon } from '../icons'
import { Page } from '../page'
import { Confirm, Menu, Sheet, SheetBtn } from '../overlay'
import { features } from '../core/features'
import { RollGalleryButton, useRollInGallery } from '../GallerySave'
import { useTheme } from '../theme'
import { DayEdit, LabDropOff, LabField, LensChangeEdit, LocationGap, PlaceEdit, rememberLab, ShotsField } from './Editors'
import { RollProjects } from './Projects'
import { CustomFilmEdit } from './CustomFilmEdit'
import { FilmPicker } from '../FilmPickGrid'
import { filmById } from '../core/films'
import { PressMenu } from '../PressMenu'
import { SwipeRow } from '../SwipeRow'
import { TagField } from '../gearExtras'
import { FramePrint } from './FramePrint'
import { ContactSheetView, FilmStrip, FrameViewer, InlineContactSheet, SheetViewBar } from './RollViewers'
import { ScanButton } from './Pending'
import { driveConnected, syncPhotosToDrive } from '../drive'
import { refreshRollPhotoMeta, reverseRollFrames, rollImageFiles } from '../scan'
import { deleteRollFromGallery, replaceInGallery } from '../gallery'

export function RollDetail({ id }: { id: string }) {
  const c = useTheme()
  const nav = useNav()
  const roll = useLiveQuery(() => db.rolls.get(id), [id])
  usePhotoMetaSync(roll, nav.toast)
  const frames = useLiveQuery(() => db.frames.where('rollId').equals(id).sortBy('index'), [id]) ?? []
  const camera = useLiveQuery(() => (roll?.cameraId ? db.cameras.get(roll.cameraId) : undefined), [roll?.cameraId])
  const lens = useLiveQuery(() => (roll?.lensId ? db.lenses.get(roll.lensId) : undefined), [roll?.lensId])
  const allLenses = useLiveQuery(() => db.lenses.toArray(), []) ?? []
  const lensName = (lid?: string) => { const l = allLenses.find((x) => x.id === lid); return l ? `${l.brand} ${l.model}` : '렌즈 모름' }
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
  const [labEdit, setLabEdit] = useState(false)
  const [expiryEdit, setExpiryEdit] = useState(false)
  const [shotsEdit, setShotsEdit] = useState(false)
  const [confirmReverse, setConfirmReverse] = useState(false)
  const inGallery = useRollInGallery(confirm ? id : undefined)
  const [recording, setRecording] = useState(false)
  const [moreMenu, setMoreMenu] = useState(false)
  const [pickCamera, setPickCamera] = useState(false)
  const [reverting, setReverting] = useState(false)
  const [pickFilm, setPickFilm] = useState(false)
  const [askFilm, setAskFilm] = useState(false)
  const [shotEdit, setShotEdit] = useState<number>()
  const [allShots, setAllShots] = useState(false)

  if (!roll) return <Page title="" onBack={nav.pop} large={false}><View /></Page>
  // 컷 기록: 촬영 중이거나 상세 기록을 남긴 롤
  const showShots = roll.status === 'loaded' || (roll.meterShots?.length ?? 0) > 0
  // 상세 기록이 있으면 컷마다 시간·장소가 있어 촬영일·장소 칸은 따로 두지 않는다
  const noShots = !(roll.meterShots?.length)
  const locs = sortedLocations(roll)
  // 컷 수: 스캔 장 수, 없으면 필름 규격 (범위 표시에. 웹과 같음)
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
  const accentRow = (icon: string, label: string, onPress: () => void) => (
    <Row onPress={onPress}><Icon name={icon} size={20} color={c.safelight} /><RowText color={c.safelight}>{label}</RowText></Row>
  )
  const info = (label: string, value: string) => <Row key={label} static value={value}><RowText>{label}</RowText></Row>

  return (
    <Page title={rollName(roll)} onBack={nav.pop}
      actions={
        <View style={{ height: 44, borderRadius: 22, paddingHorizontal: 4, flexDirection: 'row', backgroundColor: c.glass, borderWidth: 0.5, borderColor: c.glassLine, boxShadow: c.shadowGlass }}>
          <Pressable accessibilityLabel={roll.favorite ? '즐겨찾기 해제' : '즐겨찾기'} onPress={() => db.rolls.update(id, { favorite: !roll.favorite })}
            style={({ pressed }) => ({ width: 48, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
            <Svg width={23} height={23} viewBox="0 0 24 24">
              <Path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" fill={roll.favorite ? '#f5b700' : 'none'}
                stroke={roll.favorite ? '#f5b700' : c.ink} strokeWidth={1.8} strokeLinejoin="round" />
            </Svg>
          </Pressable>
          <Pressable accessibilityLabel="더 보기" onPress={() => setMoreMenu(true)}
            style={({ pressed }) => ({ width: 48, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
            <Icon name="more" size={23} color={c.safelight} />
          </Pressable>
        </View>
      }>
      {/* 맨 위 큰 제목 바로 아래: 제목 편집 (비우면 필름 이름) */}
      <Pressable onPress={() => setTitleEdit(roll.title ?? '')} hitSlop={6}
        style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 14, marginHorizontal: 4, paddingVertical: 4, paddingHorizontal: 10, borderRadius: 99, backgroundColor: c.fill }}>
        <Icon name="pencil" size={15} color={c.muted} />
        <Text style={{ fontSize: 13, fontWeight: '600', color: c.muted }}>제목 편집</Text>
      </Pressable>
      <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center', marginHorizontal: 16, marginBottom: 16 }}>
        <Canister film={rollFilm(roll)} format={rollCameraFormat(camera, roll)} size={94} />
        <View style={{ gap: 3, minWidth: 0, flex: 1, alignItems: 'flex-start' }}>
          <StatusBadge status={roll.status} lab={roll.lab} />
          <Text style={{ fontSize: 20, fontWeight: '700', color: c.ink }}>{rollFilmName(roll)}{roll.shotISO ? ` @ ISO ${roll.shotISO}` : ''}</Text>
          <Text style={{ fontSize: 15, color: c.ink }}>{cameraName(camera, roll)}</Text>
          {cameraHistoryText(roll) ? <Sub small>{cameraHistoryText(roll)}</Sub> : null}
          {lens || camera?.fixedLens || roll.cameraFixedLens ? (
            <Sub small>
              {lens ? `${lens.brand} ${lens.model}` : camera?.fixedLens || roll.cameraFixedLens}
            </Sub>
          ) : null}
          {roll.exposures ? <Sub small>{roll.exposures}장 필름</Sub> : null}
          <Sub small>{dateRangeText(roll)}</Sub>
          {/* 빈티지 필름: 유통기한이 얼마나 지났는지 */}
          {roll.filmExpiresAt ? (
            <Pressable onPress={() => setExpiryEdit(true)} hitSlop={6}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: expiredSince(roll.filmExpiresAt) ? c.warn : c.muted }}>{expiryLine(roll.filmExpiresAt)}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* 다음에 할 일을 맨 위에: 촬영 중이면 상세 기록 */}
      {roll.status === 'loaded' ? <View style={{ marginTop: 4, marginBottom: 8 }}><Btn label="상세 기록" kind="primary" size="next" block onPress={() => setRecording(true)} /></View> : null}
      {roll.status === 'finished' ? <Section foot="고르면 현상 단계로 넘어가요."><Btn label="현상 방법 고르기" kind="primary" size="next" block onPress={() => setDropOff(true)} /></Section> : null}
      {roll.status === 'atLab' ? <Section foot={isSelfDev(roll) ? '스캔한 사진이나 zip을 골라요.' : '현상소에서 받은 zip이나 사진을 골라요.'}><ScanButton rollId={id} big /></Section> : null}

      {roll.status === 'imported' && frames.length > 0 ? (
        <Section>
          <SheetViewBar sheetMode={sheetMode} onMode={setSheetModePref} loupe={sheetLoupe} onLoupe={setSheetLoupe} />
          {sheetMode ? <InlineContactSheet roll={roll} frames={frames} loupe={sheetLoupe} /> : <FilmStrip roll={roll} frames={frames} onSelect={setViewing} />}
          <View style={{ gap: 10 }}>
            <Btn label="밀착 인화지 내보내기" icon="download" kind="soft" onPress={() => setSheet(true)} />
            {features.framePrint ? <Btn label="프레임 만들기" icon="photos" kind="soft" onPress={() => setFramePrint(true)} /> : null}
            <RollGalleryButton rollId={roll.id} title={rollTitle(roll, camera)} onToast={nav.toast} block />
            <LocationGap roll={roll} count={frames.length} />
          </View>
        </Section>
      ) : null}

      {showShots ? <ShotsSection roll={roll} format={rollCameraFormat(camera, roll)} onEdit={setShotEdit} onAll={() => setAllShots(true)} /> : null}

      {noShots ? <Section title="촬영일" foot={roll.days.length > 0 ? '눌러서 수정하거나 삭제할 수 있어요.' : undefined}>
        <Group>
          {orderedDays(roll.days).map((d) => (
            // 밀면 삭제, 길게 누르면 수정·삭제 (아이폰과 같음)
            <SwipeRow key={d.id} onDelete={() => void db.rolls.update(id, { days: roll.days.filter((x) => x.id !== d.id) })}>
              <PressMenu items={[{ label: '수정', icon: 'pencil', onPress: () => setDay(d) }, { label: '삭제', icon: 'trash', danger: true, onPress: () => void db.rolls.update(id, { days: roll.days.filter((x) => x.id !== d.id) }) }]}>{(hold) => (
                <Row onPress={() => setDay(d)} onLongPress={hold} value={dayRange(d)}><RowText>{fmtDayTime(d.startedAt)}</RowText></Row>
              )}</PressMenu>
            </SwipeRow>
          ))}
          {roll.isArchive && roll.days.length === 0 ? <Row static><Sub>알 수 없음 (원본 날짜 유지)</Sub></Row> : null}
          {accentRow('plus', '촬영일 추가', () => setDay('new'))}
        </Group>
      </Section> : null}

      {camera?.mount ? (
        <Section title="렌즈" foot="중간에 렌즈를 바꿨다면 몇 번 컷부터인지 남겨 두세요. 사진마다 그때 렌즈가 기록돼요.">
          <Group>
            <Row onPress={() => setLensEdit('first')} value="1번부터"><RowText>{roll.lensId ? lensName(roll.lensId) : '렌즈 고르기'}</RowText></Row>
            {[...(roll.lensChanges ?? [])].sort((a, b) => a.startFrame - b.startFrame).map((x) => (
              <SwipeRow key={x.id} onDelete={() => void db.rolls.update(id, { lensChanges: (roll.lensChanges ?? []).filter((y) => y.id !== x.id) })}>
                <Row onPress={() => setLensEdit(x)} value={`${x.startFrame}번부터`}><RowText>{lensName(x.lensId)}</RowText></Row>
              </SwipeRow>
            ))}
            {accentRow('plus', '렌즈 바꿔 낌', () => setLensEdit('new'))}
          </Group>
        </Section>
      ) : null}

      {noShots ? <Section title="장소" warn foot={locs.some((l) => !l.point && l.name) ? '주황색 장소는 좌표가 없어 사진에 위치가 기록되지 않아요. 눌러서 좌표를 넣어 주세요.' : undefined}>
        <Group>
          {locs.map((l, i) => (
            <SwipeRow key={l.id} onDelete={() => void db.rolls.update(id, { locations: roll.locations.filter((x) => x.id !== l.id) })}>
            <PressMenu items={[{ label: '수정', icon: 'pencil', onPress: () => setPlace(l) }, { label: '삭제', icon: 'trash', danger: true, onPress: () => void db.rolls.update(id, { locations: roll.locations.filter((x) => x.id !== l.id) }) }]}>{(hold) => (
            <Row onPress={() => setPlace(l)} onLongPress={hold} value={rangeOf(i)}>
              {/* 이름만 있고 좌표가 없으면 주황, 장소 미상은 회색 (웹과 같음) */}
              <Icon name="pin" size={20} color={l.point ? c.safelight : l.name ? c.warn : c.muted} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 17, color: c.ink }}>{l.name || '장소 미상'}</Text>
                {l.memo ? <Sub>{l.memo}</Sub> : null}
                {l.weather ? <Sub>{weatherText(l.weather)}</Sub> : null}
                {!l.point && l.name ? <Text style={{ fontSize: 14, color: c.warn }}>좌표 없음</Text> : null}
              </View>
            </Row>
            )}</PressMenu>
            </SwipeRow>
          ))}
          {accentRow('plus', '장소 추가', () => setPlace('new'))}
        </Group>
      </Section> : null}

      {roll.status === 'atLab' || roll.status === 'imported' || roll.lab || roll.droppedAt || roll.scanner || resolutionText(roll.scanW, roll.scanH) || roll.frameCount || roll.importedAt ? (
        <Section title="현상 · 스캔">
          <Group>
            <Row onPress={() => setLabEdit(true)} value={roll.lab || '없음'} chev><RowText>현상</RowText></Row>
            {roll.droppedAt ? info(isSelfDev(roll) ? '현상한 날' : '맡긴 날', fmtDay(roll.droppedAt)) : null}
            {roll.scanner ? info('스캐너', roll.scanner) : null}
            {resolutionText(roll.scanW, roll.scanH) ? info('해상도', resolutionText(roll.scanW, roll.scanH)!) : null}
            {roll.frameCount ? info('스캔', [`${roll.frameCount}장`, roll.scanFormat, bytesText(roll.scanBytes)].filter(Boolean).join(' · ')) : null}
            {roll.importedAt ? info('불러온 날', fmtDay(roll.importedAt)) : null}
          </Group>
        </Section>
      ) : null}

      {/* 정리: 태그 · 프로젝트 · 메모 */}
      <TagField tags={roll.tags ?? []} setTags={(tags) => db.rolls.update(id, { tags })} />
      <RollProjects roll={roll} />

      <Section title="메모" right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ fontSize: 13, color: c.muted }}>목록에서 표시하기</Text>
          <Switch value={!!roll.noteInList} onValueChange={(v) => { void db.rolls.update(id, { noteInList: v || undefined }) }}
            trackColor={{ true: c.safelight }} thumbColor="#fff" />
        </View>
      }>
        <Group>
          <View style={{ paddingVertical: 8, paddingHorizontal: 18 }}>
            <TextInput multiline accessibilityLabel="메모" defaultValue={roll.note ?? ''} placeholderTextColor={c.faint}
              style={{ minHeight: 64, fontSize: 17, lineHeight: 23, color: c.ink, textAlignVertical: 'top', paddingVertical: 3 }}
              onEndEditing={(e) => db.rolls.update(id, { note: e.nativeEvent.text.trim() || undefined })} />
          </View>
        </Group>
      </Section>

      {roll ? (
      <Section>
        <Group>
          {roll.status === 'loaded' ? <Row accent onPress={() => setDropOff(true)}>촬영 끝내기</Row> : null}
          {roll.status !== 'loaded' ? <Row accent onPress={() => setReverting(true)}>촬영 중으로 되돌리기</Row> : null}
          {roll.status === 'imported' ? <ScanButton rollId={id} label="다시 불러오기" row /> : null}
          {roll.status === 'imported' ? <Row accent onPress={() => { void syncPhotoMeta(id, nav.toast) }}>사진 날짜·위치 다시 맞추기</Row> : null}
        </Group>
      </Section>
      ) : null}

      {moreMenu ? <Menu onClose={() => setMoreMenu(false)} items={[
        { label: '카메라 바꾸기', icon: 'camera', onPress: () => setPickCamera(true) },
        { label: '필름 바꾸기', icon: 'film', onPress: () => { if (roll.status === 'loaded' && roll.cameraId) setAskFilm(true); else setPickFilm(true) } },
        { label: '현상 수정', icon: 'building', onPress: () => setLabEdit(true) },
        { label: '필름 장수', icon: 'film', onPress: () => setShotsEdit(true) },
        { label: '필름 유통기한', icon: 'calendar', onPress: () => setExpiryEdit(true) },
        ...((roll.frameCount ?? 0) > 1 ? [{ label: '컷 순서 뒤집기', icon: 'sort', onPress: () => setConfirmReverse(true) }] : []),
        { label: '롤 삭제', icon: 'trash', danger: true, onPress: () => setConfirm(true) },
      ]} /> : null}
      {labEdit ? <LabEditSheet roll={roll} onClose={() => setLabEdit(false)} /> : null}
      {shotsEdit ? <ShotsEditSheet roll={roll} format={rollCameraFormat(camera, roll)} onClose={() => setShotsEdit(false)} /> : null}
      {expiryEdit ? <ExpiryEditSheet roll={roll} onClose={() => setExpiryEdit(false)} /> : null}
      {confirmReverse ? (
        <Confirm message="컷 순서를 거꾸로 바꿀까요? 마지막 컷이 1번이 돼요. 사진 속 날짜·컷 번호도 새 순서로 다시 써요." action="뒤집기" safe
          onCancel={() => setConfirmReverse(false)}
          onConfirm={async () => { setConfirmReverse(false); if (await reverseRollFrames(id)) { nav.toast('컷 순서를 뒤집었어요'); void syncPhotoMeta(id, nav.toast) } }} />
      ) : null}
      {askFilm ? (
        <Confirm message="이 필름을 다 찍고 바꾸는 건가요?" safe action="다 찍었어요 · 새 필름 장착" extra={{ label: '아직 찍는 중 · 필름 기록만 고치기', safe: true, onPress: () => { setAskFilm(false); setPickFilm(true) } }}
          onCancel={() => setAskFilm(false)} onConfirm={() => { setAskFilm(false); nav.loadFilm(roll.cameraId) }} />
      ) : null}
      {pickFilm ? <RollFilmPick roll={roll} format={rollCameraFormat(camera, roll)} onClose={() => setPickFilm(false)} /> : null}
      {reverting ? <RollRevert roll={roll} onClose={() => setReverting(false)} /> : null}
      {pickCamera ? <RollCameraPick roll={roll} onClose={() => setPickCamera(false)} /> : null}
      {recording ? <ManualRecord roll={roll} onClose={() => setRecording(false)} /> : null}
      {shotEdit !== undefined ? <RollShotEdit roll={roll} pos={shotEdit} onClose={() => setShotEdit(undefined)} onToast={nav.toast} /> : null}
      {allShots ? (
        <Sheet title="컷 기록" onClose={() => setAllShots(false)} right={<SheetBtn label="완료" accent onPress={() => setAllShots(false)} />}>
          <AllShots roll={roll} format={rollCameraFormat(camera, roll)} onEdit={(p) => { setAllShots(false); setShotEdit(p) }} />
        </Sheet>
      ) : null}
      {day ? <DayEdit roll={roll} day={day === 'new' ? undefined : day} onClose={() => setDay(null)} /> : null}
      {place ? <PlaceEdit roll={roll} segment={place === 'new' ? undefined : place} onClose={() => setPlace(null)} /> : null}
      {titleEdit !== undefined ? (
        <Sheet title="롤 제목" onClose={() => setTitleEdit(undefined)}
          right={<SheetBtn label="저장" accent onPress={async () => { await db.rolls.update(id, { title: titleEdit.trim() || undefined }); setTitleEdit(undefined) }} />}>
          <Section foot="비워 두면 필름 이름으로 보여요.">
            <Group>
              <Field label="제목" value={titleEdit} placeholder={rollFilmName(roll)} maxLength={60} autoFocus onChangeText={setTitleEdit} />
            </Group>
          </Section>
        </Sheet>
      ) : null}
      {dropOff ? <LabDropOff roll={roll} onClose={(ended) => { setDropOff(false); if (ended) nav.toPending(roll.id) }} /> : null}
      {viewing !== null ? <FrameViewer frames={frames} start={viewing} onClose={() => setViewing(null)} /> : null}
      {framePrint ? <FramePrint roll={roll} frames={frames} onClose={() => setFramePrint(false)} /> : null}
      {sheet ? <ContactSheetView roll={roll} frames={frames} onClose={() => setSheet(false)} /> : null}
      {confirm ? (
        <Confirm message="이 롤 기록을 삭제할까요? 24시간 안에는 설정에서 되돌릴 수 있어요. '기록만 삭제'는 갤러리 사진을 남겨요." onCancel={() => setConfirm(false)}
          action={inGallery ? '기록만 삭제' : '삭제'}
          extra={inGallery ? { label: '갤러리 사진까지 삭제', onPress: async () => { setConfirm(false); if (await deleteRollFromGallery(id)) { await deleteRoll(id); nav.setTab(nav.tab) } } } : undefined}
          onConfirm={async () => { setConfirm(false); await deleteRoll(id); nav.setTab(nav.tab) }} />
      ) : null}
      {lensEdit && camera?.mount ? (
        <LensChangeEdit roll={roll} mount={camera.mount} brand={camera.brand}
          change={lensEdit === 'new' ? undefined : lensEdit} onClose={() => setLensEdit(null)} />
      ) : null}
    </Page>
  )
}

/** 롤에 기록한 필름을 다른 필름으로 고친다 (웹·아이폰과 같음) */
function RollFilmPick({ roll, format, onClose }: { roll: Roll; format: FilmFormat; onClose: () => void }) {
  const [filmId, setFilmId] = useState<string | undefined>(roll.filmId || undefined)
  const [custom, setCustom] = useState<string>()
  const customRows = useLiveQuery(() => db.customFilms.toArray(), []) ?? []
  const save = async () => {
    if (filmId && filmId !== roll.filmId) {
      await db.rolls.update(roll.id, { filmId, filmExpiresAt: undefined, ...(roll.shotISO === filmById(filmId)?.iso ? { shotISO: undefined } : {}) })
    }
    onClose()
  }
  return (
    <Sheet title="필름 바꾸기" onClose={onClose} right={<SheetBtn label="저장" accent disabled={!filmId} onPress={() => { void save() }} />}>
      <FilmPicker format={format} filmId={filmId} onPick={(id) => setFilmId(id)} onAddCustom={() => setCustom('new')} onEditCustom={setCustom}
        footer={(roll.frameCount ?? 0) > 0 ? <Footnote>저장한 사진의 필름 정보도 함께 바꿔요.</Footnote> : undefined} />
      {custom ? <CustomFilmEdit row={custom === 'new' ? undefined : customRows.find((r) => r.id === custom)}
        onClose={(saved) => { setCustom(undefined); if (saved !== undefined) setFilmId(saved || undefined) }} /> : null}
    </Sheet>
  )
}

/** 롤 카메라 바꾸기: 내 장비 카메라 중에서 (웹·아이폰과 같음). 촬영 중인 롤은 다른 필름이 든 카메라로는 못 옮긴다.
 *  마운트가 다르거나 렌즈 고정형으로 바꾸면 롤 렌즈 기록은 비운다. 바꾸면 저장한 사진·갤러리 사진의 카메라 정보도 바꾼다 */
/** 촬영 완료·현상 맡김·완료한 롤을 다시 촬영 중으로 (웹 RollRevert와 같음).
 *  다른 카메라로 옮겨 이어 찍으면 몇 번 컷부터인지 남긴다 (A 카메라에서 찍다 빼서 B 카메라에 넣은 경우) */
function RollRevert({ roll, onClose }: { roll: Roll; onClose: () => void }) {
  const c = useTheme()
  const cameras = useLiveQuery(() => db.cameras.orderBy('sortOrder').filter((x) => !x.deletedAt).toArray(), []) ?? []
  const loaded = useLiveQuery(async () => (await db.rolls.where('status').equals('loaded').toArray()).filter((r) => !r.deletedAt && r.id !== roll.id), [roll.id]) ?? []
  const frameCount = useLiveQuery(() => db.frames.where('rollId').equals(roll.id).count(), [roll.id]) ?? 0
  const lens = useLiveQuery(() => (roll.lensId ? db.lenses.get(roll.lensId) : undefined), [roll.lensId])
  const next = Math.max(0, ...(roll.meterShots ?? []).map((s) => s.pos), frameCount, roll.frameCount ?? 0) + 1
  const [cameraId, setCameraId] = useState(roll.cameraId)
  const [start, setStart] = useState(next)
  useEffect(() => { setStart(next) }, [next])
  const moving = !!cameraId && cameraId !== roll.cameraId
  const revert = async () => {
    const x = cameras.find((k) => k.id === cameraId)
    const patch: Partial<Roll> = { status: 'loaded', finishedAt: undefined, droppedAt: undefined }
    if (x) {
      // 그 카메라에 다른 필름이 들어 있으면 그 롤은 촬영 완료로
      for (const other of loaded.filter((r) => r.cameraId === x.id)) await db.rolls.update(other.id, { status: 'finished', finishedAt: Date.now() })
      if (x.id !== roll.cameraId) {
        let changes = roll.cameraChanges ?? []
        if (start > 1) {
          const before = cameraAt(roll, start - 1)
          changes = [...changes.filter((k) => k.startFrame < start), {
            id: uid(), startFrame: start, cameraId: x.id, cameraBrand: x.brand, cameraModel: x.model,
            fromCameraId: before.cameraId, fromCameraBrand: before.brand ?? '', fromCameraModel: before.model ?? '',
          }].sort((a, b) => a.startFrame - b.startFrame)
        } else changes = []
        // 렌즈가 안 맞으면 이 카메라로 찍는 컷부터 렌즈 기록을 비운다
        const fits = !x.fixedLens && !!lens && (lens.mount ?? '').toLowerCase() === (x.mount ?? '').toLowerCase()
        Object.assign(patch, {
          cameraId: x.id, cameraBrand: x.brand, cameraModel: x.model, cameraFormat: x.format, cameraFixedLens: x.fixedLens, cameraChanges: changes,
          ...(fits ? {} : { lensChanges: (roll.lensChanges ?? []).filter((k) => k.startFrame < start), ...(start <= 1 ? { lensId: undefined } : {}) }),
        })
      }
    }
    await db.rolls.update(roll.id, patch)
    onClose()
  }
  return (
    <Sheet title="촬영 중으로 되돌리기" onClose={onClose} right={<SheetBtn label="되돌리기" accent onPress={() => { void revert() }} />}>
      <Section title="이어서 찍을 카메라">
        <Group>
          {cameras.map((x) => {
            const other = loaded.find((r) => r.cameraId === x.id)
            return (
              <Pressable key={x.id} onPress={() => setCameraId(x.id)}
                style={({ pressed }) => ({ minHeight: 60, paddingHorizontal: 18, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.6 : 1 })}>
                <View style={{ width: 56 }}><CameraCover camera={x} height={40} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 17, color: c.ink }}>{x.brand} {x.model}</Text>
                  {other ? <Sub>지금 든 {rollFilmName(other)}은 촬영 완료로 옮겨요</Sub> : null}
                </View>
                {x.id === cameraId ? <Text style={{ fontSize: 17, color: c.safelight }}>✓</Text> : null}
              </Pressable>
            )
          })}
        </Group>
      </Section>
      {moving ? (
        <Section foot={start <= 1 ? '1번부터면 롤 카메라를 바꿔요.' : `${start - 1}번까지는 ${cameraAt(roll, start - 1).model ?? ''}로 남아요.`}>
          <Group>
            <View style={{ minHeight: 52, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={{ flex: 1, fontSize: 17, color: c.ink }}>이 카메라로 찍는 컷</Text>
              <Btn label="−" kind="ghost" size="small" disabled={start <= 1} onPress={() => setStart((n) => Math.max(1, n - 1))} />
              <Text style={{ minWidth: 64, textAlign: 'center', fontSize: 17, color: c.ink }}>{start}번부터</Text>
              <Btn label="+" kind="ghost" size="small" onPress={() => setStart((n) => Math.min(99, n + 1))} />
            </View>
          </Group>
        </Section>
      ) : null}
    </Sheet>
  )
}

function RollCameraPick({ roll, onClose }: { roll: Roll; onClose: () => void }) {
  const c = useTheme()
  const cameras = useLiveQuery(() => db.cameras.orderBy('sortOrder').filter((x) => !x.deletedAt).toArray(), []) ?? []
  const busyIds = useLiveQuery(async () => new Set((await db.rolls.where('status').equals('loaded').toArray()).filter((r) => !r.deletedAt && r.id !== roll.id).map((r) => r.cameraId)), [roll.id]) ?? new Set<string | undefined>()
  const lens = useLiveQuery(() => (roll.lensId ? db.lenses.get(roll.lensId) : undefined), [roll.lensId])
  const pick = async (x: Camera) => {
    if (x.id !== roll.cameraId) {
      const keepLens = !x.fixedLens && !!lens && (lens.mount ?? '').toLowerCase() === (x.mount ?? '').toLowerCase()
      await db.rolls.update(roll.id, {
        cameraId: x.id, cameraBrand: x.brand, cameraModel: x.model, cameraFormat: x.format, cameraFixedLens: x.fixedLens,
        ...(keepLens ? {} : { lensId: undefined, lensChanges: [] }),
      })
    }
    onClose()
  }
  return (
    <Sheet title="카메라 바꾸기" onClose={onClose}>
      <Section foot="저장한 사진과 갤러리에 저장한 사진의 카메라 정보도 함께 바꿔요.">
        <Group>
          {cameras.map((x) => {
            const busy = roll.status === 'loaded' && busyIds.has(x.id)
            return (
              <Pressable key={x.id} disabled={busy} onPress={() => { void pick(x) }}
                style={({ pressed }) => ({ minHeight: 60, paddingHorizontal: 18, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12, opacity: busy ? 0.45 : pressed ? 0.6 : 1 })}>
                <View style={{ width: 56 }}><CameraCover camera={x} height={40} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 17, color: c.ink }}>{x.brand} {x.model}</Text>
                  {busy ? <Sub>다른 필름이 들어 있어요</Sub> : null}
                </View>
                {x.id === roll.cameraId ? <Text style={{ fontSize: 17, color: c.safelight }}>✓</Text> : null}
              </Pressable>
            )
          })}
        </Group>
      </Section>
    </Sheet>
  )
}

/** 롤 화면의 컷 기록: 최근 5컷, 넘으면 전체 보기 (웹과 같음) */
function ShotsSection({ roll, format, onEdit, onAll }: { roll: Roll; format: FilmFormat; onEdit: (pos: number) => void; onAll: () => void }) {
  // 컷 번호 순서 (역순 감기여도 1번부터). 촬영 중이면 최근 5컷, 다 찍은 롤은 전부 (아이폰과 같음)
  const num = (x: MeterShot) => Number(meterFrameTitle(x.pos, !!roll.meterPrewind).replace(/\D/g, '')) || x.pos
  // 큰 번호(최근)부터: 36, 35, 34 … (웹·아이폰과 같음)
  const byNumber = (list: MeterShot[]) => [...list].sort((a, b) => num(b) - num(a))
  const shots = byNumber(roll.meterShots ?? [])
  const recent = roll.status === 'loaded' && shots.length > 6 ? byNumber([...shots].sort((a, b) => b.order - a.order).slice(0, 5)) : shots
  const { capacity } = meterProgress(shots.length, format, roll.exposures)
  return (
    <Section title="컷 기록" right={shots.length ? <Sub>{shots.length} / {capacity}컷</Sub> : undefined}>
      <Group>
        {shots.length === 0 ? <Row static><Sub>상세 기록에서 찍으면 여기에 쌓여요.</Sub></Row> : null}
        {recent.map((s) => <ShotRow key={s.pos} shot={s} prewind={!!roll.meterPrewind} onPress={() => onEdit(s.pos)} />)}
        {shots.length > recent.length ? <Row chev onPress={onAll}><RowText>전체 {shots.length}컷 보기</RowText></Row> : null}
      </Group>
    </Section>
  )
}

function ShotRow({ shot, prewind, onPress }: { shot: MeterShot; prewind: boolean; onPress: () => void }) {
  return (
    <Row onPress={onPress} value={exposureText(shot)}>
      <RowText sub={shotRowMeta(shot)}>{meterFrameTitle(shot.pos, prewind)}</RowText>
    </Row>
  )
}

/** 컷 기록 전체 (찍은 순서) */
function AllShots({ roll, format, onEdit }: { roll: Roll; format: FilmFormat; onEdit: (pos: number) => void }) {
  const c = useTheme()
  const shots = meterShotsByOrder(roll.meterShots).reverse() // 마지막에 찍은 컷부터
  const { shot, capacity, percent } = meterProgress(shots.length, format, roll.exposures)
  const prewind = !!roll.meterPrewind
  return (
    <>
      <Section foot={`${prewind ? '역순으로 기록 중이에요. ' : ''}스캔을 불러오면 1번 칸의 기록이 첫 장에, 같은 번호끼리 붙어요.`}>
        <Group>
          <View style={{ paddingHorizontal: 18, paddingVertical: 16, gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 34, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'], letterSpacing: -0.5 }}>{percent}%</Text>
              <Sub>{shot} / {capacity}컷</Sub>
            </View>
            <Progress done={Math.min(shot, capacity)} total={capacity} />
            {shot > capacity ? <Sub>{capacity}컷을 넘겨 {shot - capacity}장 더 찍었어요.</Sub> : null}
          </View>
        </Group>
      </Section>
      <Section title="찍은 순서">
        <Group>
          {shots.map((s) => <ShotRow key={s.pos} shot={s} prewind={prewind} onPress={() => onEdit(s.pos)} />)}
        </Group>
      </Section>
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

/** 현상소만 고친다. 사진 속 현상소 정보도 다시 쓴다 (usePhotoMetaSync) */
/** 롤에 넣은 필름이 몇 장짜리인지 (웹과 같음) */
function ShotsEditSheet({ roll, format, onClose }: { roll: Roll; format: FilmFormat; onClose: () => void }) {
  const [shots, setShots] = useState(rollShots(roll, format))
  return (
    <Sheet title="필름 장수" onClose={onClose} right={<SheetBtn label="저장" accent disabled={!shots} onPress={async () => { await db.rolls.update(roll.id, { exposures: shots }); onClose() }} />}>
      <Section><Group><ShotsField format={format} value={shots} onChange={setShots} /></Group></Section>
    </Sheet>
  )
}

/** 롤에 넣은 필름의 유통기한 (빈티지 필름이면 얼마나 지났는지 본다, 웹·아이폰과 같음) */
function ExpiryEditSheet({ roll, onClose }: { roll: Roll; onClose: () => void }) {
  const [date, setDate] = useState(roll.filmExpiresAt ?? Date.now())
  const past = expiredSince(date)
  return (
    <Sheet title="필름 유통기한" onClose={onClose} right={<SheetBtn label="저장" accent onPress={async () => { await db.rolls.update(roll.id, { filmExpiresAt: date }); onClose() }} />}>
      <Section foot={past ? `장착할 때 ${past} 지난 필름이에요.` : '아직 기한이 남은 필름이에요.'}>
        <Group><Field label="유통기한"><DateInput value={date} onChange={setDate} /></Field></Group>
      </Section>
      {roll.filmExpiresAt ? <Group><Row onPress={async () => { await db.rolls.update(roll.id, { filmExpiresAt: undefined }); onClose() }}><RowText color="#c0392b">유통기한 지우기</RowText></Row></Group> : null}
    </Sheet>
  )
}

function LabEditSheet({ roll, onClose }: { roll: Roll; onClose: () => void }) {
  const [lab, setLab] = useState(roll.lab ?? '')
  const save = async () => {
    rememberLab(lab)
    await db.rolls.update(roll.id, { lab: lab.trim() || undefined })
    onClose()
  }
  return (
    <Sheet title="현상" onClose={onClose} right={<SheetBtn label="저장" accent onPress={save} />}>
      <Section foot={roll.status === 'imported' ? '사진 속 현상 정보도 바꿔요.' : undefined}>
        <Group><LabField value={lab} onChange={setLab} /></Group>
      </Section>
    </Sheet>
  )
}

async function syncPhotoMeta(rollId: string, toast: (m: string) => void) {
  const n = await refreshRollPhotoMeta(rollId)
  if (!n) return
  const drive = driveConnected()
  // 갤러리에 저장해 둔 사진도 새 정보의 사진으로 바꿔 넣는다
  const g = await replaceInGallery(await rollImageFiles(rollId)).catch(() => 0)
  toast(`사진 정보도 바꿨어요 (${n}장)${g ? ` · 갤러리 ${g}장도 바꿨어요` : ''}${drive ? '. 드라이브에도 새로 올려요' : ''}`)
  if (drive) void syncPhotosToDrive(undefined, false).catch(() => {})
}
