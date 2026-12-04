import { useEffect, useRef, useState } from 'react'

/** 저장하는 동안: 암실 안전등 아래에서 인화지에 사진이 서서히 떠오르고, 다 끝나면 불이 켜진다 (아이폰 DarkroomSaveView와 같음).
 *  저장 속도와 상관없이 한 장씩 천천히 보여 주고, 빠르면 가장 최근에 저장된 컷으로 건너뛴다 */
export function DarkroomSave({ frames, done, total, finished, onLightsOn }: {
  /** 컷 이미지 주소 (촬영 순서) */
  frames: string[]; done: number; total: number; finished: boolean; onLightsOn: () => void
}) {
  const [phase, setPhase] = useState<'dark' | 'safelight' | 'lights'>('dark')
  const [shown, setShown] = useState(0)
  const live = useRef({ done, total, finished, shown, onLightsOn })
  live.current = { done, total, finished, shown, onLightsOn }

  useEffect(() => {
    let cancelled = false
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    ;(async () => {
      await wait(350)
      if (cancelled) return
      setPhase('safelight')
      while (!cancelled) {
        await wait(1500)
        const L = live.current
        const last = Math.max(0, L.total - 1)
        const target = L.finished ? last : Math.min(Math.max(0, L.done - 1), last)
        if (target > L.shown) setShown(target)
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
      {phase !== 'dark' && frames[shown] && (
        <div className="darkroom-print" key={shown}>
          <img src={frames[shown]} alt="" />
        </div>
      )}
      <span className="darkroom-count">{phase === 'lights' ? `${total}장 저장 완료` : `${Math.min(done, total)} / ${total}`}</span>
    </div>
  )
}
