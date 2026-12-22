// 갤럭시 3D 모형 보기 (웹 ui/Viewers.tsx Model3D와 같은 장면·조작). WebView 안에서 돈다.
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { buildLensScene, buildScene } from '../../web/src/core/model3d'
import { lensSpec } from '../../web/src/core/lensSpecs'
import type { ModelProfile } from '../../web/src/core/profiles'

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.outputColorSpace = THREE.SRGBColorSpace
renderer.toneMapping = THREE.NeutralToneMapping
document.body.appendChild(renderer.domElement)
const camera = new THREE.PerspectiveCamera(21, 4 / 3, 0.1, 800)
const controls = new OrbitControls(camera, renderer.domElement)
controls.enableZoom = false
controls.enablePan = false
controls.enableDamping = true
controls.minPolarAngle = Math.PI * 0.28
controls.maxPolarAngle = Math.PI * 0.53
let scene: THREE.Scene | undefined
let last = ''
/** 바뀐 것이 있을 때만 그린다 (가만히 있을 때도 계속 그리면 화면 전체가 버벅인다) */
let dirty = false
let told = false
const loop = () => {
  requestAnimationFrame(loop)
  if (!scene) return
  if (!controls.update() && !dirty) return
  dirty = false
  renderer.render(scene, camera)
  // 처음 그려진 다음에 앱이 정지 그림을 치운다
  if (!told) { told = true; (window as unknown as { ReactNativeWebView?: { postMessage: (m: string) => void } }).ReactNativeWebView?.postMessage('drawn') }
}
const resize = () => {
  const w = innerWidth, h = innerHeight
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  dirty = true
}
addEventListener('resize', resize)
resize()
loop()
;(window as unknown as { show: (p: ModelProfile, color: string) => void }).show = (profile, color) => {
  const built = buildScene(profile, color, renderer)
  const key = JSON.stringify(profile)
  if (key !== last) {
    camera.position.copy(built.camera.position)
    controls.target.copy(built.target)
    last = key
  }
  scene?.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
  scene = built.scene
  dirty = true
}

// 렌즈 모형 (웹 LensModel3D와 같은 장면). 렌즈는 위아래로도 더 돌려 볼 수 있게
;(window as unknown as { showLens: (brand: string, model: string, mount: string) => void }).showLens = (brand, model, mount) => {
  const built = buildLensScene(lensSpec(brand, model, mount), renderer)
  const key = `lens|${brand}|${model}|${mount}`
  if (key !== last) {
    camera.position.copy(built.camera.position)
    controls.target.copy(built.target)
    controls.minPolarAngle = Math.PI * 0.15
    controls.maxPolarAngle = Math.PI * 0.85
    last = key
  }
  scene?.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
  scene = built.scene
  dirty = true
}
