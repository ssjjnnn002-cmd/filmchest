#if os(iOS)
import SwiftUI
import SwiftData
import FilmScanCore

extension MeterLens {
    /// 장비 탭 렌즈 → 노출계 렌즈 (비어 있으면 이름에서 읽고, 그래도 없으면 50mm · f/1.4–22)
    init(_ l: LensItem) {
        let parsed = LensOptics.parse(l.model)
        let lo = l.focalMin > 0 ? l.focalMin : parsed.focalMin > 0 ? parsed.focalMin : 50
        let hi = l.zoomLens && l.focalMax > lo ? l.focalMax : lo
        self.init(id: l.id.uuidString, name: l.displayName, min: lo, max: hi,
                  open: BodySpec.number(l.apertureOpen) ?? BodySpec.number(parsed.open) ?? 1.4,
                  close: BodySpec.number(l.apertureClose) ?? BodySpec.number(parsed.close) ?? 22)
        if l.leafShutter.count == 2 { leafShutter = l.leafShutter }
    }

    /// 렌즈 고정형 카메라: 이름(예: "Zuiko 42mm f/2.8")과 카메라 사양에서
    static func fixed(name: String, spec: BodySpec?) -> MeterLens {
        let mm = name.range(of: #"(\d+)\s*mm"#, options: .regularExpression).flatMap { Int(name[$0].filter(\.isNumber)) } ?? 35
        return MeterLens(id: "fixed", name: name, min: mm, max: mm, open: spec?.open ?? 2.8, close: spec?.close ?? 22, fixed: true)
    }
}

extension MeterGear {
    /// 촬영 중인 롤 → 노출계 장비 (등록된 카메라·렌즈·필름·감기 방식으로 바로 시작)
    static func from(roll: RollItem, lenses: [LensItem]) -> MeterGear {
        let camera = roll.camera
        let lens: MeterLens = {
            if let fixed = camera?.fixedLensName, !fixed.isEmpty { return .fixed(name: fixed, spec: camera?.spec) }
            let frame = (roll.meterShots.map(\.pos).max() ?? 0) + 1   // 건너뛴 컷이 있어도 다음 컷 번호로
            if let id = roll.lensID(at: frame), let l = lenses.first(where: { $0.id == id }) { return MeterLens(l) }
            if let l = roll.lens { return MeterLens(l) }
            return .generic
        }()
        let mount = camera?.mount ?? roll.lens?.mount
        let swappable = lens.fixed ? [] : lenses.filter { !$0.mount.isEmpty && $0.mount == mount }.map(MeterLens.init)
        var gear = MeterGear(cameraName: roll.cameraName, lens: lens, lenses: swappable, film: roll.film, prewind: camera?.prewind)
        // 셔터 범위·자동 노출: 카메라 사양 (직접 고친 값 → 목록 → 기본값)
        let known = camera.flatMap { CameraCatalog.match(brand: $0.brand, model: $0.model) }
        let spec = camera?.spec ?? .catalog(brand: "", model: "", compact: false, fixedLens: nil)
        if spec.manual { gear.fastest = spec.shutter[0]; gear.slowest = spec.shutter[1] } else { gear.shutterAuto = true }
        gear.program = spec.program; gear.auto = spec.auto
        gear.comps = known?.comp
        gear.iso = roll.shotISO.map(Double.init)
        return gear
    }
}

/// 촬영 중 화면에서 여는 노출계 (상세 기록). 기록은 롤에 바로 저장한다
struct RollMeterView: View {
    let roll: RollItem
    var onEnd: () -> Void
    @Environment(\.dismiss) private var dismiss
    @Query private var lenses: [LensItem]

    var body: some View {
        NativeMeterView(gear: .from(roll: roll, lenses: lenses), shots: roll.meterShots, rollPrewind: roll.meterPrewind, session: roll.id.uuidString,
                        onSave: { shots, prewind in
                            roll.meterShots = shots; roll.meterPrewind = prewind
                            // 이 카메라의 감기 방식은 처음 한 번 정하면 기억한다
                            if let cam = roll.camera, cam.prewind == nil { cam.prewind = prewind }
                        },
                        onClose: { dismiss() },
                        onEnd: { onEnd() })
    }
}
#endif
