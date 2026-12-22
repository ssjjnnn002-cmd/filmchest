// 웹 ui/WhatsNew.tsx
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { db } from './data'
import { noteTitle, notesFor, unseenNotes, type ReleaseNote } from './core/releaseNotes'
import { Group, Row, Section } from './kit'
import { Sheet, SheetBtn } from './overlay'
import { getPref, setPref } from './store'
import { Text } from './text'
import { useTheme } from './theme'

/** 새로워진 점 (설정 > 정보, 업데이트 뒤 처음 열 때) */
export function WhatsNew({ notes = notesFor('galaxy'), onClose }: { notes?: ReleaseNote[]; onClose: () => void }) {
  const c = useTheme()
  return (
    <Sheet title="새로워진 점" onClose={onClose} left={<View />} right={<SheetBtn label="확인" accent onPress={onClose} />}>
      {notes.map((n) => (
        <Section key={n.id} title={noteTitle(n)}>
          <Group>{n.items.map((t) => <Row key={t} static><Text style={{ flex: 1, fontSize: 17, lineHeight: 24, color: c.ink }}>{t}</Text></Row>)}</Group>
        </Section>
      ))}
    </Sheet>
  )
}

/** 업데이트 뒤 처음 열 때 한 번 */
export function WhatsNewOnce() {
  const [notes, setNotes] = useState<ReleaseNote[]>()
  useEffect(() => {
    let cancel = false
    void (async () => {
      const all = notesFor('galaxy')
      const hasRecords = (await db.cameras.toArray()).length + (await db.rolls.toArray()).length > 0
      if (cancel) return
      const list = unseenNotes(all, getPref('notesSeen', '' as string), hasRecords)
      setPref('notesSeen', all[0].id)
      if (list.length) setNotes(list)
    })()
    return () => { cancel = true }
  }, [])
  return notes ? <WhatsNew notes={notes} onClose={() => setNotes(undefined)} /> : null
}
