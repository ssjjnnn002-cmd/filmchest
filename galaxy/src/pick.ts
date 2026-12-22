// 웹의 File 자리: 기기에서 고른 파일
import * as DocumentPicker from 'expo-document-picker'
import { ToastAndroid } from 'react-native'
import * as FS from 'expo-file-system/legacy'
import { clearFolder } from './files'

export interface PickedFile {
  uri: string
  name: string
  size?: number
  mimeType?: string
}

/** 고른 파일을 앱으로 가져오는 중인지 (PickStatus가 화면에 보여 준다) */
export type PickState = { done: number; total: number; error?: string } | undefined
let state: PickState
const listeners = new Set<() => void>()
export const pickState = () => state
export const onPickState = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
export function setPickState(next: PickState) { state = next; listeners.forEach((fn) => fn()) }

/** 파일 고르기 (웹 <input type="file">).
 *  복사를 고르기 도구에 맡기면 다 끝날 때까지 화면이 검게 멈추고, 실패하면 아무 말 없이 처음으로 돌아간다.
 *  그래서 고르기만 시키고, 복사는 여기서 진행 상황을 보여 주며 한 장씩 한다 */
export async function pickFiles(types: string[], multiple = true): Promise<PickedFile[]> {
  try {
    // 고르기 창은 휴대폰 것이라 버튼 이름을 바꿀 수 없다. 그 위에 안내를 띄운다
    if (multiple) ToastAndroid.show("다 고른 뒤 '선택'을 눌러 주세요", ToastAndroid.LONG)
    const res = await DocumentPicker.getDocumentAsync({ type: types, multiple, copyToCacheDirectory: false })
    if (res.canceled) return []
    const total = res.assets.length
    setPickState({ done: 0, total })
    // 캐시 폴더에 두면 저장 공간이 빠듯할 때 안드로이드가 가져오는 도중에 지워 버린다
    clearFolder('picked')
    const dir = `${FS.documentDirectory}picked/${Date.now().toString(36)}/`
    await FS.makeDirectoryAsync(dir, { intermediates: true })
    const out: PickedFile[] = []
    for (const [i, a] of res.assets.entries()) {
      const ext = /\.[A-Za-z0-9]{1,5}$/.exec(a.name)?.[0] ?? ''
      const uri = `${dir}${i}${ext}`
      await FS.copyAsync({ from: a.uri, to: uri })
      out.push({ uri, name: a.name, size: a.size ?? undefined, mimeType: a.mimeType ?? undefined })
      setPickState({ done: i + 1, total })
    }
    // 다음 창이 뜰 때까지 안내를 남겨 둔다 (먼저 닫으면 아무 일도 없는 것처럼 보인다)
    setTimeout(() => setPickState(undefined), 500)
    return out
  } catch {
    clearFolder('picked')
    setPickState({ done: 0, total: 0, error: '파일을 가져오지 못했어요. 휴대폰에 내려받은 파일인지, 저장 공간이 남았는지 확인한 뒤 다시 골라 주세요.' })
    return []
  }
}

/** 폴더 통째로 고르기 (웹 webkitdirectory). 안쪽 폴더까지, 이름은 폴더/파일 */
export async function pickFolder(): Promise<PickedFile[]> {
  const { Directory, File } = await import('expo-file-system')
  let root
  try { root = await Directory.pickDirectoryAsync() } catch { return [] }
  if (!root) return []
  const out: PickedFile[] = []
  const walk = (dir: InstanceType<typeof Directory>, prefix: string) => {
    for (const item of dir.list()) {
      if (item instanceof Directory) walk(item, `${prefix}${item.name}/`)
      else if (item instanceof File) out.push({ uri: item.uri, name: `${prefix}${item.name}`, size: item.size ?? undefined, mimeType: item.type ?? undefined })
    }
  }
  walk(root, `${root.name}/`)
  return out
}
