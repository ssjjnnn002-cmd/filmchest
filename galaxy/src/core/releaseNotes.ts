// 자동 복사: web/src/core/releaseNotes.ts (node scripts/sync-galaxy-core.mjs). 여기서 고치지 말 것.
import list from './releaseNotes.json'

/** 새로워진 점. 글은 releaseNotes.json 하나에만 쓴다 (맨 위가 최신, id는 배포한 날). 갤럭시·아이폰에는 sync-galaxy-core.mjs가 복사한다.
 *  배포할 때마다 버전을 올리고(scripts/bump-version.mjs) 그 버전을 version에 적는다. 1.6.0 전에는 숫자를 올리지 않아 날짜만 있다.
 *  같은 날 두 번 배포하면 id를 '2026-12-22b'처럼 뒤에 글자를 붙인다 */
export interface ReleaseNote { id: string; version?: string; items: string[] }
export type NotePlatform = 'ios' | 'web' | 'galaxy'

/** 이 기기에 해당하는 것만 (on이 없으면 모두) */
export const notesFor = (platform: NotePlatform): ReleaseNote[] =>
  (list as { id: string; version?: string; items: { text: string; on?: string[] }[] }[])
    .map((n) => ({ id: n.id, version: n.version, items: n.items.filter((i) => !i.on || i.on.includes(platform)).map((i) => i.text) }))
    .filter((n) => n.items.length > 0)

/** 업데이트 뒤 처음 열었을 때 보여 줄 것. 본 적이 없으면: 쓰던 사람은 최신 하나, 처음 쓰는 사람은 없음 */
export function unseenNotes(notes: ReleaseNote[], seen: string, hasRecords: boolean): ReleaseNote[] {
  if (!seen) return hasRecords ? notes.slice(0, 1) : []
  return notes.filter((n) => n.id > seen)
}

export const noteTitle = (n: ReleaseNote) => [n.version, n.id.slice(0, 10).replaceAll('-', '.')].filter(Boolean).join(' · ')
