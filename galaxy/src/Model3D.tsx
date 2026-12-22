// 웹 Model3D: 손가락으로 돌려 보는 기본 3D 모형 (웹 model3d.ts 장면을 WebView에서 그린다)
import { useEffect, useRef, useState } from 'react'
import { Image, View } from 'react-native'
import { WebView } from 'react-native-webview'
import type { ModelProfile } from './core/profiles'
import { modelHash } from './core/profiles'
import { modelShots } from './modelShots'
import { viewer3dJs } from './viewer3dJs'

const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">
<style>html,body{margin:0;height:100%;background:transparent;overflow:hidden;touch-action:none}canvas{display:block;width:100%!important;height:100%!important}</style>
</head><body><script>${viewer3dJs.replace(/<\/script/g, '<\\/script')}</script></body></html>`

/** 화면이 다 열린 뒤에 3D를 켠다 (열리는 움직임이 끊기지 않게) */
function useSettled() {
  const [on, setOn] = useState(false)
  useEffect(() => { const t = setTimeout(() => setOn(true), 550); return () => clearTimeout(t) }, [])
  return on
}

export function Model3D({ profile, color, height = 240 }: { profile: ModelProfile; color: string; height?: number }) {
  const ref = useRef<WebView>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [drawn, setDrawn] = useState(false)
  const settled = useSettled()
  const call = `window.show(${JSON.stringify(profile)}, ${JSON.stringify(color)}); true;`
  useEffect(() => { if (ready) ref.current?.injectJavaScript(call) }, [ready, call])
  const still = modelShots[modelHash(profile)]
  if (failed) return still ? <Image source={still} resizeMode="contain" style={{ width: '100%', height }} /> : <View style={{ height }} />
  return (
    <View style={{ height }}>
      {!drawn && still ? <Image source={still} resizeMode="contain" style={{ position: 'absolute', width: '100%', height }} /> : null}
      {settled ? <WebView ref={ref} source={{ html }} originWhitelist={['*']} style={{ backgroundColor: 'transparent', opacity: drawn ? 1 : 0 }}
        scrollEnabled={false} bounces={false} overScrollMode="never" androidLayerType="hardware"
        onLoadEnd={() => setReady(true)} onMessage={() => setDrawn(true)} onError={() => setFailed(true)} /> : null}
    </View>
  )
}

/** 손가락으로 돌려 보는 렌즈 모형 (웹 LensModel3D와 같은 장면, 보기만) */
export function LensModel3D({ brand, model, mount, height = 190 }: { brand: string; model: string; mount: string; height?: number }) {
  const ref = useRef<WebView>(null)
  const [ready, setReady] = useState(false)
  const [drawn, setDrawn] = useState(false)
  const settled = useSettled()
  const call = `window.showLens(${JSON.stringify(brand)}, ${JSON.stringify(model)}, ${JSON.stringify(mount)}); true;`
  useEffect(() => { if (ready) ref.current?.injectJavaScript(call) }, [ready, call])
  return (
    <View style={{ height, alignSelf: 'stretch' }}>
      {settled ? <WebView ref={ref} source={{ html }} originWhitelist={['*']} style={{ backgroundColor: 'transparent', opacity: drawn ? 1 : 0 }}
        scrollEnabled={false} bounces={false} overScrollMode="never" androidLayerType="hardware" onLoadEnd={() => setReady(true)} onMessage={() => setDrawn(true)} /> : null}
    </View>
  )
}
