import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { sha256, stableId } from './stableId'
import { addTomb, tombKills } from './syncMerge'

describe('stableId', () => {
  it('SHA-256이 node와 같다', () => {
    for (const s of ['', 'abc', 'meta-1x2y3z', '가나다'.repeat(40)]) {
      expect(Buffer.from(sha256(new TextEncoder().encode(s))).toString('hex')).toBe(createHash('sha256').update(s).digest('hex'))
    }
  })
  it('UUID는 소문자 그대로, 아니면 아이폰과 같은 UUID', () => {
    expect(stableId('690D3D94-A48C-4349-A1E2-7C8160307380')).toBe('690d3d94-a48c-4349-a1e2-7c8160307380')
    const h = createHash('sha256').update('meta-abc').digest('hex')
    expect(stableId('meta-abc')).toBe(`${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`)
  })
  it('아이폰이 지운 meta- 롤을 웹도 지운다', () => {
    const t = addTomb({}, 'rolls', stableId('meta-abc').toUpperCase(), 100)
    expect(tombKills(t, 'rolls', { id: 'meta-abc', updatedAt: 50 })).toBe(true)
    expect(tombKills(t, 'rolls', { id: 'meta-abc', updatedAt: 150 })).toBe(false)
  })
})
