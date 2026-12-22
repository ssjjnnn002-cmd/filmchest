// 롤 사진을 갤러리에 저장 (웹 ui/GallerySave.tsx 자리). 갤러리 앱에 바로 넣고, 안 되면 이유와 할 일을 알려 준다
import { useEffect, useState } from 'react'
import { refreshRollPhotoMeta, rollImageFiles, rollZip } from './scan'
import { removeFromGallery, rollAlbumName, rollGalleryIds, saveImagesToGallery, type GalleryResult } from './gallery'
import { saveFileNow } from './platform'
import { openAppSettings } from './backup'
import { Btn, Footnote } from './kit'

const inFlight = new Set<string>()
/** 갤러리에 넣기가 끝나면 떠 있는 버튼들이 다시 확인한다 (스캔을 불러오며 저장한 경우) */
const savedListeners = new Set<() => void>()

/** 롤 사진 전부를 그 롤 앨범에 넣는다. old: 예전에 넣은 사진 (있으면 지우고 새로 넣어 두 장씩 생기지 않게) */
export async function saveRollToGallery(rollId: string, title: string, old: string[], onProgress?: (done: number, total: number) => void): Promise<GalleryResult & { total: number; album: string }> {
  const files = await rollImageFiles(rollId)
  const album = await rollAlbumName(rollId, `필름함 ${title}`)
  if (inFlight.has(rollId)) return { saved: 0, denied: false, total: files.length, album }
  inFlight.add(rollId)
  try {
    if (old.length && !(await removeFromGallery(old))) return { saved: 0, denied: false, total: files.length, album, error: '예전 사진을 바꾸도록 허용해 주세요' }
    return { ...(await saveImagesToGallery(files, album, onProgress)), total: files.length, album }
  } finally {
    inFlight.delete(rollId)
    savedListeners.forEach((f) => f())
  }
}

/** 저장한 결과를 알리는 말 */
export const galleryMessage = (r: GalleryResult & { total: number }) =>
  r.denied ? '설정에서 사진 권한을 허용해 주세요'
    : !r.saved ? `갤러리에 저장하지 못했어요${r.error ? `. ${r.error}` : ''}`
      : r.saved < r.total ? `${r.total}장 중 ${r.saved}장만 갤러리에 저장했어요${r.error ? `. ${r.error}` : ''}` : `갤러리에 ${r.saved}장 저장했어요`

export function RollGalleryButton({ rollId, title, onToast, block }: {
  rollId: string
  title: string
  onToast: (message: string) => void
  block?: boolean
}) {
  const [busy, setBusy] = useState<string>()
  const [failed, setFailed] = useState<GalleryResult>()
  const [album, setAlbum] = useState<string>()

  // 이미 넣어 둔 롤이면 어느 앨범인지 보여 준다
  const check = () => rollGalleryIds(rollId).then(async (ids) => setAlbum(ids.length ? await rollAlbumName(rollId, `필름함 ${title}`) : undefined))
  useEffect(() => {
    const recheck = () => { void check() }
    recheck()
    savedListeners.add(recheck)
    return () => { savedListeners.delete(recheck) }
  }, [rollId, title])

  const save = async () => {
    setBusy('저장 중…')
    try {
      // 예전 버전에서 불러온 사진도 지금 기록(날짜·위치)으로 새로 쓴 뒤 넣는다
      await refreshRollPhotoMeta(rollId)
      const r = await saveRollToGallery(rollId, title, await rollGalleryIds(rollId), (d, t) => setBusy(`저장 중 ${d} / ${t}`))
      setFailed(r.denied || !r.saved ? r : undefined)
      onToast(galleryMessage(r))
      await check()
    } catch (e) {
      setFailed({ saved: 0, denied: false, error: (e as Error).message })
      onToast('갤러리에 저장하지 못했어요')
    } finally { setBusy(undefined) }
  }
  const zip = async () => {
    setBusy('묶는 중…')
    try { await saveFileNow(`${title}.zip`.replace(/[/\\:]/g, '-'), await rollZip({ id: rollId }), 'application/zip') } finally { setBusy(undefined) }
  }

  return (
    <>
      <Btn label={busy ?? (album ? '갤러리에 다시 저장' : '갤러리에 저장')} icon="download" kind="primary" block={block} disabled={!!busy} onPress={save} />
      {failed ? (
        <>
          <Footnote warn>{failed.denied ? '사진 권한이 꺼져 있어 갤러리에 넣지 못했어요.' : `갤러리에 넣지 못했어요.${failed.error ? ` (${failed.error})` : ''}`}</Footnote>
          {failed.denied ? <Btn label="설정 열기" kind="soft" block={block} onPress={() => { void openAppSettings() }} /> : null}
          <Btn label="zip 파일로 내보내기" kind="soft" block={block} disabled={!!busy} onPress={zip} />
        </>
      ) : <Footnote>{album ? `갤러리 앱의 '${album}' 앨범에 있어요.` : '누르면 갤러리 앱에 앨범으로 들어가요.'}</Footnote>}
    </>
  )
}

/** 이 롤 사진을 갤러리에 저장해 둔 게 있는지 (롤 삭제 창에서 '갤러리 사진까지 삭제'를 보일 때) */
export function useRollInGallery(rollId?: string) {
  const [has, setHas] = useState(false)
  useEffect(() => {
    let cancel = false
    setHas(false)
    if (rollId) void rollGalleryIds(rollId).then((ids) => { if (!cancel) setHas(ids.length > 0) })
    return () => { cancel = true }
  }, [rollId])
  return has
}
