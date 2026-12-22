// 웹 pages/ArchiveImport.tsx — 예전에 찍어 스캔본을 받아 둔 롤을 롤 보관함에 넣는다. 모르는 정보는 '알 수 없음'.
import { useEffect, useRef, useState } from 'react'
import { FlatList, Image, Pressable, useWindowDimensions, View } from 'react-native'
import { Text } from '../text'
import { db } from '../data'
import { useLiveQuery } from '../store'
import { useNav } from '../App'
import type { GeoPoint, Roll } from '../core/types'
import { uid } from '../core/types'
import { allFilms, filmDisplayName, filmFromText } from '../core/films'
import { nameHints } from '../core/nameHints'
import { isZipFile, previewZip, reversedSet } from '../core/zip'
import { Btn, DateInput, Empty, EmptyText, Field, Footnote, Group, Progress, Row, RowText, Section, Select, Sub, Toggle } from '../kit'
import { FullModal, Sheet, SheetBtn } from '../overlay'
import { readBytes } from '../files'
import { pickFiles, pickFolder, type PickedFile } from '../pick'
import { importScans, readFiles } from '../scan'
import { useTheme } from '../theme'
import { LabField, MemoInput, PlacePicker, rememberLab } from './Editors'

export function ArchiveImport({ onClose, presetFile, presetFiles, stepLabel, onSaved }: {
  onClose: () => void
  presetFile?: PickedFile
  /** 공유로 받은 사진 묶음 (한 롤) */
  presetFiles?: PickedFile[]
  stepLabel?: string
  onSaved?: (rollId: string) => void
}) {
  const c = useTheme()
  const nav = useNav()
  const cameras = useLiveQuery(() => db.cameras.orderBy('sortOrder').filter((x) => !x.deletedAt).toArray(), []) ?? []
  const [files, setFiles] = useState<PickedFile[]>(presetFile ? [presetFile] : presetFiles ?? [])
  const [cameraId, setCameraId] = useState('')
  const [filmId, setFilmId] = useState('')
  const [dateKnown, setDateKnown] = useState(false)
  const [date, setDate] = useState(Date.now())
  const [place, setPlace] = useState('')
  const [point, setPoint] = useState<GeoPoint>()
  const [lab, setLab] = useState('')
  const [memo, setMemo] = useState('')
  const [progress, setProgress] = useState<{ done: number; total: number }>()
  const [error, setError] = useState<string>()
  const [thumbs, setThumbs] = useState<string[]>([])
  const [viewing, setViewing] = useState<number>()
  const guessed = useRef({ film: false, date: false })
  // 거꾸로 가져오기: 고르지 않았으면 고른 카메라 설정(프리와인딩)을 따른다
  const [rev, setRev] = useState<boolean>()
  const reversed = rev ?? !!cameras.find((x) => x.id === cameraId)?.prewind
  // 고른 파일·zip·폴더 이름. 폴더는 폴더 이름, 여러 개면 "첫 이름 외 n개"
  const folderName = files[0]?.name.includes('/') ? files[0].name.split('/')[0] : undefined
  const pickedName = folderName || (files.length === 1 ? files[0].name : files.length > 1 ? `${files[0].name} 외 ${files.length - 1}개` : undefined)

  // 이름에 날짜·필름이 있으면 비어 있는 칸에 미리 넣는다 (고친 값은 덮지 않는다)
  useEffect(() => {
    const storedCopy = (n: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(n)
    const names = [folderName, ...files.map((f) => f.name.split('/').pop() ?? f.name)].filter((n): n is string => !!n && !storedCopy(n))
    const h = nameHints(names)
    if (h.filmId && !guessed.current.film) { guessed.current.film = true; setFilmId((cur) => cur || h.filmId!) }
    if (h.date !== undefined && !guessed.current.date) { guessed.current.date = true; setDateKnown((known) => { if (!known) setDate(h.date!); return true }) }
  }, [files, folderName])

  useEffect(() => {
    const file = presetFile ?? files.find((f) => isZipFile({ name: f.name, type: f.mimeType }))
    if (!file) { setThumbs([]); return }
    let cancel = false
    readBytes(file.uri).then((data) => previewZip(data)).then(({ paths, thumbs: next }) => {
      if (cancel) return
      setThumbs(next)
      const folders = [...new Set(paths.map((p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')).filter(Boolean))]
      const storedCopy = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(file.name)
      const guess = (storedCopy ? undefined : filmFromText(file.name)) ?? filmFromText(folders.join('\n'))
      if (guess) setFilmId((cur) => cur || guess)
    }).catch(() => { if (!cancel) setThumbs([]) })
    return () => { cancel = true }
  }, [presetFile, files])

  const save = async () => {
    setError(undefined)
    try {
      setProgress({ done: 0, total: 0 })
      const scan = await readFiles(files)
      rememberLab(lab)
      const camera = cameras.find((x) => x.id === cameraId)
      const roll: Roll = {
        id: uid(), cameraId: camera?.id, cameraBrand: camera?.brand, cameraModel: camera?.model, cameraFormat: camera?.format, cameraFixedLens: camera?.fixedLens,
        filmId, status: 'atLab', loadedAt: dateKnown ? date : Date.now(),
        days: dateKnown ? [{ id: uid(), startedAt: date, startFrame: 1 }] : [],
        locations: place.trim() || point ? [{ id: uid(), startFrame: 1, name: place.trim(), point }] : [],
        lab: lab.trim() || undefined, note: memo.trim() || undefined, favorite: false, isArchive: true,
      }
      await db.rolls.add(roll)
      await importScans(reversed ? reversedSet(scan.primary) : scan.primary, roll, camera, () => undefined, setProgress)
      nav.toast(`${scan.primary.files.length}장을 롤 보관함에 넣었어요`)
      if (onSaved) onSaved(roll.id)
      else { nav.showRoll(roll.id); onClose() }
    } catch (e) {
      setProgress(undefined)
      setError(`가져오지 못했어요. (${(e as Error).message})`)
    }
  }

  const busy = !!progress
  return (
    <Sheet title={stepLabel ? `기존 롤 ${stepLabel}` : '기존 롤 가져오기'} onClose={busy ? () => {} : onClose} left={busy ? <View /> : undefined}
      right={<SheetBtn label="가져오기" accent disabled={!files.length || busy} onPress={save} />}>
      {busy ? (
        <Empty icon="" title="가져오는 중">
          <View style={{ alignSelf: 'stretch', paddingHorizontal: 8 }}><Progress done={progress.done} total={progress.total} /></View>
          <EmptyText>{progress.done} / {progress.total || '…'}</EmptyText>
        </Empty>
      ) : (
        <>
          <Section title="사진" foot={presetFile ? '사진을 보고 카메라와 필름을 채워 주세요. 이름에 날짜나 필름이 있으면 미리 넣어 둬요. 닫아도 대기열에 남아요.' : '다 고른 뒤 \'선택\'을 눌러야 들어와요. 파일명 순서대로 컷 번호가 붙어요. 이름에 날짜나 필름이 있으면 미리 넣어 둬요.'}>
            <Group>
              {presetFile || presetFiles?.length ? (
                <Row static><RowText>{presetFile ? presetFile.name : `공유한 사진 ${presetFiles!.length}장`}</RowText></Row>
              ) : [
                <Row key="files" onPress={async () => { const f = await pickFiles(['image/*', 'application/zip', 'application/x-zip-compressed', 'application/octet-stream']); if (f.length) setFiles(f) }}>
                  <RowText color={c.safelight}>사진 또는 zip 고르기</RowText>
                </Row>,
                <Row key="folder" onPress={async () => { const f = await pickFolder(); if (f.length) setFiles(f) }}>
                  <RowText color={c.safelight}>폴더 통째로 고르기</RowText>
                </Row>,
                pickedName ? <Row key="count" static><RowText>{pickedName}</RowText><Sub>{files.length}개</Sub></Row> : null,
              ]}
            </Group>
            {thumbs.length > 0 ? (
              // 전부 보여 주고, 눌러서 한 장씩 크게 본다 (웹과 같음)
              <View style={{ marginTop: 8 }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 5, borderRadius: 12, backgroundColor: '#111' }}>
                  {thumbs.map((src, i) => (
                    <Pressable key={i} onPress={() => setViewing(i)} style={{ width: '32.4%', aspectRatio: 3 / 2, borderRadius: 6, overflow: 'hidden', backgroundColor: '#1c1c1c' }}>
                      <Image source={{ uri: src }} style={{ width: '100%', height: '100%' }} resizeMode="cover" resizeMethod="resize" />
                      <Text style={{ position: 'absolute', left: 4, bottom: 4, paddingHorizontal: 6, borderRadius: 99, overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.5)', color: '#fff', fontSize: 11, fontWeight: '600' }}>{i + 1}</Text>
                    </Pressable>
                  ))}
                </View>
                <Footnote>사진 {thumbs.length}장</Footnote>
              </View>
            ) : null}
            {viewing !== undefined ? <PreviewPager uris={thumbs} start={viewing} onClose={() => setViewing(undefined)} /> : null}
          </Section>
          {presetFile ? <View style={{ alignItems: 'flex-start', marginTop: -8 }}><Btn label="나중에 이어하기" onPress={onClose} /></View> : null}

          <Section foot={`${reversed ? '마지막 사진이 1번 컷이 돼요. ' : ''}${!dateKnown ? '촬영일을 알 수 없음으로 두면 사진에 원래 들어 있던 날짜를 그대로 둬요.' : ''}` || undefined}>
            <Group>
              <Field label="카메라">
                <Select value={cameraId} title="카메라" onChange={(v) => { setCameraId(v); setRev(undefined) }}
                  options={[['', '알 수 없음'], ...cameras.map((x): [string, string] => [x.id, `${x.brand} ${x.model}`])]} />
              </Field>
              <Toggle label="거꾸로 가져오기" value={reversed} onChange={setRev} />
              <Field label="필름">
                <Select value={filmId} title="필름" onChange={setFilmId}
                  options={[['', '알 수 없음'], ...allFilms().map((f): [string, string] => [f.id, filmDisplayName(f)])]} />
              </Field>
              <Toggle label="촬영일 알아요" value={dateKnown} onChange={setDateKnown} />
              {dateKnown ? <Field label="촬영일"><DateInput value={date} onChange={setDate} /></Field> : null}
            </Group>
          </Section>

          <PlacePicker name={place} point={point} onChange={(n, p) => { setPlace(n); setPoint(p) }} />

          <Section>
            <Group>
              <LabField value={lab} onChange={setLab} />
              <View>
                <View style={{ paddingTop: 8, paddingHorizontal: 18 }}><Sub>메모</Sub></View>
                <MemoInput value={memo} onChange={setMemo} />
              </View>
            </Group>
          </Section>
          {error ? <Footnote warn>{error}</Footnote> : null}
        </>
      )}
    </Sheet>
  )
}

/** 미리보기를 눌렀을 때: 한 장씩 크게, 옆으로 넘겨 본다 (웹 PreviewPager와 같음) */
function PreviewPager({ uris, start, onClose }: { uris: string[]; start: number; onClose: () => void }) {
  const { width, height } = useWindowDimensions()
  const [page, setPage] = useState(start)
  return (
    <FullModal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <FlatList data={uris} horizontal pagingEnabled initialScrollIndex={start} keyExtractor={(_, i) => String(i)}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })} showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
          renderItem={({ item }) => <Image source={{ uri: item }} style={{ width, height }} resizeMode="contain" />} />
        <View style={{ position: 'absolute', top: 44, left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>{page + 1} / {uris.length}</Text>
          <Pressable onPress={onClose} style={{ paddingHorizontal: 16, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontSize: 16, fontWeight: '600' }}>닫기</Text>
          </Pressable>
        </View>
      </View>
    </FullModal>
  )
}
