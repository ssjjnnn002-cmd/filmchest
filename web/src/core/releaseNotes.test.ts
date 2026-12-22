import { describe, expect, it } from 'vitest'
import { notesFor, unseenNotes } from './releaseNotes'

describe('새로워진 점', () => {
  it('최신이 맨 위이고 id가 겹치지 않는다', () => {
    for (const p of ['ios', 'web', 'galaxy'] as const) {
      const ids = notesFor(p).map((n) => n.id)
      expect(ids).toEqual([...new Set(ids)].sort().reverse())
      expect(ids.every((id) => /^\d{4}-\d{2}-\d{2}[a-z]?$/.test(id))).toBe(true)
    }
  })
  it('다른 기기 이야기는 빼고 보여 준다', () => {
    expect(notesFor('web').flatMap((n) => n.items).join()).not.toContain('검은 화면')
    expect(notesFor('galaxy').flatMap((n) => n.items).join()).toContain('검은 화면')
  })
  it('안 본 것만, 처음 쓰는 사람에게는 띄우지 않는다', () => {
    const notes = [{ id: '3', items: ['c'] }, { id: '2', items: ['b'] }, { id: '1', items: ['a'] }]
    expect(unseenNotes(notes, '', false)).toEqual([])
    expect(unseenNotes(notes, '', true).map((n) => n.id)).toEqual(['3'])
    expect(unseenNotes(notes, '1', true).map((n) => n.id)).toEqual(['3', '2'])
    expect(unseenNotes(notes, '3', true)).toEqual([])
  })
})
