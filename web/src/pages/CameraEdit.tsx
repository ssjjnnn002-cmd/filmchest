import { isCutoutBlob, prepareCameraPhoto } from '../core/cutout'
import { useBackgroundTools } from '../ui/BackgroundTools'
import { getPref, setPref } from '../platform'
import { groupSections, styleKey } from '../core/gearGroup'
import { useEffect, useMemo, useRef, useState } from 'react'
import { db, rememberCamera } from '../db'
import { cameraPhotoBlob, deleteCameraPhoto, saveCameraPhoto } from '../photoStore'
import type { BodyStyle, Camera, FilmFormat } from '../core/types'
import { formatInfo, styleName, uid } from '../core/types'
import { brandsMatching, catalog, catalogMatch, catalogName, inferStyle, kindText, modelsMatching, type CatalogCamera } from '../core/cameras'
import { catalogSpec, specForm, specFromForm, type SpecForm } from '../core/exposure'
import { profileFor } from '../core/profiles'
import { Model3D } from '../ui/Viewers'
import { Sheet, useObjectURL } from '../ui/common'
import { OptionalDate, TagField } from '../ui/gearExtras'
import { PhotoActions } from '../ui/PhotoActions'
import { groupPrice } from '../core/optics'
import { AccessoryLinkFields, PurchaseFields, SoldFields, rememberSeller, useUsedSellers } from './Gear'

const BODY_COLOR = '#1C1C1E'

export function CameraEdit({ camera, onClose }: { camera?: Camera; onClose: () => void }) {
  const [brand, setBrand] = useState(camera?.brand ?? '')
  const [model, setModel] = useState(camera?.model ?? '')
  const [nickname, setNickname] = useState(camera?.nickname ?? '')
  const [format, setFormat] = useState<FilmFormat>(camera?.format ?? '135')
  const [interchangeable, setInterchangeable] = useState(!!camera?.mount)
  const [mount, setMount] = useState(camera?.mount ?? '')
  const [fixedLens, setFixedLens] = useState(camera?.fixedLens ?? '')
  const [manualStyle, setManualStyle] = useState<BodyStyle | undefined>(camera?.styleManual ? camera.style : undefined)
  const [photo, setPhoto] = useState<Blob | undefined>(camera?.photo)
  const [photoReady, setPhotoReady] = useState(!camera?.hasPhoto || !!camera?.photo)
  useEffect(() => {
    if (!camera?.hasPhoto || camera.photo) return
    let live = true
    void cameraPhotoBlob(camera.id).then((blob) => {
      if (!live) return
      if (blob) setPhoto(blob)
      setPhotoReady(true)
    })
    return () => { live = false }
  }, [camera?.id, camera?.hasPhoto, camera?.photo])
  // 새로 고른 사진 원본 (배경 지우기는 이 사진으로)
  const [original, setOriginal] = useState<Blob>()
  const [processing, setProcessing] = useState(false)
  const [photoScale, setPhotoScale] = useState(camera?.photoScale ?? 1)
  const [offset, setOffset] = useState({ x: camera?.photoOffsetX ?? 0, y: camera?.photoOffsetY ?? 0 })
  const [tags, setTags] = useState<string[]>(camera?.tags ?? [])
  const [accessoryIds, setAccessoryIds] = useState<string[]>(camera?.accessoryIds ?? [])
  // 끌어서 옮기기 · 두 손가락으로 확대
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ dist: number; scale: number } | null>(null)
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const p = [...pointers.current.values()]
    gesture.current = p.length === 2 ? { dist: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), scale: photoScale } : null
  }
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const prev = pointers.current.get(e.pointerId)
    if (!prev) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const p = [...pointers.current.values()]
    if (p.length === 2 && gesture.current) {
      const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y)
      setPhotoScale(Math.min(3, Math.max(0.3, gesture.current.scale * d / Math.max(gesture.current.dist, 1))))
    } else if (p.length === 1) {
      const r = e.currentTarget.getBoundingClientRect()
      setOffset((o) => ({ x: o.x + (e.clientX - prev.x) / r.width, y: o.y + (e.clientY - prev.y) / r.height }))
    }
  }
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId)
    gesture.current = null
  }
  const useFile = (f: File) => {
    setPhotoScale(1)
    void applyPhoto(f)
  }
  // 배경이 이미 투명한 PNG는 그대로, 그냥 사진은 사진 그대로 (배경 지우기는 버튼으로 고를 때만. 아이폰과 같음)
  const applyPhoto = async (file: Blob) => {
    setProcessing(true)
    setOffset({ x: 0, y: 0 })
    try {
      const r = await prepareCameraPhoto(file, false)
      setPhoto(r.blob)
      setOriginal(await isCutoutBlob(r.blob).catch(() => false) ? undefined : r.blob)
    } catch {
      setPhoto(file)
      setOriginal(file)
    } finally {
      setProcessing(false)
    }
  }
  const bg = useBackgroundTools({ picked: original, current: async () => photo, onResult: (b) => setPhoto(b) })
  const [battery, setBattery] = useState(camera?.battery ?? '')
  const [batteryAt, setBatteryAt] = useState<number | undefined>(camera?.batteryAt)
  const [prewind, setPrewind] = useState<boolean | undefined>(camera?.prewind)
  const usedSellers = useUsedSellers()
  const [purchasedAt, setPurchasedAt] = useState(camera?.purchasedAt)
  const [price, setPrice] = useState(groupPrice(camera?.price ?? ''))
  const [seller, setSeller] = useState(camera?.seller ?? '')
  const [digital, setDigital] = useState(!!camera?.digital)
  const [soldAt, setSoldAt] = useState(camera?.soldAt)
  const [soldPrice, setSoldPrice] = useState(groupPrice(camera?.soldPrice ?? ''))
  const [focus, setFocus] = useState<'brand' | 'model' | null>(null)
  const [showCatalog, setShowCatalog] = useState(false)
  const photoURL = useObjectURL(photo)

  const autoStyle = inferStyle(brand, model, format, interchangeable)
  const style = manualStyle ?? autoStyle
  const known = catalogMatch(brand, model)
  // 노출 사양: 손대지 않으면 카메라 목록 값을 그대로 따른다
  const base = catalogSpec({ brand, model, style, fixedLens: interchangeable ? undefined : fixedLens.trim() })
  const [specEdit, setSpecEdit] = useState<SpecForm | undefined>(camera?.spec ? specForm({ ...base, ...camera.spec }) : undefined)
  const spec = specEdit ?? specForm(base)
  const editSpec = (patch: Partial<SpecForm>) => setSpecEdit({ ...spec, ...patch })
  const profile = useMemo(() => profileFor(brand, model, style), [brand, model, style])

  const apply = (c: CatalogCamera) => {
    setBrand(c.brand)
    setModel(c.model)
    setFormat(c.format)
    setInterchangeable(!!c.mount)
    setMount(c.mount ?? '')
    setFixedLens(c.lens ?? '')
    if (c !== known) setSpecEdit(undefined)
    if (c.battery) setBattery(c.battery)
    setManualStyle(undefined)
    setFocus(null)
  }

  // 직접 입력한 이름이 아는 모델과 같으면 비어 있는 정보만 채운다
  const onModelChange = (v: string) => {
    setModel(v)
    const k = catalogMatch(brand, v)
    if (k && !mount && !fixedLens) {
      setFormat(k.format)
      setInterchangeable(!!k.mount)
      setMount(k.mount ?? '')
      setFixedLens(k.lens ?? '')
      if (!battery && k.battery) setBattery(k.battery)
    }
  }

  const brandHits = brandsMatching(brand)
  const brandKey = brand.trim().toLowerCase()
  const brandList = [...brandHits.filter((b) => b.toLowerCase() === brandKey), ...brandHits.filter((b) => b.toLowerCase() !== brandKey)]
  const modelHits = modelsMatching(brand, model)
  const modelList = [...modelHits.filter((c) => c === known), ...modelHits.filter((c) => c !== known)].slice(0, 24)

  const save = async () => {
    const all = await db.cameras.toArray()
    const data: Camera = {
      id: camera?.id ?? uid(),
      brand: brand.trim(),
      model: model.trim(),
      nickname: nickname.trim() || undefined,
      format,
      mount: interchangeable ? mount.trim() || undefined : undefined,
      fixedLens: interchangeable ? undefined : fixedLens.trim() || undefined,
      style,
      styleManual: !!manualStyle,
      color: BODY_COLOR,
      hasPhoto: !!photo,
      photoScale: photo ? photoScale : undefined,
      photoOffsetX: photo && offset.x ? offset.x : undefined,
      photoOffsetY: photo && offset.y ? offset.y : undefined,
      tags,
      accessories: undefined,
      accessoryIds,
      battery: battery.trim() || undefined,
      batteryAt,
      prewind,
      purchasedAt,
      price: groupPrice(price) || undefined,
      seller: seller.trim() || undefined,
      createdAt: camera?.createdAt ?? Date.now(),
      sortOrder: camera?.sortOrder ?? Math.max(0, ...all.map((c) => c.sortOrder)) + 1,
      lensesChosen: camera?.lensesChosen,
      lensIds: camera?.lensIds,
      digital: digital || undefined,
      spec: specEdit ? specFromForm(specEdit, base) : undefined,
      soldAt, soldPrice: soldAt !== undefined ? groupPrice(soldPrice) || undefined : undefined,
    }
    rememberSeller(seller)
    if (photo) await saveCameraPhoto(data.id, photo)
    else await deleteCameraPhoto(data.id)
    await db.cameras.put(data)
    await rememberCamera(data.id)
    onClose()
  }

  return (
    <Sheet title={camera ? '카메라 수정' : '카메라 추가'} onClose={onClose}
      right={<button className="btn ghost" disabled={!brand.trim() || !model.trim() || !photoReady} onClick={save}><b>저장</b></button>}>

      <div className="section">
        <div className="section-title">
          카메라
          <button className="btn ghost small" onClick={() => setShowCatalog(true)}>목록에서 고르기</button>
        </div>
        <div className="group">
          <div className="field">
            <label htmlFor="cam-brand">제조사</label>
            <input id="cam-brand" className="input" value={brand} autoComplete="off"
              onFocus={() => setFocus('brand')} onChange={(e) => setBrand(e.target.value)} />
          </div>
          {focus === 'brand' && brandList.length > 0 && (
            <div className="suggest">
              {brandList.map((b) => (
                <button key={b} className="chip" onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { setBrand(b); setFocus('model'); document.getElementById('cam-model')?.focus() }}>{b}</button>
              ))}
            </div>
          )}
          <div className="field">
            <label htmlFor="cam-model">모델</label>
            <input id="cam-model" className="input" value={model} autoComplete="off"
              onFocus={() => setFocus('model')} onChange={(e) => onModelChange(e.target.value)} />
          </div>
          {focus === 'model' && modelList.length > 0 && (
            <div className="suggest">
              {modelList.map((c) => (
                <button key={catalogName(c)} type="button" className={`chip ${c === known ? 'active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()} onClick={() => apply(c)}>
                  {brand ? c.model : catalogName(c)}
                </button>
              ))}
            </div>
          )}
          <div className="field">
            <label htmlFor="cam-nick">별명 (선택)</label>
            <input id="cam-nick" className="input" value={nickname} onChange={(e) => setNickname(e.target.value)} />
          </div>
          <label className="toggle"><span>디지털 카메라</span>
            <input type="checkbox" className="switch" checked={digital} onChange={(e) => setDigital(e.target.checked)} />
          </label>
          {!digital && (
            <div className="field">
              <label htmlFor="cam-format">포맷</label>
              <select id="cam-format" className="input" value={format} onChange={(e) => setFormat(e.target.value as FilmFormat)}>
                {Object.entries(formatInfo).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}
              </select>
            </div>
          )}
        </div>
        {known && <p className="footnote">✓ {kindText(known)}로 자동 설정했어요.</p>}
      </div>

      <div className="section">
        <h2>외관</h2>
        <div className="group" style={{ padding: 12, display: 'grid', gap: 12 }}>
          {photoURL
            ? (
              <div className="photo-preview" style={{ touchAction: 'none', cursor: 'grab' }}
                onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
                onWheel={(e) => setPhotoScale((s) => Math.min(3, Math.max(0.3, s * (e.deltaY < 0 ? 1.05 : 0.95))))}>
                <img src={photoURL} alt="" draggable={false} style={{ transform: `translate(${offset.x * 100}%, ${offset.y * 100}%) scale(${photoScale})`, transition: 'none', pointerEvents: 'none' }} />
                {processing && <div className="photo-busy"><div className="spinner" /></div>}
                {bg.busy}
              </div>
            )
            : <Model3D profile={profile} color={BODY_COLOR} height={220} />}
          <p className="sub" style={{ textAlign: 'center', margin: 0 }}>{photo ? '사진' : '기본 모형 · 끌어서 돌려 보기'}</p>

          {photo && (
            <div className="toggle" style={{ padding: 0 }}>
              <span>크기</span>
              <input type="range" className="slider" min={0.3} max={3} step={0.05} value={photoScale}
                onChange={(e) => setPhotoScale(Number(e.target.value))} aria-label="사진 크기" />
              <button className="btn small" onClick={() => { setPhotoScale(1); setOffset({ x: 0, y: 0 }) }} disabled={photoScale === 1 && !offset.x && !offset.y}>기본</button>
            </div>
          )}
          {photo && <p className="sub" style={{ textAlign: 'center', margin: 0 }}>사진을 끌어서 옮기고, 두 손가락으로 키우거나 줄여요. 칸 밖은 잘려요.</p>}

          {!photo && (
            <div className="toggle" style={{ padding: 0 }}>
              <span>형태</span>
              <select className="input" style={{ width: 'auto', textAlign: 'right', color: 'var(--safelight)' }}
                value={style} onChange={(e) => setManualStyle(e.target.value as BodyStyle)}>
                {(Object.keys(styleName) as BodyStyle[]).map((s) => <option key={s} value={s}>{styleName[s]}</option>)}
              </select>
            </div>
          )}

          <PhotoActions onFile={useFile} onClear={photo ? () => { setPhoto(undefined); setOriginal(undefined); bg.clear() } : undefined}>{bg.rows(!!photo)}</PhotoActions>
          {bg.editor}
        </div>
        {bg.note ? <p className="footnote">{bg.note}</p> : !photo && <p className="footnote">사진이 없으면 고른 형태의 기본 모형으로 보여요.</p>}
      </div>

      <TagField tags={tags} setTags={setTags} />

      <div className="section">
        <h2>렌즈</h2>
        <div className="group">
          <label className="toggle">
            <span>렌즈 교환식</span>
            <input type="checkbox" className="switch" checked={interchangeable} onChange={(e) => setInterchangeable(e.target.checked)} />
          </label>
          <div className="field">
            <label htmlFor="cam-lens">{interchangeable ? '마운트' : '렌즈'}</label>
            {interchangeable
              ? <input id="cam-lens" className="input" value={mount} onChange={(e) => setMount(e.target.value)} />
              : <input id="cam-lens" className="input" value={fixedLens} onChange={(e) => setFixedLens(e.target.value)} />}
          </div>
        </div>
      </div>

      {!digital && <div className="section">
        <h2>셔터 · 노출</h2>
        <div className="group">
          <label className="toggle">
            <span>셔터속도 직접 맞추기</span>
            <input type="checkbox" className="switch" checked={spec.manual} onChange={(e) => editSpec({ manual: e.target.checked })} />
          </label>
          {spec.manual && <>
            <div className="field"><label htmlFor="cam-fast">가장 빠른 셔터</label>
              <div className="unit-field"><span className="unit-mark">1/</span><input id="cam-fast" className="input" inputMode="numeric" placeholder="1000" value={spec.fast} onChange={(e) => editSpec({ fast: e.target.value.replace(/\D/g, '') })} /></div></div>
            <div className="field"><label htmlFor="cam-slow">가장 느린 셔터</label>
              <div className="unit-field"><input id="cam-slow" className="input" placeholder="1 또는 1/15" value={spec.slow} onChange={(e) => editSpec({ slow: e.target.value.replace(/[^\d./]/g, '') })} /><span className="unit-mark">초</span></div></div>
          </>}
          <label className="toggle">
            <span>조리개 우선 (A)</span>
            <input type="checkbox" className="switch" checked={spec.a} onChange={(e) => editSpec({ a: e.target.checked })} />
          </label>
          {spec.manual && <label className="toggle">
            <span>셔터 우선 (S)</span>
            <input type="checkbox" className="switch" checked={spec.s} onChange={(e) => editSpec({ s: e.target.checked })} />
          </label>}
          <label className="toggle">
            <span>프로그램 (P)</span>
            <input type="checkbox" className="switch" checked={spec.p} onChange={(e) => editSpec({ p: e.target.checked })} />
          </label>
          {!interchangeable && fixedLens.trim() && <>
            <div className="field"><label htmlFor="cam-open">최대개방</label>
              <div className="unit-field"><span className="unit-mark">f/</span><input id="cam-open" className="input" inputMode="decimal" value={spec.open} onChange={(e) => editSpec({ open: e.target.value })} /></div></div>
            <div className="field"><label htmlFor="cam-close">최소개방</label>
              <div className="unit-field"><span className="unit-mark">f/</span><input id="cam-close" className="input" inputMode="decimal" value={spec.close} onChange={(e) => editSpec({ close: e.target.value })} /></div></div>
          </>}
          {specEdit && <button type="button" className="row accent" onClick={() => setSpecEdit(undefined)}>{known ? '목록 값으로' : '기본값으로'}</button>}
        </div>
        <p className="footnote">상세 기록 다이얼에 이 값만 나와요.</p>
      </div>}

      <div className="section">
        <h2>배터리</h2>
        <div className="group">
          <div className="field">
            <label htmlFor="cam-battery">배터리 종류</label>
            <input id="cam-battery" className="input" value={battery} onChange={(e) => setBattery(e.target.value)} />
          </div>
          <OptionalDate label="마지막 교체" value={batteryAt} onChange={setBatteryAt} />
        </div>
        <p className="footnote">교체한 지 1년이 지나면 내 장비에서 알려 드려요.</p>
      </div>

      <PurchaseFields date={purchasedAt} setDate={setPurchasedAt} price={price} setPrice={setPrice} seller={seller} setSeller={setSeller}
        used={usedSellers} />
      <SoldFields date={soldAt} setDate={setSoldAt} price={soldPrice} setPrice={setSoldPrice} />
      <AccessoryLinkFields ids={accessoryIds} setIds={setAccessoryIds} bodyPrice={price} />

      {!digital && <div className="section">
        <h2>필름 감기</h2>
        <div className="segmented" role="group" aria-label="필름 감기">
          <button type="button" className={prewind === false ? 'on' : ''} onClick={() => setPrewind(false)}>정순 · 1→끝</button>
          <button type="button" className={prewind === true ? 'on' : ''} onClick={() => setPrewind(true)}>프리와인딩 · 끝→1</button>
        </div>
        <p className="footnote">프리와인딩은 필름을 먼저 끝까지 감아 두고 카운트가 거꾸로 줄어드는 카메라예요. 스캔을 가져올 때 마지막 사진을 1번 컷으로 거꾸로 넣어요.</p>
      </div>}

      {showCatalog && <CatalogPicker onPick={(c) => { apply(c); setShowCatalog(false) }} onClose={() => setShowCatalog(false)} />}
    </Sheet>
  )
}

function CatalogPicker({ onPick, onClose }: { onPick: (c: CatalogCamera) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  // 브랜드별 또는 유형별(SLR·RF·P&S·중형)로 묶어 보기 (아이폰과 같음)
  const [byType, setByType] = useState(getPref('cameraPickGroup', '' as string) === 'type')
  const groups = useMemo(() => {
    const n = (x: string) => x.toLowerCase().replace(/\s+/g, '')
    const list = catalog.filter((c) => !q || n(catalogName(c)).includes(n(q)) || (c.aka ?? []).some((a) => n(a).includes(n(q))))
    if (byType) {
      return groupSections([...list].sort((a, b) => catalogName(a).localeCompare(catalogName(b))), (c) => styleKey(c.style))
        .map((sec) => [sec.title ?? '', sec.items] as [string, CatalogCamera[]])
    }
    const m = new Map<string, CatalogCamera[]>()
    for (const c of list) m.set(c.brand, [...(m.get(c.brand) ?? []), c])
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [q, byType])
  return (
    <Sheet title="카메라 목록" onClose={onClose}>
      <div className="group" style={{ marginBottom: 12 }}>
        <div className="field">
          <label htmlFor="cat-q">검색</label>
          <input id="cat-q" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="제조사나 모델" autoFocus />
        </div>
      </div>
      <div className="segmented" role="tablist" aria-label="묶어 보기" style={{ marginBottom: 12 }}>
        {([['brand', '브랜드'], ['type', '유형']] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={(k === 'type') === byType} className={(k === 'type') === byType ? 'on' : ''}
            onClick={() => { setByType(k === 'type'); setPref('cameraPickGroup', k) }}>{label}</button>
        ))}
      </div>
      {groups.map(([brand, list]) => (
        <div className="section" key={brand}>
          <h2>{brand} · {list.length}</h2>
          <div className="group">
            {list.map((c) => (
              <button key={catalogName(c)} className="row" onClick={() => onPick(c)}>
                <div className="grow">
                  {/* 유형별로 볼 때는 브랜드까지 적는다 */}
                  <div>{byType ? catalogName(c) : c.model}</div>
                  <div className="sub">{[kindText(c), c.aka?.join(', '), c.battery].filter(Boolean).join(' · ')}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      ))}
    </Sheet>
  )
}
