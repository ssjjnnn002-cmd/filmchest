import Foundation
import FilmScanCore

/// 앱이 알고 있는 필름 카메라. 고르면 형태/포맷/마운트/렌즈/배터리를 자동으로 채운다.
/// 배터리는 확실한 것만 넣었고, 모르는 건 비워 두었다 (사용자가 직접 입력).
struct CatalogCamera: Identifiable, Hashable {
    let brand: String
    let model: String
    let style: CameraBodyStyle
    let format: FilmFormat
    let mount: String?        // 렌즈 교환식이면 마운트
    let lens: String?         // 렌즈 일체형이면 렌즈
    let battery: String?      // nil = 정보 없음
    var aka: [String] = []    // 다른 이름 (예: AF600 → Lite Touch, AF35M → 오토보이)
    /// 셔터 범위: [] = 자동(고를 수 없음), [x, 초] = 1/x ~ 초. nil = 모름 (catalog/shutters.mjs)
    var shutter: [Double]? = nil
    /// P(프로그램) 모드가 있음
    var program = false
    /// 고를 수 있는 노출 보정 값(EV). nil = 기본 (catalog/comps.mjs)
    var comp: [Double]? = nil
    /// 자동 노출: "A" 조리개 우선, "S" 셔터 우선, "AS" 둘 다, "" 없음 (catalog/modes.mjs)
    var auto: String? = nil
    /// 렌즈 일체형의 최소 조리개 (f/22가 아닐 때만)
    var close: Double? = nil

    var id: String { "\(brand) \(model)" }
    var displayName: String { "\(brand) \(model)" }
    var isInterchangeable: Bool { mount != nil }

    /// 표시용 분류 (예: "SLR · 렌즈 교환식", "똑딱이 · 하프")
    var kindText: String {
        var parts = [style.displayName]
        if format == .halfFrame { parts.append("하프") }
        if format.is120 { parts.append(format.displayName) }
        parts.append(isInterchangeable ? "렌즈 교환식" : "렌즈 일체형")
        return parts.joined(separator: " · ")
    }
}

/// 카메라 노출 사양: 목록 값 또는 장비에서 직접 고친 값 (웹 BodySpec, core/exposure.ts와 같은 규칙)
struct BodySpec: Codable, Equatable {
    /// [] = 셔터를 직접 못 맞춤, [x, 초] = 1/x ~ 초
    var shutter: [Double]
    /// "A" 조리개 우선, "S" 셔터 우선, "AS" 둘 다, "" 없음
    var auto: String
    var program: Bool
    /// 렌즈 일체형만: 최대·최소 조리개
    var open: Double?
    var close: Double?

    var manual: Bool { shutter.count == 2 }

    /// 목록에 적힌 사양. 모르면 똑딱이는 완전 자동, 그 밖은 1/1000–1초에 자동 자리도 모두
    static func catalog(brand: String, model: String, compact: Bool, fixedLens: String?) -> BodySpec {
        let known = CameraCatalog.match(brand: brand, model: model)
        let shutter = known?.shutter ?? (compact ? [] : [1000, 1])
        let program = known?.program ?? compact
        let auto = known?.auto ?? (!shutter.isEmpty ? "AS" : program ? "" : "A")
        var spec = BodySpec(shutter: shutter, auto: auto, program: program)
        if let name = fixedLens?.nilIfBlank {
            let lens = LensOptics.parse(name)
            spec.open = number(lens.open) ?? 2.8
            spec.close = number(lens.close) ?? known?.close ?? 22
        }
        return spec
    }

    static func number(_ s: String) -> Double? {
        guard let r = s.range(of: #"\d+(\.\d+)?"#, options: .regularExpression), let v = Double(s[r]), v > 0 else { return nil }
        return v
    }
    static func trim(_ n: Double) -> String {
        let v = (n * 10).rounded() / 10
        return v == v.rounded() ? String(Int(v)) : String(v)
    }
    /// 초 → "4", "1/15"
    static func secText(_ t: Double) -> String { t >= 1 ? trim(t) : "1/\(Int((1 / t).rounded()))" }
    /// "4", "0.5", "1/15" → 초
    static func parseSec(_ text: String) -> Double? {
        let parts = text.replacingOccurrences(of: " ", with: "").split(separator: "/", omittingEmptySubsequences: false).map { Double($0) }
        guard let first = parts.first ?? nil, first > 0 else { return nil }
        if parts.count == 1 { return first }
        guard let under = parts[1], under > 0 else { return nil }
        return first / under
    }
    /// 넣은 글자 → [최고 1/x, 최저 초]. 못 읽거나 순서가 맞지 않으면 nil
    static func range(fast: String, slow: String) -> [Double]? {
        guard let f = number(fast), let s = parseSec(slow), 1 / f <= s else { return nil }
        return [f, s]
    }

    /// 예: "셔터 1/4000–1초 · 수동"
    var line: String {
        let modes = [program ? "P" : nil, auto.contains("A") ? "A" : nil, manual && auto.contains("S") ? "S" : nil, manual ? "M" : nil].compactMap { $0 }
        let head = manual ? "셔터 1/\(Self.trim(shutter[0]))–\(Self.secText(shutter[1]))초" : "셔터 자동"
        return [head, modes.count == 1 && manual ? "수동" : modes.joined(separator: "·")].filter { !$0.isEmpty }.joined(separator: " · ")
    }

    /// 웹·갤럭시와 주고받는 모양
    var webObject: [String: Any] {
        var o: [String: Any] = ["shutter": shutter, "auto": auto, "program": program]
        if let open { o["open"] = open }
        if let close { o["close"] = close }
        return o
    }
    init(shutter: [Double], auto: String, program: Bool, open: Double? = nil, close: Double? = nil) {
        self.shutter = shutter; self.auto = auto; self.program = program; self.open = open; self.close = close
    }
    init?(web: Any?) {
        guard let o = web as? [String: Any], let shutter = (o["shutter"] as? [NSNumber])?.map(\.doubleValue) else { return nil }
        self.init(shutter: shutter, auto: o["auto"] as? String ?? "", program: o["program"] as? Bool ?? false,
                  open: (o["open"] as? NSNumber)?.doubleValue, close: (o["close"] as? NSNumber)?.doubleValue)
    }
}

/// 카메라 수정 화면의 칸
struct BodySpecForm: Equatable {
    var manual: Bool, fast: String, slow: String, a: Bool, s: Bool, p: Bool, open: String, close: String

    init(_ spec: BodySpec) {
        manual = spec.manual
        fast = spec.manual ? BodySpec.trim(spec.shutter[0]) : "1000"
        slow = spec.manual ? BodySpec.secText(spec.shutter[1]) : "1"
        a = spec.auto.contains("A"); s = spec.auto.contains("S"); p = spec.program
        open = spec.open.map(BodySpec.trim) ?? ""; close = spec.close.map(BodySpec.trim) ?? ""
    }
    /// 저장할 사양. 목록 값과 같으면 nil (목록이 고쳐지면 같이 따라가게)
    func spec(base: BodySpec) -> BodySpec? {
        var v = BodySpec(shutter: manual ? BodySpec.range(fast: fast, slow: slow) ?? (base.manual ? base.shutter : [1000, 1]) : [],
                         auto: (a ? "A" : "") + (manual && s ? "S" : ""), program: p)
        if base.open != nil {
            v.open = BodySpec.number(open) ?? base.open
            v.close = BodySpec.number(close) ?? base.close
        }
        return v == base ? nil : v
    }
}

enum CameraCatalog {
    // 목록(all)은 catalog/cameras.mjs에서 생성한 CameraCatalogData.swift에 있다.

    static var brands: [String] {
        var seen = Set<String>()
        return all.map(\.brand).filter { seen.insert($0).inserted }.sorted()
    }

    /// 제조사 입력 자동완성
    static func brands(matching text: String) -> [String] {
        let q = SearchAlias.norm(SearchAlias.latin(text.trimmingCharacters(in: .whitespaces)))
        guard !q.isEmpty else { return [] }
        return brands.filter { SearchAlias.norm($0).contains(q) }
    }

    /// 모델 입력 자동완성 (제조사가 있으면 그 제조사 안에서)
    static func models(brand: String, matching text: String) -> [CatalogCamera] {
        let b = brand.trimmingCharacters(in: .whitespaces).lowercased()
        let q = SearchAlias.latin(text.trimmingCharacters(in: .whitespaces)).lowercased().replacingOccurrences(of: " ", with: "") // 한글로 써도 찾는다
        func norm(_ s: String) -> String { s.lowercased().replacingOccurrences(of: " ", with: "") }
        // 다른 이름(별칭)으로도 찾는다. 제조사를 안 썼으면 "브랜드+모델"로도 찾는다.
        return all.filter { cam in
            (b.isEmpty || cam.brand.lowercased() == b)
                && (q.isEmpty || norm(cam.model).contains(q) || cam.aka.contains { norm($0).contains(q) }
                    || (b.isEmpty && norm(cam.displayName).contains(q)))
        }
    }

    /// 정확히 일치하는 모델 (다른 이름 포함)
    static func match(brand: String, model: String) -> CatalogCamera? {
        func norm(_ s: String) -> String { s.lowercased().replacingOccurrences(of: " ", with: "") }
        guard !model.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
        let b = norm(brand), m = norm(model)
        return all.first { norm($0.brand) == b && (norm($0.model) == m || $0.aka.contains { norm($0) == m }) }
    }
}
