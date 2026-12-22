import { useEffect, useState } from 'react'
import { db } from '../db'
import { noteTitle, notesFor, unseenNotes, type ReleaseNote } from '../core/releaseNotes'
import { getPref, setPref } from '../platform'
import { Sheet } from './common'

/** 새로워진 점 (설정 > 정보, 업데이트 뒤 처음 열 때). 아이폰·갤럭시와 같음 */
export function WhatsNew({ notes = notesFor('web'), onClose }: { notes?: ReleaseNote[]; onClose: () => void }) {
  return (
    <Sheet title="새로워진 점" onClose={onClose} left={<span />} right={<button className="btn ghost" onClick={onClose}><b>확인</b></button>}>
      {notes.map((n) => (
        <div className="section" key={n.id}>
          <h2>{noteTitle(n)}</h2>
          <div className="group">{n.items.map((t) => <div className="row static" key={t}><span className="grow">{t}</span></div>)}</div>
        </div>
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
      const all = notesFor('web')
      const hasRecords = (await db.cameras.count()) + (await db.rolls.count()) > 0
      if (cancel) return
      const list = unseenNotes(all, getPref('notesSeen', '' as string), hasRecords)
      setPref('notesSeen', all[0].id)
      if (list.length) setNotes(list)
    })()
    return () => { cancel = true }
  }, [])
  return notes ? <WhatsNew notes={notes} onClose={() => setNotes(undefined)} /> : null
}
