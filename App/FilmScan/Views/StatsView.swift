import SwiftUI
import SwiftData
import Charts
import FilmScanCore

/// 통계와 기록: 기간을 골라 보고, 막대를 누르면 그 기간의 롤이 나온다. 장비에 쓴 돈은 따로 크게 (웹·갤럭시와 같은 구성)
struct StatsView: View {
    @Query private var rolls: [RollItem]
    @Query private var lenses: [LensItem]
    @Query private var cameras: [CameraItem]
    @Query private var accessories: [FilterItem]
    @Query private var lots: [FilmLotItem]
    @AppStorage("statsPeriod") private var period: StatsPeriod = .months12
    /// 사용자 지정 기간 (초)
    @AppStorage("statsFrom") private var customFrom: Double = Date().addingTimeInterval(-90 * 86_400).timeIntervalSince1970
    @AppStorage("statsTo") private var customTo: Double = Date().timeIntervalSince1970
    @State private var selected: Bucket?

    struct Bucket: Identifiable, Equatable {
        let id: Int
        let start: Date
        let end: Date
        let rolls: [RollItem]
        var count: Int { rolls.count }
        static func == (a: Bucket, b: Bucket) -> Bool { a.id == b.id && a.start == b.start }
    }
    private struct Rank: Identifiable { var id: String { name }; let name: String; let count: Int; let film: FilmStock? }

    static func start(_ roll: RollItem) -> Date { roll.shootingDays.map(\.startedAt).min() ?? roll.loadedAt }

    @AppStorage("statsTab") private var tab: StatsTab = .overview

    var body: some View {
        let all = rolls.filter { $0.deletedAt == nil }
        let range = period == .custom
            ? Self.customRange(customFrom, customTo)
            : period.range(earliest: all.map(Self.start).min())
        let live = all.filter { range.contains(Self.start($0)) }
        return List {
            periodSection(range)
            switch tab {
            case .overview: overview(live, range: range)
            case .shooting: shooting(live)
            case .gear: gearStats(live)
            case .money: spending(range); perRollCost()
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            Picker("보기", selection: $tab) {
                ForEach(StatsTab.allCases) { Text($0.title).tag($0) }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16).padding(.vertical, 8)
            .background(.bar)
        }
        .scrollContentBackground(.hidden)
        .background(Theme.paper)
        .navigationTitle("통계")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
    }

    @ViewBuilder
    private func periodSection(_ range: ClosedRange<Date>) -> some View {
        Section {
            Picker("기간", selection: $period) {
                ForEach(StatsPeriod.allCases) { Text($0.displayName).tag($0) }
            }
            .pickerStyle(.menu)
            .onChange(of: period) { _, _ in selected = nil }
            if period == .custom {
                DatePicker("시작", selection: Binding(get: { Date(timeIntervalSince1970: customFrom) },
                                                     set: { customFrom = $0.timeIntervalSince1970; selected = nil }), displayedComponents: .date)
                DatePicker("끝", selection: Binding(get: { Date(timeIntervalSince1970: customTo) },
                                                   set: { customTo = $0.timeIntervalSince1970; selected = nil }), displayedComponents: .date)
            }
        } footer: {
            Text(period.rangeText(range))
        }
    }

    // MARK: 개요: 숫자 셋, 기간별 롤, 컬러·흑백, 가장 많이 쓴 것

    @ViewBuilder
    private func overview(_ live: [RollItem], range: ClosedRange<Date>) -> some View {
        let buckets = Self.buckets(live, range: range, unit: period.unit(for: range))
        let photos = live.reduce(0) { $0 + max($1.frameCount ?? 0, $1.frames?.count ?? 0) }
        let days = Set(live.flatMap { $0.shootingDays.map { Calendar.current.startOfDay(for: $0.startedAt) } }).count
        let bw = live.filter { $0.film?.process == .bw }.count
        Section {
            HStack(spacing: 8) {
                tile("롤", live.count)
                tile("사진", photos)
                tile("촬영한 날", days)
            }
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets())
        }
        Section {
            chart(buckets, unit: period.unit(for: range))
            if let b = selected { bucketDetail(b) }
        } header: {
            Text("롤 · \(period.unitName(for: range))별")
        } footer: {
            Text(selected == nil ? "막대를 누르면 그때 찍은 롤을 볼 수 있어요." : "다른 막대를 누르거나, 같은 막대를 다시 누르면 닫혀요.")
        }
        if !live.isEmpty {
            Section("컬러 · 흑백") {
                DonutChart(slices: [StatSlice(name: "컬러", value: live.count - bw), StatSlice(name: "흑백", value: bw)].filter { $0.value > 0 },
                           center: "\(live.count)", centerLabel: "롤", colors: [Theme.safelight, Color(.systemGray2)]) { "\($0)롤" }
            }
            let film = Dictionary(grouping: live, by: \.filmStockID).max { $0.value.count < $1.value.count }?.value
            let camera = Dictionary(grouping: live, by: \.cameraName).max { $0.value.count < $1.value.count }
            let lens = lensCounts(live).max { $0.value < $1.value }
            Section("가장 많이 쓴") {
                if let film { best("필름", film[0].filmName, "\(film.count)롤", film: film[0].film) }
                if let camera { best("카메라", camera.key, "\(camera.value.count)롤") }
                if let lens { best("렌즈", lens.key, "\(lens.value)롤") }
            }
        }
    }

    private func best(_ kind: String, _ name: String, _ value: String, film: FilmStock? = nil) -> some View {
        HStack(spacing: 12) {
            if let film { FilmCanisterView(stock: film).frame(width: 28, height: 34) }
            VStack(alignment: .leading, spacing: 1) {
                Text(kind).font(.caption).foregroundStyle(.secondary)
                Text(name).lineLimit(1)
            }
            Spacer()
            Text(value).fontWeight(.semibold).monospacedDigit()
        }
        .accessibilityElement(children: .combine)
    }

    static func filterCounts(_ live: [RollItem]) -> [String: Int] {
        var out: [String: Int] = [:]
        for roll in live { for shot in roll.meterShots { for name in shot.filters ?? [] { out[name, default: 0] += 1 } } }
        return out
    }

    private func lensCounts(_ live: [RollItem]) -> [String: Int] {
        var out: [String: Int] = [:]
        for roll in live {
            if let name = roll.lens?.displayName { out[name, default: 0] += 1 }
            for change in roll.lensChanges {
                out[lenses.first { $0.id == change.lensID }?.displayName ?? "렌즈", default: 0] += 1
            }
        }
        return out
    }

    // MARK: 촬영: 필름 순위, 카메라·렌즈 비율, 필터·장소·현상소, 걸린 시간

    @ViewBuilder
    private func shooting(_ live: [RollItem]) -> some View {
        let filterCounts = Self.filterCounts(live)
        let filmRanks = Dictionary(grouping: live, by: \.filmStockID).map { Rank(name: $0.value[0].filmName, count: $0.value.count, film: $0.value[0].film) }
        ranking("자주 쓴 필름", filmRanks, unit: "롤")
        let cams = StatSlice.fold(Dictionary(grouping: live, by: \.cameraName).map { ($0.key, $0.value.count) })
        if !cams.isEmpty {
            Section("카메라") {
                DonutChart(slices: cams, center: "\(Set(live.map(\.cameraName)).count)", centerLabel: "대") { "\($0)롤" }
            }
        }
        let lensMap = lensCounts(live)
        let lensSlices = StatSlice.fold(lensMap.map { ($0.key, $0.value) })
        if !lensSlices.isEmpty {
            Section("렌즈") {
                DonutChart(slices: lensSlices, center: "\(lensMap.count)", centerLabel: "개") { "\($0)롤" }
            }
        }
        let places = Dictionary(grouping: live.flatMap { $0.locations.filter { !$0.name.isEmpty }.map(\.name) }, by: { $0 }).map { StatSlice(name: $0.key, value: $0.value.count) }
        let labs = Dictionary(grouping: live.compactMap { $0.labName?.nilIfBlank }, by: { $0 }).map { StatSlice(name: $0.key, value: $0.value.count) }
        cloud("자주 간 장소", places, unit: "롤")
        cloud("필터", filterCounts.map { StatSlice(name: $0.key, value: $0.value) }, unit: "컷")
        cloud("현상", labs, unit: "롤")
        records(live)
    }

    @ViewBuilder
    private func cloud(_ title: String, _ items: [StatSlice], unit: String) -> some View {
        if !items.isEmpty {
            Section(title) { TagCloud(items: items, unit: unit).padding(.vertical, 6) }
        }
    }

    // MARK: 막대 그래프

    private func chart(_ buckets: [Bucket], unit: Calendar.Component) -> some View {
        let peak = buckets.max { $0.count < $1.count }
        return Chart(buckets) { b in
            BarMark(x: .value("기간", b.start, unit: unit),
                    y: .value("롤", b.count), width: .ratio(0.6))
                .foregroundStyle(selected == nil || selected?.id == b.id ? Theme.safelight : Theme.safelight.opacity(0.35))
                .clipShape(UnevenRoundedRectangle(topLeadingRadius: 4, topTrailingRadius: 4))
                .annotation(position: .top) {
                    if (selected?.id == b.id || (selected == nil && b.id == peak?.id)), b.count > 0 {
                        Text("\(b.count)").font(.caption.weight(.semibold))
                    }
                }
        }
        // 누른 자리의 날짜로 막대를 찾는다 (목록 안에서도 탭이 잘 먹게 직접 계산)
        .chartOverlay { proxy in
            GeometryReader { geo in
                Rectangle().fill(.clear).contentShape(Rectangle())
                    .onTapGesture { p in
                        guard let plot = proxy.plotFrame else { return }
                        let x = p.x - geo[plot].origin.x
                        guard let date: Date = proxy.value(atX: x),
                              let b = buckets.first(where: { date >= $0.start && date < $0.end }) else { return }
                        withAnimation { selected = selected?.id == b.id ? nil : b }
                    }
            }
        }
        .chartXAxis {
            switch unit {
            case .weekOfYear:
                AxisMarks(values: .stride(by: .weekOfYear, count: 2)) { _ in AxisValueLabel(format: .dateTime.month(.defaultDigits).day(), centered: true) }
            case .year:
                AxisMarks(values: .stride(by: .year)) { _ in AxisValueLabel(format: .dateTime.year(), centered: true) }
            default:
                AxisMarks(values: .stride(by: .month, count: buckets.count > 14 ? 3 : 2)) { _ in AxisValueLabel(format: .dateTime.month(.narrow), centered: true) }
            }
        }
        .chartYAxis(.hidden)
        .frame(height: 150)
        .padding(.vertical, 6)
        .accessibilityLabel(buckets.map { "\(bucketTitle($0)) \($0.count)롤" }.joined(separator: ", "))
    }

    private func bucketTitle(_ b: Bucket) -> String {
        let cal = Calendar.current
        let last = cal.date(byAdding: .day, value: -1, to: b.end) ?? b.end
        if cal.dateComponents([.month], from: b.start, to: b.end).month ?? 0 >= 12 { return b.start.formatted(.dateTime.year()) }
        if cal.dateComponents([.day], from: b.start, to: b.end).day ?? 0 > 7 { return b.start.formatted(.dateTime.year().month()) }
        return "\(Fmt.monthDay.string(from: b.start)) – \(Fmt.monthDay.string(from: last))"
    }

    /// 누른 막대: 그 기간 롤 수·사진 수·롤 목록
    @ViewBuilder
    private func bucketDetail(_ b: Bucket) -> some View {
        let photos = b.rolls.reduce(0) { $0 + max($1.frameCount ?? 0, $1.frames?.count ?? 0) }
        VStack(alignment: .leading, spacing: 4) {
            Text(bucketTitle(b)).font(.headline)
            Text("\(b.count)롤 · 사진 \(photos)장").font(.subheadline).foregroundStyle(.secondary)
        }
        ForEach(b.rolls.sorted { Self.start($0) < Self.start($1) }) { r in
            NavigationLink { RollDetailView(roll: r) } label: { RollRow(roll: r) }
        }
    }

    // MARK: 기록

    @ViewBuilder
    private func records(_ live: [RollItem]) -> some View {
        let shoot = live.compactMap { r in r.finishedAt.map { $0.timeIntervalSince(r.loadedAt) } }.filter { $0 > 0 }
        let lab = live.compactMap { r in r.droppedOffAt.flatMap { d in r.importedAt.map { $0.timeIntervalSince(d) } } }.filter { $0 > 0 }
        let first = live.map(Self.start).min(), last = live.map(Self.start).max()
        Section("걸린 시간 · 기록") {
            LabeledContent("한 롤 다 찍는 데", value: avgDays(shoot))
            LabeledContent("맡기고 스캔 받기까지", value: avgDays(lab))
            if let first { LabeledContent("첫 롤", value: Fmt.day.string(from: first)) }
            if let last { LabeledContent("최근 롤", value: Fmt.day.string(from: last)) }
            LabeledContent("즐겨찾기한 롤", value: "\(live.filter(\.isFavorite).count)롤")
        }
    }

    private func avgDays(_ list: [TimeInterval]) -> String {
        guard !list.isEmpty else { return "기록 없음" }
        let d = list.reduce(0, +) / Double(list.count) / 86_400
        return d < 1 ? "하루 안" : "평균 \(Int(d.rounded()))일"
    }

    // MARK: 장비에 쓴 돈

    @ViewBuilder
    private func spending(_ range: ClosedRange<Date>) -> some View {
        let v = { (p: String?) in PriceSum.value(p) }
        let cams = cameras.filter { $0.deletedAt == nil }
        let kinds: [(String, Int, Int)] = [
            ("카메라", cams.reduce(0) { $0 + v($1.price) }, cams.filter { range.contains($0.purchasedAt ?? .distantPast) }.reduce(0) { $0 + v($1.price) }),
            ("렌즈", lenses.reduce(0) { $0 + v($1.price) }, lenses.filter { range.contains($0.purchasedAt ?? .distantPast) }.reduce(0) { $0 + v($1.price) }),
            ("액세서리", accessories.reduce(0) { $0 + v($1.price) }, accessories.filter { range.contains($0.purchasedAt ?? .distantPast) }.reduce(0) { $0 + v($1.price) }),
            ("필름", lots.reduce(0) { $0 + v($1.price) }, lots.filter { range.contains($0.purchasedAt ?? .distantPast) }.reduce(0) { $0 + v($1.price) }),
        ]
        let total = kinds.reduce(0) { $0 + $1.1 }
        let inPeriod = kinds.reduce(0) { $0 + $1.2 }
        Section {
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("여태까지").font(.subheadline).foregroundStyle(.secondary)
                    Text(PriceSum.text(total)).font(.system(size: 30, weight: .bold)).monospacedDigit()
                    if period != .all {
                        Text("\(period.displayName) 구입 \(PriceSum.text(inPeriod))").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.safelight)
                    }
                }
                // 종류별 비율 (가운데는 이 기간 구입)
                let top = kinds.max { $0.1 < $1.1 }
                if let top, total > 0 {
                    DonutChart(slices: kinds.map { StatSlice(name: $0.0, value: $0.1) }.filter { $0.value > 0 },
                               center: "\(Int((Double(top.1) / Double(total) * 100).rounded()))%", centerLabel: top.0,
                               colors: StatsPalette.colors) { PriceSum.text($0) }
                }
            }
            .padding(.vertical, 6)
            NavigationLink("장비별 · 카메라 조합 자세히") { SpendingView() }
        } header: {
            Text("장비에 쓴 돈")
        } footer: {
            Text("구입 금액을 적은 것만 더해요. 기간 구입은 구입일을 적은 것만이에요.")
        }
    }

    /// 사용자 지정: 시작일 0시부터 끝 날 밤까지 (거꾸로 골라도 순서대로)
    static func customRange(_ a: Double, _ b: Double) -> ClosedRange<Date> {
        let cal = Calendar.current
        let lo = cal.startOfDay(for: Date(timeIntervalSince1970: min(a, b)))
        let hi = cal.date(byAdding: .day, value: 1, to: cal.startOfDay(for: Date(timeIntervalSince1970: max(a, b))))!.addingTimeInterval(-1)
        return lo...hi
    }

    /// 기간 안을 단위(주·달·해)로 나눈 막대
    static func buckets(_ rolls: [RollItem], range: ClosedRange<Date>, unit: Calendar.Component) -> [Bucket] {
        let cal = Calendar.current
        var from: Date
        switch unit {
        case .weekOfYear: from = cal.dateInterval(of: .weekOfYear, for: range.lowerBound)?.start ?? range.lowerBound
        case .year: from = cal.dateInterval(of: .year, for: range.lowerBound)?.start ?? range.lowerBound
        default: from = cal.dateInterval(of: .month, for: range.lowerBound)?.start ?? range.lowerBound
        }
        var out: [Bucket] = []
        var i = 0
        while from <= range.upperBound, i < 400 {
            let to = cal.date(byAdding: unit, value: 1, to: from)!
            let lo = from
            out.append(Bucket(id: i, start: lo, end: to, rolls: rolls.filter { let d = Self.start($0); return d >= lo && d < to }))
            from = to
            i += 1
        }
        return out
    }
    private func tile(_ label: String, _ value: Int) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value.formatted()).font(.system(size: 28, weight: .bold)).monospacedDigit()
            Text(label).font(.footnote).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 14).padding(.horizontal, 12)
        .background(RoundedRectangle(cornerRadius: 14).fill(Color(.secondarySystemGroupedBackground)))
    }

    /// 많이 쓴 순위: 이름 · 길이로 비교되는 막대 · 숫자
    @ViewBuilder
    private func ranking(_ title: String, _ items: [Rank], unit: String) -> some View {
        Section(title) {
            let top = items.sorted { $0.count == $1.count ? $0.name < $1.name : $0.count > $1.count }.prefix(5)
            let max = top.first?.count ?? 1
            if top.isEmpty {
                Text("기록이 없어요").foregroundStyle(.secondary)
            } else {
                ForEach(Array(top)) { item in
                    HStack(spacing: 10) {
                        if let film = item.film {
                            FilmCanisterView(stock: film).frame(width: 34, height: 40)
                        }
                        VStack(alignment: .leading, spacing: 6) {
                            Text(item.name).lineLimit(1)
                            GeometryReader { geo in
                                ZStack(alignment: .leading) {
                                    Capsule().fill(Color(.tertiarySystemFill))
                                    Capsule().fill(Theme.safelight).frame(width: max > 0 ? geo.size.width * CGFloat(item.count) / CGFloat(max) : 0)
                                }
                            }
                            .frame(height: 6)
                        }
                        Text("\(item.count)\(unit)").fontWeight(.semibold).monospacedDigit().frame(minWidth: 44, alignment: .trailing)
                    }
                    .padding(.vertical, 2)
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }
}

/// 통계 기간
enum StatsPeriod: String, CaseIterable, Identifiable {
    case days30, months3, months12, thisYear, lastYear, all, custom
    var id: String { rawValue }
    var displayName: String {
        switch self {
        case .days30: "최근 30일"
        case .months3: "최근 3달"
        case .months12: "최근 12달"
        case .thisYear: "올해"
        case .lastYear: "작년"
        case .all: "전체"
        case .custom: "사용자 지정"
        }
    }

    func range(earliest: Date?, now: Date = Date()) -> ClosedRange<Date> {
        let cal = Calendar.current
        let y = cal.component(.year, from: now)
        switch self {
        case .days30: return cal.date(byAdding: .day, value: -29, to: cal.startOfDay(for: now))!...now
        case .months3: return cal.date(byAdding: .month, value: -2, to: cal.dateInterval(of: .month, for: now)!.start)!...now
        case .months12: return cal.date(byAdding: .month, value: -11, to: cal.dateInterval(of: .month, for: now)!.start)!...now
        case .thisYear: return cal.date(from: DateComponents(year: y, month: 1, day: 1))!...now
        case .lastYear:
            let s = cal.date(from: DateComponents(year: y - 1, month: 1, day: 1))!
            return s...cal.date(from: DateComponents(year: y, month: 1, day: 1))!.addingTimeInterval(-1)
        case .all, .custom: return min(earliest ?? now, now)...now
        }
    }

    /// 막대 하나의 단위: 짧으면 주, 길면 달, 2년 넘게 '전체'면 해
    func unit(for range: ClosedRange<Date>?) -> Calendar.Component {
        switch self {
        case .days30, .months3: return .weekOfYear
        case .all, .custom:
            guard let range else { return .month }
            let cal = Calendar.current
            // 사용자 지정은 짧으면 주 단위
            if self == .custom, (cal.dateComponents([.day], from: range.lowerBound, to: range.upperBound).day ?? 0) <= 100 { return .weekOfYear }
            return (cal.dateComponents([.month], from: range.lowerBound, to: range.upperBound).month ?? 0) > 24 ? .year : .month
        default: return .month
        }
    }
    func unitName(for range: ClosedRange<Date>) -> String {
        switch unit(for: range) {
        case .weekOfYear: "주"
        case .year: "해"
        default: "달"
        }
    }
    func rangeText(_ r: ClosedRange<Date>) -> String { "\(Fmt.day.string(from: r.lowerBound)) – \(Fmt.day.string(from: r.upperBound))" }
}

// MARK: 내 장비 (구성·초점거리·조리개·롤당 비용·안 쓴 장비·판 장비). 웹·갤럭시 Stats와 같은 구성

extension StatsView {
    /// 초점거리 구간 (웹 gearStats.ts와 같음)
    static let focalBands: [(name: String, lo: Int, hi: Int)] = [
        ("초광각 ~23mm", 1, 23), ("광각 24–34mm", 24, 34), ("표준 35–60mm", 35, 60), ("중망원 61–135mm", 61, 135), ("망원 136mm~", 136, 10_000),
    ]
    static let apertureBands: [(name: String, hi: Double)] = [("f/1.4 이하", 1.4), ("f/2", 2.0), ("f/2.8", 2.8), ("f/3.5 이상", 99)]

    /// 렌즈가 걸치는 초점거리 구간 (줌은 걸치는 구간마다)
    static func focalBandIndexes(_ lens: LensItem) -> [Int] {
        let o = lens.optics
        guard o.focalMin > 0 else { return [] }
        let hi = max(o.focalMin, o.focalMax)
        return focalBands.indices.filter { focalBands[$0].lo <= hi && focalBands[$0].hi >= o.focalMin }
    }

    static func apertureBandIndex(_ lens: LensItem) -> Int? {
        let text = lens.optics.open.replacingOccurrences(of: "–", with: "-").split(separator: "-").first.map(String.init) ?? ""
        guard let f = Double(text), f > 0 else { return nil }
        return apertureBands.firstIndex { f <= $0.hi + 0.001 }
    }

    /// 롤에 쓴 렌즈 id (처음 렌즈 + 바꾼 렌즈)
    static func lensIDs(_ roll: RollItem) -> Set<UUID> {
        var ids = Set(roll.lensChanges.map(\.lensID))
        if let id = roll.lens?.id { ids.insert(id) }
        return ids
    }

    @ViewBuilder
    func gearStats(_ live: [RollItem]) -> some View {
        let allRolls = rolls.filter { $0.deletedAt == nil }
        let cams = cameras.filter { $0.deletedAt == nil }
        let owned = cams.filter { $0.soldAt == nil }
        let ownedLenses = lenses.filter { $0.soldAt == nil }
        let soldCount = cams.count - owned.count + lenses.count - ownedLenses.count

        // 보유·판매
        Section {
            HStack(spacing: 8) {
                tile("카메라", owned.count)
                tile("렌즈", ownedLenses.count)
                tile("판 장비", soldCount)
            }
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets())
        } header: {
            Text("내 장비")
        } footer: {
            if owned.contains(where: \.digital) { Text("디지털 카메라 \(owned.filter(\.digital).count)대 포함") }
        }

        // 구성: 종류 도넛, 브랜드·마운트 모음
        let kinds = StatSlice.fold(Dictionary(grouping: owned, by: { $0.digital ? "디지털" : $0.bodyStyle.displayName }).map { ($0.key, $0.value.count) })
        if !kinds.isEmpty {
            Section("카메라 종류") {
                DonutChart(slices: kinds, center: "\(owned.count)", centerLabel: "대") { "\($0)대" }
            }
        }
        cloud("카메라 브랜드", Dictionary(grouping: owned.compactMap { $0.brand.nilIfBlank }, by: { $0 }).map { StatSlice(name: $0.key, value: $0.value.count) }, unit: "대")
        cloud("렌즈 마운트", Dictionary(grouping: ownedLenses.compactMap { $0.mount.nilIfBlank }, by: { $0 }).map { StatSlice(name: $0.key, value: $0.value.count) }, unit: "개")

        // 초점거리·조리개: 가진 렌즈 vs 이 기간에 찍은 롤 (각각 몇 %)
        let used = live.map(Self.lensIDs)
        let focalOwned = Self.focalBands.indices.map { i in ownedLenses.filter { Self.focalBandIndexes($0).contains(i) }.count }
        let focalUsed = Self.focalBands.indices.map { i in used.filter { ids in lenses.contains { ids.contains($0.id) && Self.focalBandIndexes($0).contains(i) } }.count }
        let apOwned = Self.apertureBands.indices.map { i in ownedLenses.filter { Self.apertureBandIndex($0) == i }.count }
        let apUsed = Self.apertureBands.indices.map { i in used.filter { ids in lenses.contains { ids.contains($0.id) && Self.apertureBandIndex($0) == i } }.count }
        if focalOwned.contains(where: { $0 > 0 }) || focalUsed.contains(where: { $0 > 0 }) {
            shareColumns("초점거리 (mm)", Self.focalShort, focalOwned, focalUsed)
        }
        if apOwned.contains(where: { $0 > 0 }) || apUsed.contains(where: { $0 > 0 }) {
            shareColumns("최대개방", Self.apertureShort, apOwned, apUsed)
        }

        // 오래 안 쓴 장비: 6개월 넘게 안 썼거나 아직 안 쓴 필름 카메라·렌즈
        let now = Date()
        let cutoff = Calendar.current.date(byAdding: .month, value: -6, to: now) ?? now
        let camLast = owned.filter { !$0.digital }.map { c in (c.displayName, allRolls.filter { $0.camera?.id == c.id }.map(Self.start).max()) }
        let lensLast = ownedLenses.map { l in (l.displayName, allRolls.filter { Self.lensIDs($0).contains(l.id) }.map(Self.start).max()) }
        let idle = (camLast + lensLast).filter { ($0.1 ?? .distantPast) < cutoff }
            .sorted { ($0.1 ?? .distantPast) < ($1.1 ?? .distantPast) }
        if !idle.isEmpty {
            Section {
                ForEach(Array(idle.prefix(8).enumerated()), id: \.offset) { _, item in
                    LabeledContent(item.0) {
                        if let last = item.1 {
                            let m = Calendar.current.dateComponents([.month], from: last, to: now).month ?? 0
                            Text(m >= 12 ? "\(m / 12)년째" : "\(m)개월째")
                        } else {
                            Text("아직 안 씀")
                        }
                    }
                }
            } header: {
                Text("오래 안 쓴 장비")
            } footer: {
                Text("6개월 넘게 롤에 쓰지 않은 카메라·렌즈예요.")
            }
        }
    }

    static let focalShort = ["~23", "24–34", "35–60", "61–135", "136~"]
    static let apertureShort = ["~1.4", "2", "2.8", "3.5~"]

    /// 가진 렌즈(회색)와 찍은 롤(주황)을 구간별 비율로 나란히: 주황이 높으면 가진 것보다 자주 쓰는 구간
    private func shareColumns(_ title: String, _ names: [String], _ owned: [Int], _ used: [Int]) -> some View {
        let ot = max(owned.reduce(0, +), 1), ut = max(used.reduce(0, +), 1)
        struct Col: Identifiable { let id: String; let band: String; let series: String; let pct: Double; let count: String }
        let cols = names.indices.flatMap { i in [
            Col(id: "o\(i)", band: names[i], series: "가진 렌즈", pct: Double(owned[i]) / Double(ot) * 100, count: "\(owned[i])개"),
            Col(id: "u\(i)", band: names[i], series: "찍은 롤", pct: Double(used[i]) / Double(ut) * 100, count: "\(used[i])롤"),
        ] }
        return Section {
            Chart(cols) { c in
                BarMark(x: .value("구간", c.band), y: .value("비율", c.pct), width: .ratio(0.85))
                    .position(by: .value("종류", c.series))
                    .foregroundStyle(by: .value("종류", c.series))
                    .clipShape(UnevenRoundedRectangle(topLeadingRadius: 3, topTrailingRadius: 3))
                    .accessibilityValue("\(c.series) \(c.count), \(Int(c.pct.rounded()))%")
            }
            .chartForegroundStyleScale(["가진 렌즈": Color(.systemGray3), "찍은 롤": Theme.safelight])
            .chartYScale(domain: 0...100)
            .chartXAxis { AxisMarks { _ in AxisValueLabel() } }
            .chartYAxis {
                AxisMarks(position: .leading, values: [0, 50, 100]) { v in
                    AxisGridLine().foregroundStyle(Color(.separator))
                    AxisValueLabel { if let n = v.as(Int.self) { Text("\(n)%") } }
                }
            }
            .chartLegend(position: .top, alignment: .leading, spacing: 10)
            .frame(height: 180)
            .padding(.vertical, 6)
        } header: {
            Text(title)
        } footer: {
            Text("가진 렌즈 \(owned.reduce(0, +))개 · 이 기간 \(used.reduce(0, +))롤. 주황이 더 높은 구간을 더 자주 써요.")
        }
    }

    /// 롤당 비용: 카메라 값 ÷ 그 카메라로 찍은 롤 (여태까지)
    @ViewBuilder
    func perRollCost() -> some View {
        let allRolls = rolls.filter { $0.deletedAt == nil }
        let owned = cameras.filter { $0.deletedAt == nil && $0.soldAt == nil && !$0.digital }
        let perRoll = owned.compactMap { c -> (name: String, cost: Int, n: Int)? in
            let price = PriceSum.value(c.price)
            let n = allRolls.filter { $0.camera?.id == c.id }.count
            return price > 0 && n > 0 ? (c.displayName, price / n, n) : nil
        }.sorted { $0.cost < $1.cost }.prefix(6)
        if !perRoll.isEmpty {
            Section {
                Chart(Array(perRoll), id: \.name) { r in
                    BarMark(x: .value("롤당", r.cost), y: .value("카메라", r.name), height: .ratio(0.6))
                        .foregroundStyle(Theme.safelight)
                        .clipShape(UnevenRoundedRectangle(bottomTrailingRadius: 3, topTrailingRadius: 3))
                        .annotation(position: .trailing, spacing: 6) {
                            Text("\(PriceSum.text(r.cost)) · \(r.n)롤").font(.caption.weight(.semibold)).monospacedDigit().foregroundStyle(.secondary)
                        }
                }
                .chartXAxis(.hidden)
                .chartXScale(range: .plotDimension(endPadding: 110))
                .chartYAxis { AxisMarks { _ in AxisValueLabel().font(.footnote) } }
                .frame(height: CGFloat(perRoll.count) * 40 + 10)
                .padding(.vertical, 6)
            } header: {
                Text("롤당 비용")
            } footer: {
                Text("카메라 구입 금액을 찍은 롤 수로 나눴어요. 많이 찍을수록 내려가요.")
            }
        }
    }
}

// MARK: 통계 탭 · 차트 조각 (웹·갤럭시 Stats와 같은 구성)

enum StatsTab: String, CaseIterable, Identifiable {
    case overview, shooting, gear, money
    var id: String { rawValue }
    var title: String {
        switch self {
        case .overview: "개요"
        case .shooting: "촬영"
        case .gear: "장비"
        case .money: "비용"
        }
    }
}

/// 차트 색: 늘 이 순서로 (돌려 쓰지 않음). 다섯 개를 넘으면 넷 + '그 밖'
enum StatsPalette {
    static let colors: [Color] = [
        Theme.safelight,
        Color(red: 0.16, green: 0.55, blue: 0.52),   // 청록
        Color(red: 0.32, green: 0.43, blue: 0.80),   // 파랑
        Color(red: 0.86, green: 0.64, blue: 0.18),   // 호박
        Color(red: 0.60, green: 0.38, blue: 0.67),   // 자주
    ]
    static let other = Color(.systemGray3)
}

struct StatSlice: Identifiable, Equatable {
    var id: String { name }
    let name: String
    let value: Int

    /// 큰 순서로, 다섯 개를 넘으면 앞 넷 + '그 밖'
    static func fold(_ pairs: [(String, Int)], keep: Int = 4) -> [StatSlice] {
        let sorted = pairs.filter { $0.1 > 0 }.sorted { $0.1 == $1.1 ? $0.0 < $1.0 : $0.1 > $1.1 }
        if sorted.count <= keep + 1 { return sorted.map { StatSlice(name: $0.0, value: $0.1) } }
        return sorted.prefix(keep).map { StatSlice(name: $0.0, value: $0.1) }
            + [StatSlice(name: "그 밖", value: sorted.dropFirst(keep).reduce(0) { $0 + $1.1 })]
    }
}

/// 도넛 + 오른쪽 범례(이름 · 값 · %)
struct DonutChart: View {
    let slices: [StatSlice]
    let center: String
    let centerLabel: String
    var colors: [Color] = StatsPalette.colors
    let valueText: (Int) -> String

    private func color(_ i: Int) -> Color {
        slices[i].name == "그 밖" ? StatsPalette.other : colors[i % colors.count]
    }

    var body: some View {
        let total = max(slices.reduce(0) { $0 + $1.value }, 1)
        HStack(spacing: 18) {
            Chart(Array(slices.enumerated()), id: \.element.id) { i, s in
                SectorMark(angle: .value("값", s.value), innerRadius: .ratio(0.64), angularInset: 1.5)
                    .cornerRadius(3)
                    .foregroundStyle(color(i))
            }
            .chartLegend(.hidden)
            .frame(width: 118, height: 118)
            .overlay {
                VStack(spacing: 0) {
                    Text(center).font(.system(size: 20, weight: .bold, design: .rounded)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
                    Text(centerLabel).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                }
                .frame(width: 70)
            }
            VStack(alignment: .leading, spacing: 9) {
                ForEach(Array(slices.enumerated()), id: \.element.id) { i, s in
                    HStack(spacing: 7) {
                        Circle().fill(color(i)).frame(width: 9, height: 9)
                        Text(s.name).font(.subheadline).lineLimit(1)
                        Spacer(minLength: 4)
                        Text(valueText(s.value)).font(.subheadline.weight(.semibold)).monospacedDigit().lineLimit(1)
                        Text("\(Int((Double(s.value) / Double(total) * 100).rounded()))%")
                            .font(.caption).foregroundStyle(.secondary).monospacedDigit().frame(width: 34, alignment: .trailing)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
        .padding(.vertical, 6)
    }
}

/// 많이 쓴 것일수록 크게: 글자 크기로 비교하는 태그 모음
struct TagCloud: View {
    let items: [StatSlice]
    let unit: String
    var body: some View {
        let top = Array(items.sorted { $0.value == $1.value ? $0.name < $1.name : $0.value > $1.value }.prefix(14))
        let hi = Double(top.first?.value ?? 1), lo = Double(top.last?.value ?? 1)
        FlowLayout(spacing: 6) {
            ForEach(Array(top.enumerated()), id: \.element.id) { i, t in
                let r = hi > lo ? (Double(t.value) - lo) / (hi - lo) : 1
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(t.name).font(.system(size: 13 + 9 * r, weight: i == 0 ? .bold : .semibold)).lineLimit(1)
                    Text("\(t.value)\(unit)").font(.caption2.weight(.semibold)).monospacedDigit().foregroundStyle(.secondary)
                }
                .padding(.horizontal, 10).padding(.vertical, 5)
                .background(Capsule().fill(i == 0 ? Theme.safelight.opacity(0.16) : Color(.tertiarySystemFill)))
                .foregroundStyle(i == 0 ? Theme.safelight : .primary)
                .fixedSize()
            }
        }
    }
}

/// 줄을 넘치면 다음 줄로 이어 놓는 배치
struct FlowLayout: Layout {
    var spacing: CGFloat = 6
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, maxX: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > 0, x + s.width > width { x = 0; y += row + spacing; row = 0 }
            x += s.width + spacing; row = max(row, s.height); maxX = max(maxX, x - spacing)
        }
        return CGSize(width: proposal.width ?? maxX, height: y + row)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, row: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > bounds.minX, x + s.width > bounds.maxX { x = bounds.minX; y += row + spacing; row = 0 }
            v.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(s))
            x += s.width + spacing; row = max(row, s.height)
        }
    }
}

/// 설정 화면 미리보기: 최근 12달 롤 수 · 달별 막대 · 사진 · 가장 많이 쓴 필름
struct StatsPreviewCard: View {
    @Query private var rolls: [RollItem]
    var body: some View {
        let all = rolls.filter { $0.deletedAt == nil }
        let range = StatsPeriod.months12.range(earliest: nil)
        let live = all.filter { range.contains(StatsView.start($0)) }
        let buckets = StatsView.buckets(live, range: range, unit: .month)
        let photos = live.reduce(0) { $0 + max($1.frameCount ?? 0, $1.frames?.count ?? 0) }
        let film = Dictionary(grouping: live, by: \.filmStockID).max { $0.value.count < $1.value.count }?.value.first
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text("\(live.count)").font(.system(size: 30, weight: .bold, design: .rounded)).monospacedDigit()
                Text("롤 · 최근 12달").font(.subheadline).foregroundStyle(.secondary)
                Spacer()
                Text("사진 \(photos.formatted())장").font(.subheadline.weight(.semibold)).monospacedDigit()
            }
            Chart(buckets) { b in
                BarMark(x: .value("달", b.start, unit: .month), y: .value("롤", b.count), width: .ratio(0.62))
                    .foregroundStyle(b.count > 0 ? Theme.safelight : Color(.tertiarySystemFill))
                    .clipShape(UnevenRoundedRectangle(topLeadingRadius: 2, topTrailingRadius: 2))
            }
            .chartYAxis(.hidden)
            .chartXAxis {
                AxisMarks(values: .stride(by: .month, count: 3)) { _ in AxisValueLabel(format: .dateTime.month(.narrow), centered: true) }
            }
            .frame(height: 64)
            if let film {
                HStack(spacing: 8) {
                    if let stock = film.film { FilmCanisterView(stock: stock).frame(width: 18, height: 22) }
                    Text("가장 많이 쓴 필름").font(.footnote).foregroundStyle(.secondary)
                    Spacer()
                    Text(film.filmName).font(.footnote.weight(.semibold)).lineLimit(1)
                }
            }
        }
        .padding(.vertical, 6)
        .accessibilityElement(children: .combine)
    }
}
