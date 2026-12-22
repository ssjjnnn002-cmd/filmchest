// 웹 pages/ImportFlow.tsx
import { useEffect, useMemo, useState } from 'react'
import { Image, ScrollView, View } from 'react-native'
import { Text } from '../text'
import { db } from '../data'
import { useLiveQuery } from '../store'
import { useNav } from '../App'
import type { Roll } from '../core/types'
import { uid, lensIdAt } from '../core/types'
import { allFilms, filmDisplayName } from '../core/films'
import { isZipFile, reversedSet, type ScanResult } from '../core/zip'
import { readScanner } from '../core/exif'
import { buildTimeline, locationGap, type FrameInfo } from '../core/timeline'
import { exposureText, meterAlignLimit, meterAlignText, meterFrameTitle, meterShotsInScan, meterShotAt } from '../core/meter'
import { bytesText, cameraName, fmtDay, rollCameraFormat, rollFilm, rollFilmName, rollTitle } from '../core/display'
import { Btn, Canister, DateInput, Empty, EmptyText, Field, Footnote, Group, Progress, Row, RowText, Section, Select, Spinner, Sub, Toggle, StepRow } from '../kit'
import { PUSH_MS, Sheet, SheetBtn } from '../overlay'
import type { PickedFile } from '../pick'
import { importScans, readFiles } from '../scan'
import { DarkroomSave } from '../Darkroom'
import { clearFolder, removeFile } from '../files'
import { RollRow } from '../RollRow'
import { galleryMessage, RollGalleryButton, saveRollToGallery } from '../GallerySave'
import { rollGalleryIds, savedAlbumName } from '../gallery'
import { Icon } from '../icons'
import { useTheme } from '../theme'
import { gapText, LabField, LocationGap, rememberLab } from './Editors'
import { features } from '../core/features'
import { suggestRolls } from '../core/rollMatch'
import { nameHints, type NameHints } from '../core/nameHints'
import { ScanStrip } from './ScanStrip'

type Phase = 'analyzing' | 'pick' | 'confirm' | 'saving' | 'done' | 'error'


export function ImportFlow({ files, rollId, onClose }: { files: PickedFile[]; rollId?: string; onClose: () => void }) {
  const c = useTheme()
  const nav = useNav()
  const rolls = useLiveQuery(() => db.rolls.toArray(), []) ?? []
  const [phase, setPhase] = useState<Phase>('analyzing')
  const [scan, setScan] = useState<ScanResult>()
  const [setIndex, setSetIndex] = useState(0)
  const [roll, setRoll] = useState<Roll>()
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  /** 암실 저장 효과: 컷 이미지와 다 됐는지, 다 되면 넘어갈 곳 */
  const [darkroom, setDarkroom] = useState<{ frames: string[]; finished: boolean; label?: string; then?: () => void }>()
  // 가져온 파일 이름 (폴더면 폴더 이름, 여러 개면 "첫 이름 외 n개")
  const folderName = files[0]?.name.includes('/') ? files[0].name.split('/')[0] : undefined
  const fileName = folderName || (files.length > 1 ? `${files[0].name} 외 ${files.length - 1}개` : files[0]?.name)
  const hints = useMemo(() => nameHints([folderName, ...files.map((f) => f.name.split('/').pop() ?? f.name)].filter((n): n is string => !!n)), [files, folderName])
  const [error, setError] = useState<string>()
  const [thumbs, setThumbs] = useState<string[]>([])
  const [quick, setQuick] = useState(false)

  useEffect(() => {
    // 창이 올라오는 동안은 쉬었다가 읽는다 (같이 하면 창이 끊기며 올라온다)
    new Promise((r) => setTimeout(r, PUSH_MS)).then(() => readFiles(files, setProgress)).then(async (r) => {
      setScan(r)
      const pre = rollId ? await db.rolls.get(rollId) : undefined
      setRoll(pre)
      setPhase(pre ? 'confirm' : 'pick')
      // 안드로이드가 그릴 수 있는 사진만 미리보기 (TIFF 제외)
      setThumbs(r.primary.files.slice(0, 12).filter((f) => !/^tiff?$/.test(f.type)).map((f) => f.uri))
    }).catch((e: Error) => { setError(e.message || 'zip 파일을 열 수 없어요.'); setPhase('error') })
  }, [files, rollId])

  const sets = scan ? [scan.primary, ...scan.alternatives] : []
  const set = sets[setIndex]
  const scanner = useMemo(() => (set ? readScanner(set.files[0].head).name : undefined), [set])
  const order: Record<string, number> = { atLab: 0, finished: 1, loaded: 2 }
  const candidates = rolls.filter((r) => !r.deletedAt && r.status !== 'imported').sort((a, b) => order[a.status] - order[b.status] || b.loadedAt - a.loadedAt)

  // 파일 이름과 맞을 것 같은 롤 (맨 위에 '추천'으로, 아이폰과 같음)
  const cameras = useLiveQuery(() => db.cameras.toArray(), []) ?? []
  const best = useMemo(() => {
    const ids = suggestRolls([folderName, ...files.map((f) => f.name.split('/').pop() ?? f.name)].filter((n): n is string => !!n).slice(0, 5), hints, candidates.map((r) => ({
      id: r.id, filmId: r.filmId, model: cameras.find((x) => x.id === r.cameraId)?.model ?? r.cameraModel, places: r.locations.map((l) => l.name), lab: r.lab,
      from: Math.min(r.loadedAt, ...r.days.map((d) => d.startedAt)), to: r.droppedAt ?? r.finishedAt ?? Date.now(),
    })))
    return ids.map((id) => candidates.find((r) => r.id === id)!)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rolls, cameras, hints])
  const groups = ([['추천', best], ...([['atLab', '현상 맡김'], ['finished', '촬영 완료'], ['loaded', '촬영 중']] as const).map(([st, title]) => [title, candidates.filter((r) => r.status === st && !best.includes(r))] as const)] as const).filter(([, list]) => list.length)

  const save = async (meterOffset = 0, reversed = false) => {
    if (!roll || !set) return
    setPhase('saving')
    setProgress({ done: 0, total: set.files.length })
    setDarkroom({ frames: (reversed ? reversedSet(set) : set).files.map((f) => f.uri), finished: false })
    try {
      const camera = roll.cameraId ? await db.cameras.get(roll.cameraId) : undefined
      const lensMap = new Map((await db.lenses.toArray()).map((l) => [l.id, l]))
      // 상세 기록한 컷은 그 컷에 끼운 렌즈
      const lensAt = (frame: number) => { const id = meterShotAt(roll.meterShots, frame, meterOffset)?.lensId ?? lensIdAt(roll, frame); return id ? lensMap.get(id) : undefined }
      // 프리와인딩: 마지막 파일이 1번 컷
      // 다시 불러온 롤이면 갤러리에 넣어 둔 예전 사진 (새 사진으로 바꾼다)
      const old = await rollGalleryIds(roll.id)
      const updated = await importScans(reversed ? reversedSet(set) : set, roll, camera, lensAt, (p) => setProgress({ done: Math.floor(p.done * 0.7), total: p.total }), meterOffset, true)
      // 다 풀어 쓴 zip 사본을 먼저 지워 갤러리에 넣을 자리를 만든다
      for (const f of files) if (/\/(picked|incoming)\//.test(f.uri) && isZipFile({ name: f.name, type: f.mimeType })) removeFile(f.uri)
      setRoll(updated)
      // 이어서 갤러리에도 넣는다 (따로 누르지 않아도 되게, 아이폰과 같음). 못 넣어도 롤은 저장돼 있고, 롤 화면에서 다시 할 수 있다
      const message = await saveRollToGallery(updated.id, rollTitle(updated, camera), old, (done, total) => setProgress({ done: Math.floor(total * 0.7 + done * 0.3 + 0.001), total }))
        .then(galleryMessage, () => '롤 보관함에 기록했어요. 갤러리에는 넣지 못했어요')
      // 불이 켜지면 롤 화면으로
      setDarkroom((d) => d && { ...d, finished: true, then: () => { clearFolder('scan-tmp'); nav.toast(message); nav.showRoll(updated.id); onClose() } })
    } catch (e) {
      clearFolder('scan-tmp')
      setDarkroom(undefined)
      setError(`저장하지 못했어요. 기기 저장 공간이 부족할 수 있어요. (${(e as Error).message})`)
      setPhase('error')
    }
  }

  const saveCamera = useLiveQuery(() => (roll?.cameraId ? db.cameras.get(roll.cameraId) : undefined), [roll?.cameraId])

  return (
    <Sheet title="스캔 불러오기" onClose={phase === 'saving' ? () => {} : onClose} left={phase === 'saving' ? <View /> : <SheetBtn label="취소" onPress={onClose} />}>
      {phase === 'analyzing' ? (
        <Empty icon="" title="">
          <Spinner /><EmptyText>스캔 파일 확인 중</EmptyText>
          {progress.total > 1 ? <View style={{ alignSelf: 'stretch', paddingHorizontal: 8 }}><Progress done={progress.done} total={progress.total} /></View> : null}
          {progress.total > 1 ? <EmptyText>{progress.done} / {progress.total}</EmptyText> : null}
        </Empty>
      ) : null}
      {phase === 'error' ? <Empty icon="" title="불러오지 못했어요"><EmptyText>{error}</EmptyText></Empty> : null}

      {scan && phase === 'pick' ? (
        <>
          <Summary name={fileName} folder={!!folderName} thumbs={thumbs} count={scan.primary.files.length} scanner={scanner} foot={candidates.length > 0 ? '어느 롤의 사진인지 골라 주세요.' : undefined} />
          {groups.map(([title, list]) => (
            <Section key={title} title={title}>
              <Group inset={118}>
                {list.map((r) => <Row key={r.id} onPress={() => { setRoll(r); setPhase('confirm') }}><RollRow roll={r} /></Row>)}
              </Group>
            </Section>
          ))}
          <Section foot={candidates.length === 0 ? '기록해 둔 롤이 없어요. 필름과 카메라만 고르면 돼요.' : undefined}>
            <Group>
              <Row onPress={() => setQuick(true)}><Icon name="plus" size={22} color={c.safelight} /><RowText color={c.safelight}>새 롤로 저장</RowText></Row>
            </Group>
          </Section>
        </>
      ) : null}

      {roll && set && phase === 'confirm' ? (
        <Confirmation roll={roll} sets={sets} setIndex={setIndex} onSetIndex={setSetIndex}
          onChangeRoll={rollId ? undefined : () => setPhase('pick')} onRoll={setRoll} onSave={save} />
      ) : null}

      {phase === 'saving' ? (
        <Empty icon="" title="사진에 촬영 정보 기록 중">
          <View style={{ alignSelf: 'stretch', paddingHorizontal: 8 }}><Progress done={progress.done} total={progress.total} /></View>
          <EmptyText>{progress.done} / {progress.total}</EmptyText>
        </Empty>
      ) : null}

      {darkroom ? <DarkroomSave frames={darkroom.frames} done={progress.done} total={progress.total} finished={darkroom.finished} onLightsOn={() => darkroom.then?.()} /> : null}

      {phase === 'done' && roll ? (
        <Empty icon="" title={`${roll.frameCount}장 기록 완료`}>
          <View style={{ marginBottom: 4 }}><Canister film={rollFilm(roll)} size={110} /></View>
          <EmptyText>롤 보관함에 기록했어요. 갤러리 앱에서도 볼 수 있어요.</EmptyText>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            <RollGalleryButton rollId={roll.id} title={rollTitle(roll, saveCamera)} onToast={nav.toast} />
            <Btn label="롤 보기" onPress={() => { onClose(); nav.setTab('rolls'); nav.push({ type: 'roll', id: roll.id }, 'rolls') }} />
          </View>
        </Empty>
      ) : null}

      {quick ? <QuickRoll hints={hints} onClose={() => setQuick(false)} onCreate={(r) => { setQuick(false); setRoll(r); setPhase('confirm') }} /> : null}
    </Sheet>
  )
}

function Summary({ name, folder, thumbs, count, scanner, foot }: { name?: string; folder?: boolean; thumbs: string[]; count: number; scanner?: string; foot?: string }) {
  const c = useTheme()
  return (
    <Section foot={foot}>
      <Group>
        <View style={{ paddingVertical: 12, paddingHorizontal: 16, gap: 10 }}>
          {name ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <Icon name={folder ? 'folder' : 'zip'} size={24} color={c.safelight} />
              <Text numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1, fontSize: 15, fontWeight: '600', color: c.ink }}>{name}</Text>
            </View>
          ) : null}
          {thumbs.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 6, gap: 4, backgroundColor: c.filmBase }}>
              {thumbs.map((u, i) => <Image key={i} resizeMethod="resize" source={{ uri: u }} style={{ width: 66, height: 44 }} resizeMode="cover" />)}
            </ScrollView>
          ) : null}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}><Icon name="photos" size={22} color={c.muted} /><Text style={{ fontSize: 15, color: c.muted }}>{count}장</Text></View>
            {scanner ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, flexShrink: 1 }}><Icon name="scanner" size={22} color={c.muted} /><Text numberOfLines={1} style={{ fontSize: 15, color: c.muted, flexShrink: 1 }}>{scanner}</Text></View> : null}
          </View>
        </View>
      </Group>
    </Section>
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
  const c = useTheme()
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
  const album = savedAlbumName(roll.id)
  const line = (label: string, value: string, key?: string) => <Row key={key ?? label} static value={value}><RowText>{label}</RowText></Row>
  return (
    <>
      <Section>
        <Group inset={102}>
          <Row static>
            <Canister film={rollFilm(roll)} format={rollCameraFormat(camera, roll)} size={72} />
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>{rollFilmName(roll)}</Text>
              <Text style={{ fontSize: 15, color: c.muted }}>{[cameraName(camera, roll), lens?.model].filter(Boolean).join(' + ')}</Text>
              {roll.lab ? <Sub small>{roll.lab}</Sub> : null}
            </View>
          </Row>
          {onChangeRoll ? <Row onPress={onChangeRoll}><Text style={{ flex: 1, fontSize: 13, color: c.safelight }}>다른 롤 선택</Text></Row> : null}
        </Group>
      </Section>
      <Section title={`사진 ${count}장`}>
        <Group><ScanStrip files={(reversed ? reversedSet(sets[setIndex]) : sets[setIndex]).files} /></Group>
      </Section>
      {sets.length > 1 ? (
        <Section title="저장할 파일">
          <Group>
            {sets.map((s, i) => (
              <Row key={i} onPress={() => onSetIndex(i)}>
                <RowText>{s.label} · {s.files.length}장 · {bytesText(s.totalBytes)}</RowText>
                {i === setIndex ? <Text style={{ color: c.safelight, fontSize: 17 }}>✓</Text> : null}
              </Row>
            ))}
          </Group>
        </Section>
      ) : null}
      {count > 1 ? (
        <Section foot={reversed ? '마지막 사진이 1번 컷이 돼요. 프리와인딩 카메라로 찍은 롤이에요.' : camera?.prewind ? '이 카메라는 프리와인딩으로 설정돼 있어요.' : '프리와인딩 카메라로 찍었으면 켜 주세요.'}>
          <Group><Toggle label="거꾸로 가져오기" value={reversed} onChange={setRev} /></Group>
        </Section>
      ) : null}
      <ExposureMap roll={roll} count={count} offset={offset} onOffset={setOffset} />
      <Section title="촬영일">
        <Group>
          {unknownDate
            ? line('알 수 없음', '원본 날짜 유지')
            : ranges(timeline, (f) => fmtDay(f.date)).map((r) => line(r.label, r.frames, r.label + r.frames))}
        </Group>
      </Section>
      {count > 0 ? (
        <Section title="장소" warn={!!gap} foot={gap ? gapText(gap) : undefined}>
          <Group>
            {ranges(timeline, (f) => f.location?.name || '기록 없음').map((r) => line(r.label, r.frames, r.label + r.frames))}
            {line('위치가 들어가는 사진', `${count}장 중 ${located}장`)}
            {gap ? <LocationGap row roll={roll} count={count} onSaved={(p) => onRoll({ ...roll, ...p })} /> : null}
          </Group>
        </Section>
      ) : null}
      {outOfRange ? <Section><Group><Row static><Text style={{ flex: 1, fontSize: 13, color: c.warn }}>'{outOfRange.name}'는 {outOfRange.startFrame}번부터로 기록했는데 스캔은 {count}장이에요.</Text></Row></Group></Section> : null}
      <Section foot={`갤러리 앱의 '${album ?? `필름함 ${rollTitle(roll, camera)}`}' 앨범에 촬영 순서대로 저장돼요.`} style={{ marginTop: 24 }}>
        <Btn label={`갤러리에 ${count}장 저장`} kind="primary" size="save" block onPress={() => onSave(offset, reversed)} />
      </Section>
    </>
  )
}

function ExposureMap({ roll, count, offset, onOffset }: { roll: Roll; count: number; offset: number; onOffset: (n: number) => void }) {
  const c = useTheme()
  const matched = meterShotsInScan(roll.meterShots, count, offset)
  const recorded = roll.meterShots?.length ?? 0
  if (!recorded) return null
  const nudge = (d: number) => onOffset(Math.min(meterAlignLimit, Math.max(-meterAlignLimit, offset + d)))
  return (
    <Section title="노출" foot={features.frameShift ? `${meterAlignText(offset)} 현상소 번호가 다르면 한 칸씩 옮기세요. 기록 없는 칸은 비워요.` : '같은 번호의 사진에 붙어요. 기록 없는 칸은 비워요.'}>
      <Group>
        {features.frameShift ? <StepRow label="번호 맞추기" value={offset > 0 ? `+${offset}` : String(offset)} lowDone={offset <= -meterAlignLimit} highDone={offset >= meterAlignLimit} onStep={nudge} /> : null}
        {matched.map((s) => (
          <Row key={s.pos} static value={exposureText(s)}>
            <RowText sub={`상세 기록 ${meterFrameTitle(s.pos, !!roll.meterPrewind)}`}>{s.pos + offset}번 사진</RowText>
          </Row>
        ))}
      </Group>
      {recorded > matched.length ? (
        <Footnote warn>기록 {recorded}장 중 {recorded - matched.length}장은 이 맞춤에서는 사진 밖에 있어요.</Footnote>
      ) : null}
    </Section>
  )
}

/** 미리 기록하지 않은 롤을 즉석에서 */
function QuickRoll({ hints, onClose, onCreate }: { hints?: NameHints; onClose: () => void; onCreate: (r: Roll) => void }) {
  const cameras = useLiveQuery(() => db.cameras.orderBy('sortOrder').filter((x) => !x.deletedAt).toArray(), []) ?? []
  const [cameraId, setCameraId] = useState('')
  // 파일 이름에 날짜·필름이 있으면 미리 넣는다
  const [filmId, setFilmId] = useState(hints?.filmId ?? allFilms()[0].id)
  const [date, setDate] = useState(hints?.date ?? Date.now())
  const [place, setPlace] = useState('')
  const [lab, setLab] = useState('')
  const create = async () => {
    rememberLab(lab)
    const camera = cameras.find((x) => x.id === cameraId)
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
    <Sheet title="새 롤" onClose={onClose} right={<SheetBtn label="다음" accent onPress={create} />}>
      <Section><Group>
        <Field label="카메라">
          <Select value={cameraId} title="카메라" onChange={setCameraId}
            options={[['', '알 수 없음'], ...cameras.map((x): [string, string] => [x.id, `${x.brand} ${x.model}`])]} />
        </Field>
        <Field label="필름">
          <Select value={filmId} title="필름" onChange={setFilmId} options={allFilms().map((f): [string, string] => [f.id, filmDisplayName(f)])} />
        </Field>
        <Field label="촬영일"><DateInput value={date} onChange={setDate} /></Field>
        <Field label="장소 (선택)" value={place} onChangeText={setPlace} />
        <LabField value={lab} onChange={setLab} />
      </Group></Section>
    </Sheet>
  )
}
