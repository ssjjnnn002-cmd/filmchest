// 웹 pages/Pending.tsx
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Text } from '../text'
import { db, kept } from '../data'
import { useLiveQuery } from '../store'
import { useNav } from '../App'
import { isSelfDev, type Roll } from '../core/types'
import { Btn, Empty, Footnote, Group, Row, RowText, Section, Sub } from '../kit'
import { Icon } from '../icons'
import { GlassBtn, Page } from '../page'
import { Confirm, Sheet } from '../overlay'
import { keepZips } from '../files'
import { pickFiles } from '../pick'
import { RollRow } from '../RollRow'
import { useTheme } from '../theme'
import { LabDropOff } from './Editors'
import { ArchiveImport } from './ArchiveImport'
import { isZipFile } from '../core/zip'
import { SettingsButton } from './Settings'

const scanTypes = ['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'image/*']

export function Pending() {
  const c = useTheme()
  const nav = useNav()
  const rolls = useLiveQuery(() => (db.rolls.where('status').anyOf(['finished', 'atLab']).reverse().sortBySync('loadedAt')).filter(kept), []) ?? []
  const [dropOff, setDropOff] = useState<Roll>()
  const archiveChoice = useArchiveChoice()
  const [clearQueue, setClearQueue] = useState(false)
  const atLab = rolls.filter((r) => r.status === 'atLab')
  // 자가현상은 맡긴 롤과 따로 묶는다
  const developing = [{ title: '현상 맡김', rolls: atLab.filter((r) => !isSelfDev(r)) }, { title: '자가현상', rolls: atLab.filter(isSelfDev) }].filter((g) => g.rolls.length)
  const finished = rolls.filter((r) => r.status === 'finished')

  return (
    <Page title="현상 스캔" left={<SettingsButton />} actions={<GlassBtn icon="plus" label="기존 롤 가져오기" onPress={archiveChoice.open} />}>

      {nav.zipQueue.length > 0 ? (
        <Section title={`가져오기 대기열 · ${nav.zipQueue.length}`} foot="닫아도 여기 남아요. 줄을 누르면 이어서 입력해요."
          right={<Pressable onPress={() => setClearQueue(true)}><Text style={{ color: c.danger, fontSize: 15, fontWeight: '600' }}>모두 비우기</Text></Pressable>}>
          <Group>
            {nav.zipQueue.map((job) => (
              <Row key={job.id} static>
                <Pressable style={{ flex: 1, minWidth: 0 }} onPress={() => nav.resumeZip(job.id)}>
                  <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: '700', color: c.ink }}>{job.file.name}</Text>
                  <Sub>{job.index} / {job.total}{nav.activeZipId === job.id ? ' · 지금' : ''}</Sub>
                </Pressable>
                <Pressable accessibilityLabel={`${job.file.name} 대기열에서 삭제`} onPress={() => nav.dropZip(job.id)}
                  style={({ pressed }) => ({ width: 36, height: 36, borderRadius: 18, backgroundColor: `${c.danger}1F`, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 0.88 : 1 }] })}>
                  <Icon name="trash" size={19} color={c.danger} />
                </Pressable>
              </Row>
            ))}
          </Group>
        </Section>
      ) : null}
      {clearQueue ? (
        <Confirm message={`대기열의 zip ${nav.zipQueue.length}개를 모두 지울까요?`} action="모두 지우기"
          onCancel={() => setClearQueue(false)}
          onConfirm={() => { nav.zipQueue.forEach((job) => nav.dropZip(job.id)); setClearQueue(false) }} />
      ) : null}

      <Group>
        <Row onPress={async () => { const f = await pickFiles(scanTypes); if (!f.length) return; if (f.every((x) => isZipFile({ name: x.name, type: x.mimeType }))) nav.receiveZips(f); else nav.importScans(f) }}>
          <Icon name="zip" size={24} color={c.safelight} /><RowText color={c.safelight}>zip 파일 열기</RowText>
        </Row>
      </Group>
      <View style={{ marginTop: 8 }}><Footnote>현상소에서 받은 zip을 고르세요. 사진 여러 장을 골라도 돼요. 다 고른 뒤 '선택'을 눌러야 들어와요.</Footnote></View>

      {developing.map((g) => (
        <Section key={g.title} title={`${g.title} · ${g.rolls.length}`}>
          <Group>
            {g.rolls.map((r) => (
              // 옆에 두면 이름이 잘려서 버튼은 아래에 넓게 (아이폰·웹과 같음)
              <Row key={r.id} static>
                <View style={{ flex: 1, minWidth: 0, gap: 19, paddingTop: 2 }}>
                  <Pressable onPress={() => nav.push({ type: 'roll', id: r.id })} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><RollRow roll={r} /><Icon name="chev" size={18} color={c.faint} /></Pressable>
                  <ScanButton rollId={r.id} label="불러오기" wide />
                </View>
              </Row>
            ))}
          </Group>
        </Section>
      ))}

      {finished.length > 0 ? (
        <Section title={`촬영 완료 · ${finished.length}`}>
          <Group>
            {finished.map((r) => (
              // 옆에 두면 이름이 잘려서 버튼은 아래에 넓게 (아이폰·웹과 같음)
              <Row key={r.id} static>
                <View style={{ flex: 1, minWidth: 0, gap: 19, paddingTop: 2 }}>
                  <Pressable onPress={() => nav.push({ type: 'roll', id: r.id })} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><RollRow roll={r} /><Icon name="chev" size={18} color={c.faint} /></Pressable>
                  <Btn label="현상 방법 고르기" kind="soft" size="small" block onPress={() => setDropOff(r)} />
                </View>
              </Row>
            ))}
          </Group>
        </Section>
      ) : null}

      {atLab.length + finished.length + nav.zipQueue.length === 0 ? <Empty icon="stack" title="현상할 롤이 없어요" /> : null}

      {dropOff ? <LabDropOff roll={dropOff} onClose={() => setDropOff(undefined)} /> : null}
      {archiveChoice.sheets}
    </Page>
  )
}

export function ScanButton({ rollId, label = '스캔 불러오기', big, wide, row }: { rollId: string; label?: string; big?: boolean; wide?: boolean; row?: boolean }) {
  const nav = useNav()
  const pick = async () => {
    const f = await pickFiles(scanTypes)
    if (f.length) nav.importScans(f, rollId)
  }
  if (row) return <Row accent onPress={() => { void pick() }}>{label}</Row>
  return (
    <Btn label={label} kind="primary" size={big ? 'stack' : 'small'} block={big || wide} onPress={() => { void pick() }} />
  )
}

/** 기존 롤 가져오기 (한 롤 / 여러 롤). 현상 스캔·롤 보관함 오른쪽 위 + 에서 같은 창 (웹 ArchiveImportButton과 같음) */
export function useArchiveChoice() {
  const c = useTheme()
  const nav = useNav()
  const [archive, setArchive] = useState(false)
  const [choice, setChoice] = useState(false)
  const sheets = (
    <>
      {archive ? <ArchiveImport onClose={() => setArchive(false)} /> : null}
      {choice ? (
        <Sheet title="기존 롤 가져오기" onClose={() => setChoice(false)}>
          <Group>
            <Row onPress={() => { setChoice(false); setArchive(true) }}>
              <View style={{ flex: 1 }}><Text style={{ fontSize: 17, fontWeight: '700', color: c.ink }}>한 롤</Text><Sub>사진이나 zip 하나를 바로 입력해요</Sub></View>
            </Row>
            <Row onPress={async () => {
              const files = await pickFiles(['application/zip', 'application/x-zip-compressed', 'application/octet-stream'])
              setChoice(false)
              if (files.length) nav.enqueueZipRolls(await keepZips(files))
            }}>
              <View style={{ flex: 1 }}><Text style={{ fontSize: 17, fontWeight: '700', color: c.ink }}>여러 롤</Text><Sub>zip을 여러 개 고르면 대기열에서 차례로 입력해요</Sub></View>
            </Row>
          </Group>
        </Sheet>
      ) : null}
    </>
  )
  return { open: () => setChoice(true), sheets }
}
