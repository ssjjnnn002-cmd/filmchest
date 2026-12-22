import type { Roll } from '../core/types'
import { formatInfo } from '../core/types'
import { TagLine } from './gearExtras'
import { Canister, cameraName, rollCameraFormat, StatusBadge, dateRangeText, rollFilm, rollFilmName, rollName, sortedLocations } from './common'
import { useCameraOf, useRollCover } from './smallPhoto'

export function RollRow({ roll }: { roll: Roll }) {
  const camera = useCameraOf(roll.cameraId)
  // 스캔이 있으면 대표 사진, 없으면 필름통 (필름 이름은 옆에 있다)
  const { ref, url, loading } = useRollCover<HTMLDivElement>(roll)
  return (
    <div className="roll-row" ref={ref}>
      {url ? <img className="roll-row-thumb" src={url} alt="" decoding="async" /> : loading ? <div className="roll-row-thumb" /> : <Canister film={rollFilm(roll)} format={rollCameraFormat(camera, roll)} thumb={[90, 60]} />}
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="roll-title">
          <b className="truncate">{rollName(roll)}</b>
          <StatusBadge status={roll.status} lab={roll.lab} />
          {roll.favorite && <span className="star" aria-label="즐겨찾기">★</span>}
        </div>
        {/* 제목을 붙였으면 필름 이름은 아래 줄에 */}
        <div className="sub truncate">{[roll.title?.trim() ? rollFilmName(roll) : undefined, cameraName(camera, roll), dateRangeText(roll)].filter(Boolean).join(' · ')}</div>
        {/* 메모는 장소 줄에 이어 붙인다 (줄이 늘면 높이가 달라진다) */}
        <div className="sub truncate">{placeAndMemo(roll) || '\u00a0'}</div>
        <TagLine tags={roll.tags} />
      </div>
    </div>
  )
}

export function RollCard({ roll, onClick }: { roll: Roll; onClick: () => void }) {
  const camera = useCameraOf(roll.cameraId)
  const { ref, url, loading } = useRollCover<HTMLButtonElement>(roll)
  return (
    <button className="roll-card" ref={ref} onClick={onClick}>
      <div className="thumb">
        {url ? <img src={url} alt="" decoding="async" /> : loading ? null : <Canister film={rollFilm(roll)} format={rollCameraFormat(camera, roll)} cover className="can" />}
        {roll.favorite && <span className="heart star">★</span>}
      </div>
      <div className="roll-card-text">
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', minWidth: 0 }}>
        <b className="truncate" style={{ flex: 1 }}>{rollName(roll)}</b>
        <StatusBadge status={roll.status} lab={roll.lab} />
      </div>
      <div className="sub truncate">{[roll.title?.trim() ? rollFilmName(roll) : undefined, cameraName(camera, roll)].filter(Boolean).join(' · ')}</div>
      <div className="sub">{dateRangeText(roll)}{formatInfo[rollCameraFormat(camera, roll)].is120 ? ` · ${formatInfo[rollCameraFormat(camera, roll)].name}` : ''}</div>
      {/* 목록형과 같이 장소 (비어 있어도 자리를 지켜 카드 높이가 같다) */}
      <div className="sub truncate">{placeAndMemo(roll) || '\u00a0'}</div>
      <TagLine tags={roll.tags} />
      </div>
    </button>
  )
}

/** 장소 줄: 장소 · 메모 (목록에서 표시하기를 켠 롤만 메모) */
function placeAndMemo(roll: Roll) {
  const places = sortedLocations(roll).map((l) => l.name).filter(Boolean).join(', ')
  return [places, roll.noteInList ? roll.note?.trim() : undefined].filter(Boolean).join(' · ')
}
