import { useEffect, useRef, useState } from 'react'
import { Icon, Progress } from './common'

/** 저장하는 동안: 암실 안전등 아래에서 인화지에 사진이 서서히 떠오르고, 다 끝나면 불이 켜진다 (아이폰 DarkroomSaveView와 같음).
 *  저장 속도와 상관없이 한 장씩 천천히 보여 주고, 빠르면 가장 최근에 저장된 컷으로 건너뛴다.
 *  사진을 보여 줄 수 없으면(TIFF 등) 가운데에 몇 %인지 크게 띄운다. 까만 화면만 남지 않게 */
export function DarkroomSave({ frames, done, total, finished, onLightsOn }: {
  /** n번째 컷 이미지 주소 (촬영 순서, 0부터) */
  frames: (i: number) => string | undefined; done: number; total: number; finished: boolean; onLightsOn: () => void
}) {
  const [phase, setPhase] = useState<'dark' | 'safelight' | 'lights'>('dark')
  /** 지금 인화지에 있는 컷. 다 읽힌 사진만 */
  const [pic, setPic] = useState<{ i: number; url: string }>()
  const live = useRef({ frames, done, total, finished, onLightsOn })
  live.current = { frames, done, total, finished, onLightsOn }

  useEffect(() => {
    let cancelled = false
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    let at = 0
    const show = async (i: number) => {
      at = i
      const url = live.current.frames(i)
      const img = new Image()
      if (url) img.src = url
      const ok = !!url && await Promise.race([img.decode().then(() => true, () => false), wait(4000).then(() => false)])
      if (!cancelled) setPic(ok ? { i, url: url! } : undefined)
    }
    ;(async () => {
      await wait(350)
      if (cancelled) return
      setPhase('safelight')
      await show(0)
      while (!cancelled) {
        await wait(1500)
        const L = live.current
        const last = Math.max(0, L.total - 1)
        const target = L.finished ? last : Math.min(Math.max(0, L.done - 1), last)
        if (target > at) await show(target)
        else if (L.finished) break
      }
      await wait(1300)
      if (cancelled) return
      setPhase('lights')
      await wait(1500)
      if (!cancelled) live.current.onLightsOn()
    })()
    return () => { cancelled = true }
  }, [])

  return (
    <div className={`darkroom ${phase}`} role="status" aria-live="polite"
      aria-label={phase === 'lights' ? `${total}장 저장 완료` : `저장 중, ${Math.min(done, total)} / ${total}`}>
      {pic && (
        <div className="darkroom-print" key={pic.i}>
          <img src={pic.url} alt="" />
        </div>
      )}
      {!pic && (
        <div className="darkroom-plain">
          {phase === 'lights' ? <Icon name="check" size={64} /> : <><div className="spinner" /><b>{Math.round(Math.min(done, total) / Math.max(total, 1) * 100)}%</b></>}
        </div>
      )}
      <div className="darkroom-status">
        {phase !== 'lights' && <><b>사진 저장 중</b><Progress done={Math.min(done, total)} total={total} /></>}
        <span>{phase === 'lights' ? `${total}장 저장 완료` : `${Math.min(done, total)} / ${total}`}</span>
      </div>
    </div>
  )
}
