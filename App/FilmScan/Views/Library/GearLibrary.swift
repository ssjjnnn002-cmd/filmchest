import SwiftUI
import SwiftData
import PhotosUI
#if os(iOS)
import UIKit
#endif
import FilmScanCore

enum GearTab: String, CaseIterable, Identifiable {
    case camera, lens, filter, film
    var id: String { rawValue }
    var title: String {
        switch self {
        case .camera: "카메라"
        case .lens: "렌즈"
        case .filter: "액세서리"
        case .film: "필름"
        }
    }
}

private let filterNames = ["UV", "CPL", "ND2", "ND4", "ND8", "ND16", "Yellow", "Orange", "Red", "Green", "Soft",
                           "Black Pro-Mist 1/8", "Black Pro-Mist 1/4", "Black Pro-Mist 1/2"]
private let filterDiameters = ["37", "39", "40.5", "43", "46", "49", "52", "55", "58", "62", "67", "72", "77", "82"]

enum PriceText {
    /// 숫자만 쉼표로 묶는다. 글자가 섞인 예전 메모는 그대로 둔다.
    static func grouped(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty else { return "" }
        guard trimmed.allSatisfy({ $0.isNumber || $0 == "," }) else { return raw }
        let digits = trimmed.filter(\.isNumber)
        guard !digits.isEmpty else { return "" }
        let body = digits.drop(while: { $0 == "0" })
        let normalized = body.isEmpty ? "0" : String(body)
        var out = ""
        for (index, character) in normalized.reversed().enumerated() {
            if index > 0, index.isMultiple(of: 3) { out.append(",") }
            out.append(character)
        }
        return String(out.reversed())
    }
}

enum SellerDirectory {
    private static let key = "filmscan.knownSellers"
    private static let hiddenKey = "filmscan.hiddenSellers"

    static func all() -> [String] {
        UserDefaults.standard.stringArray(forKey: key) ?? []
    }

    static func remember(_ raw: String) {
        let name = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        var list = all().filter { $0.caseInsensitiveCompare(name) != .orderedSame }
        list.insert(name, at: 0)
        UserDefaults.standard.set(Array(list.prefix(40)), forKey: key)
        let hidden = hiddenNames().filter { $0.caseInsensitiveCompare(name) != .orderedSame }
        UserDefaults.standard.set(hidden, forKey: hiddenKey)
    }

    /// 추천 목록에서만 뺀다. 장비에 적힌 구입처는 그대로다.
    static func forget(_ raw: String) {
        let name = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        let list = all().filter { $0.caseInsensitiveCompare(name) != .orderedSame }
        UserDefaults.standard.set(list, forKey: key)
        var hidden = hiddenNames().filter { $0.caseInsensitiveCompare(name) != .orderedSame }
        hidden.insert(name, at: 0)
        UserDefaults.standard.set(Array(hidden.prefix(40)), forKey: hiddenKey)
    }

    private static func hiddenNames() -> [String] {
        UserDefaults.standard.stringArray(forKey: hiddenKey) ?? []
    }
}

/// 판 장비: 날짜를 고르면 '판 장비'로 옮긴다 (지우기로 되돌린다)
struct SoldFields: View {
    @Binding var hasDate: Bool
    @Binding var date: Date
    @Binding var price: String

    var body: some View {
        Section {
            OptionalDateRow(label: "판 날짜", isSet: $hasDate, date: $date)
            if hasDate {
                LabeledField("판 금액", text: $price)
                    #if os(iOS)
                    .keyboardType(.numberPad)
                    #endif
                    .onChange(of: price) { _, new in
                        let next = PriceText.grouped(new)
                        if next != new { price = next }
                    }
            }
        } header: {
            Text("판매")
        } footer: {
            Text("판 날짜를 넣으면 목록 맨 아래 '판 장비'로 옮겨요.")
        }
    }
}

struct PurchaseFields: View {
    @Binding var hasDate: Bool
    @Binding var date: Date
    @Binding var price: String
    @Binding var seller: String
    @Query(sort: \CameraItem.createdAt) private var cameras: [CameraItem]
    @Query(sort: \LensItem.createdAt) private var lenses: [LensItem]
    @Query(sort: \FilterItem.createdAt) private var filters: [FilterItem]
    @Query(sort: \FilmLotItem.createdAt) private var lots: [FilmLotItem]
    @State private var sellerRevision = 0

    private var suggestions: [String] {
        _ = sellerRevision
        let blocked = Set(UserDefaults.standard.stringArray(forKey: "filmscan.hiddenSellers")?.map { $0.lowercased() } ?? [])
        let used = (cameras.map(\.seller) + lenses.map(\.seller) + filters.map(\.seller) + lots.map(\.seller)).compactMap { $0?.nilIfBlank }
        var seen = Set<String>()
        var list: [String] = []
        for name in SellerDirectory.all() + used {
            let key = name.lowercased()
            guard !blocked.contains(key), seen.insert(key).inserted else { continue }
            list.append(name)
        }
        let query = seller.trimmingCharacters(in: .whitespacesAndNewlines)
        return list.filter { query.isEmpty || ($0.localizedCaseInsensitiveContains(query) && $0.caseInsensitiveCompare(query) != .orderedSame) }
    }

    var body: some View {
        Section("구입") {
            // 처음부터 달력으로 고른다. 고르면 기록되고, 지우기로 비운다.
            OptionalDateRow(label: "구입 날짜", isSet: $hasDate, date: $date)
            LabeledField("구입 금액", text: $price)
                #if os(iOS)
                .keyboardType(.numberPad)
                #endif
                .onChange(of: price) { _, new in
                    let next = PriceText.grouped(new)
                    if next != new { price = next }
                }
            LabeledField("구입처", text: $seller)
            let hits = Array(suggestions.prefix(8))
            if !hits.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack {
                        ForEach(hits, id: \.self) { name in
                            HStack(spacing: 2) {
                                Button(name) { seller = name }
                                Button {
                                    SellerDirectory.forget(name)
                                    sellerRevision += 1
                                } label: {
                                    Image(systemName: "xmark")
                                        .font(.caption2.weight(.bold))
                                }
                                .accessibilityLabel("\(name) 추천 지우기")
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                        }
                    }
                }
            }
        }
        .onAppear {
            let next = PriceText.grouped(price)
            if next != price { price = next }
        }
    }
}

struct GearBrowser: View {
    let tab: GearTab
    var layout: LayoutMode = .grid
    var tag: String? = nil
    var search = ""
    var grouped = false
    var filmGroup: GearGroup = .brand
    var filmSort: FilmLotSort = .name
    var filmSortDesc = false
    @Query private var allRolls: [RollItem]
    @Query(sort: \LensItem.createdAt) private var allLenses: [LensItem]
    @Query(sort: \FilterItem.createdAt) private var allFilters: [FilterItem]
    @Query(sort: \FilmLotItem.createdAt, order: .reverse) private var allLots: [FilmLotItem]
    @State private var lensEdit: LensItem?
    @State private var filterEdit: FilterItem?
    @State private var lotEdit: FilmLotItem?

    private func keep(_ tags: [String], _ text: [String]) -> Bool {
        if let tag, !tags.contains(tag) { return false }
        let q = search.trimmingCharacters(in: .whitespaces)
        return q.isEmpty || SearchAlias.matches(q, text + tags)
    }
    private var lenses: [LensItem] { allLenses.filter { keep($0.tags, [$0.displayName, $0.specLine, $0.mount]) } }
    private var filters: [FilterItem] { allFilters.filter { keep($0.tags, [$0.name, $0.kindName, $0.diameterText]) } }
    private var lots: [FilmLotItem] { allLots.filter { keep([], [$0.title, $0.metaLine]) } }
    private var sortedLots: [FilmLotItem] {
        let used = Dictionary(allRolls.filter { $0.deletedAt == nil }.map { ($0.filmStockID, 1) }, uniquingKeysWith: +)
        func name(_ l: FilmLotItem) -> String { l.title.lowercased() }
        let asc: [FilmLotItem]
        switch filmSort {
        case .name: asc = lots.sorted { name($0) < name($1) }
        case .count: asc = lots.sorted { ($0.count, name($0)) < ($1.count, name($1)) }
        case .usage: asc = lots.sorted { (used[$0.filmStockID] ?? 0, name($0)) < (used[$1.filmStockID] ?? 0, name($1)) }
        }
        return filmSortDesc ? asc.reversed() : asc
    }
    private var hasAny: Bool {
        switch tab {
        case .camera: true
        case .lens: !allLenses.isEmpty
        case .filter: !allFilters.isEmpty
        case .film: !allLots.isEmpty
        }
    }

    var body: some View {
        Group {
            switch tab {
            case .camera:
                EmptyView()
            case .lens:
                if allLenses.isEmpty { empty("렌즈가 없어요", "가진 렌즈를 등록해 보세요.") }
                else if lenses.isEmpty { noMatch }
                else {
                    // 판 렌즈는 맨 아래 '판 장비'로
                    let owned = lenses.filter { $0.soldAt == nil }, sold = lenses.filter { $0.soldAt != nil }
                    sections(tagSections(owned, grouped: grouped, tags: \.tags) + (sold.isEmpty ? [] : [(title: Optional("판 장비"), items: sold)])) { items in
                        if layout == .grid {
                            grid(items) { lens in Button { lensEdit = lens } label: { LensGearCard(lens: lens) }.buttonStyle(.plain) }
                        } else {
                            rows(items) { lens in Button { lensEdit = lens } label: { LensGearRow(lens: lens) }.buttonStyle(.plain) }
                        }
                    }
                }
            case .filter:
                if allFilters.isEmpty { empty("액세서리가 없어요", "필터, 그립, 스트랩처럼 가진 장비를 등록해 보세요.") }
                else if filters.isEmpty { noMatch }
                else {
                    // 묶지 않을 때는 유형별로 나눠 보여 준다
                    let secs = grouped ? tagSections(filters, grouped: true, tags: \.tags)
                        : Dictionary(grouping: filters, by: \.kindName).sorted { kindOrder($0.key) < kindOrder($1.key) }.map { (title: Optional($0.key), items: $0.value) }
                    sections(secs) { items in
                        if layout == .grid {
                            grid(items) { f in Button { filterEdit = f } label: { FilterGearCard(filter: f) }.buttonStyle(.plain) }
                        } else {
                            rows(items) { f in Button { filterEdit = f } label: { FilterGearRow(filter: f) }.buttonStyle(.plain) }
                        }
                    }
                }
            case .film:
                if allLots.isEmpty { empty("필름 재고가 없어요", "가진 롤을 등록해 보세요.") }
                else if lots.isEmpty { noMatch }
                else {
                    // 브랜드·ISO·종류·규격으로 묶고, 묶음 안은 알파벳·재고량·자주 사용 순 (오름/내림)
                    // 내림차순이면 묶음 순서까지 통째로 반대
                    let secs = filmSortDesc ? Array(groupSections(sortedLots) { $0.groupKey(filmGroup) }.reversed()) : groupSections(sortedLots) { $0.groupKey(filmGroup) }
                    sections(secs) { items in
                        if layout == .grid {
                            grid(items) { lot in
                                Button { lotEdit = lot } label: { FilmGearCard(lot: lot) }.buttonStyle(.plain)
                                    // − + 는 카드 맨 아래 줄 (칸을 눌러 여는 것과 따로)
                                    .overlay(alignment: .bottom) { LotStepper(lot: lot).padding(.bottom, 12) }
                            }
                        } else {
                            rows(items) { lot in
                                Button { lotEdit = lot } label: { FilmGearRow(lot: lot) }.buttonStyle(.plain)
                                    .overlay(alignment: .trailing) { LotStepper(lot: lot).padding(.trailing, 12) }
                            }
                        }
                    }
                }
            }
        }
        .sheet(item: $lensEdit) { LensEditView(lens: $0, mount: $0.mount) }
        .sheet(item: $filterEdit) { FilterEditView(filter: $0) }
        .sheet(item: $lotEdit) { FilmLotEditView(lot: $0) }
    }

    private func kindOrder(_ kind: String) -> Int { AccessoryKinds.all().firstIndex(of: kind) ?? 999 }

    private var noMatch: some View {
        ContentUnavailableView("맞는 장비가 없어요", systemImage: "magnifyingglass").padding(.top, 40)
    }

    private func sections<Item: Identifiable, Content: View>(_ secs: [(title: String?, items: [Item])],
                                                            @ViewBuilder content: @escaping ([Item]) -> Content) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            ForEach(Array(secs.enumerated()), id: \.offset) { _, sec in
                VStack(alignment: .leading, spacing: 8) {
                    if let title = sec.title {
                        Text("\(title) · \(sec.items.count)")
                            .font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
                            .padding(.horizontal, 4)
                    }
                    content(sec.items)
                }
            }
        }
    }

    private func grid<Item: Identifiable, Cell: View>(_ items: [Item], @ViewBuilder cell: @escaping (Item) -> Cell) -> some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 160, maximum: 260), spacing: 12, alignment: .top)], spacing: 12) {
            ForEach(items) { item in
                cell(item).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            }
        }
    }

    private func rows<Item: Identifiable, Row: View>(_ items: [Item], @ViewBuilder row: @escaping (Item) -> Row) -> some View {
        LazyVStack(spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                row(item)
                if index < items.count - 1 { Divider().padding(.leading, 96) }
            }
        }
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 18))
    }

    private func empty(_ title: String, _ message: String) -> some View {
        ContentUnavailableView {
            Label(title, systemImage: "shippingbox")
        } description: {
            Text(message)
        }
        .padding(.top, 40)
    }
}

private struct GearCardChrome: ViewModifier {
    func body(content: Content) -> some View {
        content
            .padding(14)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 18))
            .clipShape(RoundedRectangle(cornerRadius: 18))
            .overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(.black.opacity(0.06)))
    }
}

private struct LensGearCard: View {
    let lens: LensItem
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            // 사진이 없으면 기본 렌즈 모형 (웹·갤럭시와 같음)
            if lens.photo == nil {
                DummyLensImage(brand: lens.brand, model: lens.model, mount: lens.mount).frame(height: 110)
            } else {
                GearPhotoThumb(data: lens.photo, symbol: "camera.aperture", card: true)
            }
            // 브랜드는 이름 위에 작게 (필름·카메라와 같은 방식)
            VStack(alignment: .leading, spacing: 1) {
                Text(lens.brand.nilIfBlank ?? " ").font(.caption.weight(.medium)).foregroundStyle(.secondary).lineLimit(1)
                Text(lens.model.isEmpty ? "렌즈" : lens.model).font(.headline).lineLimit(2)
            }
            .frame(maxWidth: .infinity, minHeight: 62, alignment: .topLeading)
            Text(lens.specLine.isEmpty ? " " : lens.specLine)
                .font(.caption2).foregroundStyle(.secondary).lineLimit(2, reservesSpace: true)
                .frame(maxWidth: .infinity, alignment: .topLeading)
                .opacity(lens.specLine.isEmpty ? 0 : 1)
            TagLine(tags: lens.tags)
        }
        .modifier(GearCardChrome())
    }
}

private struct LensGearRow: View {
    let lens: LensItem
    var body: some View {
        HStack(spacing: 14) {
            Group {
                if lens.photo == nil { DummyLensImage(brand: lens.brand, model: lens.model, mount: lens.mount) }
                else { GearPhotoThumb(data: lens.photo, symbol: "camera.aperture") }
            }
            .frame(width: 68, height: 52).clipShape(RoundedRectangle(cornerRadius: 8))
            VStack(alignment: .leading, spacing: 2) {
                if let brand = lens.brand.nilIfBlank {
                    Text(brand).font(.caption2.weight(.medium)).foregroundStyle(.secondary).lineLimit(1)
                }
                Text(lens.model.nilIfBlank ?? "렌즈")
                    .font(.subheadline.weight(.semibold)).lineLimit(1)
                Text(lens.specLine.nilIfBlank ?? lens.mount.nilIfBlank ?? " ").font(.caption).foregroundStyle(.secondary).lineLimit(1)
                TagLine(tags: lens.tags)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
    }
}

private struct FilterGearCard: View {
    let filter: FilterItem
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if filter.isFilter {
                FilterRingView(glass: filter.glass).frame(height: 110).frame(maxWidth: .infinity)
            } else {
                GearPhotoThumb(data: filter.photo, symbol: "shippingbox", card: true)
            }
            Text(filter.name.isEmpty ? filter.kindName : filter.name).font(.headline).lineLimit(2, reservesSpace: true)
                .frame(maxWidth: .infinity, alignment: .topLeading)
            Text(filter.subLine).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            TagLine(tags: filter.tags)
        }
        .modifier(GearCardChrome())
    }
}

private struct FilterGearRow: View {
    let filter: FilterItem
    var body: some View {
        HStack(spacing: 14) {
            Group {
                if filter.isFilter { FilterRingView(glass: filter.glass) } else { GearPhotoThumb(data: filter.photo, symbol: "shippingbox") }
            }
            .frame(width: 68, height: 52).clipShape(RoundedRectangle(cornerRadius: 8))
            VStack(alignment: .leading, spacing: 3) {
                Text(filter.name.isEmpty ? filter.kindName : filter.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                Text(filter.subLine).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                TagLine(tags: filter.tags)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
    }
}

private struct FilmGearCard: View {
    let lot: FilmLotItem
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            // 상자 그림을 썸네일처럼 칸 너비에 꽉 채운다 (상자 비율 1.6 : 1, 모든 칸 같은 높이)
            Color.clear
                .aspectRatio(1.6, contentMode: .fit)
                .frame(maxWidth: .infinity)
                .overlay { FilmCanisterView(stock: FilmStockCatalog.stock(id: lot.filmStockID), format: lot.format, fill: true) }
                .clipShape(RoundedRectangle(cornerRadius: 8))
                // 부족·기한 지남은 상자 그림 모서리에 (아래 − + 와 겹치지 않게)
                .overlay(alignment: .topLeading) { lot.statusBadge.padding(6) }
            // 브랜드는 이름 위에 작게 (필름 이름이 먼저 눈에 들어오게)
            VStack(alignment: .leading, spacing: 1) {
                let stock = FilmStockCatalog.stock(id: lot.filmStockID)
                Text(stock?.brand.nilIfBlank ?? " ").font(.caption.weight(.medium)).foregroundStyle(.secondary).lineLimit(1)
                Text(stock.map { $0.brand.isEmpty ? $0.name : $0.name } ?? lot.title).font(.headline).lineLimit(2)
            }
            .frame(maxWidth: .infinity, minHeight: 62, maxHeight: 62, alignment: .topLeading)
            // 칸 높이를 모두 같게: 이름 두 줄 자리, 정보 한 줄, 수량 한 줄
            Text(lot.metaLine).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            // 맨 아래 줄은 − 수량 + 자리 (카드 위에 얹는다)
            Color.clear.frame(height: 34)
        }
        .modifier(GearCardChrome())
    }
}

private struct FilmGearRow: View {
    let lot: FilmLotItem
    var body: some View {
        HStack(spacing: 14) {
            FilmCanisterView(stock: FilmStockCatalog.stock(id: lot.filmStockID), format: lot.format, fill: true)
                .frame(width: 64, height: 40)
                .clipShape(RoundedRectangle(cornerRadius: 6))
            VStack(alignment: .leading, spacing: 2) {
                let stock = FilmStockCatalog.stock(id: lot.filmStockID)
                // 짧은 브랜드 줄 끝에 부족·기한 지남 (이름·정보 줄과 겹치지 않게)
                HStack(spacing: 6) {
                    if let brand = stock?.brand.nilIfBlank {
                        Text(brand).font(.caption2.weight(.medium)).foregroundStyle(.secondary).lineLimit(1)
                    }
                    lot.statusBadge
                }
                Text(stock.map { $0.brand.isEmpty ? $0.displayName : $0.name } ?? lot.title).font(.subheadline.weight(.semibold)).lineLimit(1)
                Text(lot.metaLine).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer(minLength: 0)
            // 오른쪽 − 수량 + 자리 (줄 위에 얹는다)
            Color.clear.frame(width: LotStepper.width, height: 1)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
    }
}

private struct GearPhotoThumb: View {
    let data: Data?
    var symbol: String
    /// 바둑판 카드: 그냥 사진이면 카드 위쪽·양옆을 꽉 채운다 (높이는 다른 카드와 같게)
    var card = false
    private var bleed: Bool { data.map { !$0.isCutoutPNG } ?? false }
    var body: some View {
        if card {
            if bleed {
                thumb.frame(height: 124).frame(maxWidth: .infinity).clipped().padding(.horizontal, -14).padding(.top, -14)
            } else {
                thumb.frame(height: 110)
            }
        } else {
            thumb
        }
    }
    private var thumb: some View {
        Group {
            if data != nil {
                CameraImageView(data: data, fill: bleed)
            } else {
                Image(systemName: symbol)
                    .font(.largeTitle)
                    .foregroundStyle(.tertiary)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
    }
}

private extension FilterItem {
    var subLine: String { [kindName, diameterText.nilIfBlank, price?.nilIfBlank.map { PriceSum.text(PriceSum.value($0)) }].compactMap { $0 }.joined(separator: " · ") }
}

private extension FilmLotItem {
    var metaLine: String { [format.displayName, exposures.map { "\($0)장" }, storageText].compactMap { $0 }.joined(separator: " · ") }
    /// 부족·기한 지남 둥근 표시 (웹·갤럭시와 같음)
    @ViewBuilder var statusBadge: some View {
        if expired {
            Text(expiredText.map { "기한 \($0) 지남" } ?? "기한 지남").font(.caption2.weight(.bold)).foregroundStyle(.white).lineLimit(1).fixedSize()
                .padding(.horizontal, 7).padding(.vertical, 3).background(Color.red, in: Capsule())
        } else if low {
            // 부드러운 버터색 바탕 + 진한 갈색 글씨 (웹·갤럭시와 같음)
            Text("재고 부족").font(.caption2.weight(.bold)).foregroundStyle(Color(red: 0.48, green: 0.35, blue: 0)).lineLimit(1).fixedSize()
                .padding(.horizontal, 7).padding(.vertical, 3).background(Color(red: 0.99, green: 0.88, blue: 0.54), in: Capsule())
        }
    }
}

/// 재고 칸에서 바로 한 롤씩 빼고 더하기: [− 3롤 +]
struct LotStepper: View {
    @Bindable var lot: FilmLotItem
    static let width: CGFloat = 116

    var body: some View {
        HStack(spacing: 0) {
            Button { if lot.count > 0 { lot.count -= 1 } } label: {
                Image(systemName: "minus").font(.subheadline.weight(.bold)).frame(width: 36, height: 34).contentShape(Rectangle())
            }
            .disabled(lot.count <= 0)
            .accessibilityLabel("한 롤 빼기")
            Text("\(lot.count)롤").font(.callout.weight(.bold)).monospacedDigit().lineLimit(1).fixedSize()
                .frame(minWidth: 44)
                .contentTransition(.numericText())
            Button { lot.count += 1 } label: {
                Image(systemName: "plus").font(.subheadline.weight(.bold)).frame(width: 36, height: 34).contentShape(Rectangle())
            }
            .accessibilityLabel("한 롤 더하기")
        }
        .buttonStyle(.borderless)
        .tint(Theme.safelight)
        .frame(width: Self.width, height: 34)
        .background(Capsule().fill(Color(.tertiarySystemFill)))
        .sensoryFeedback(.selection, trigger: lot.count)
        .animation(.snappy, value: lot.count)
    }
}

struct GearPhotoEditor: View {
    @Binding var photo: Data?
    var symbol: String = "photo"
    /// 사진이 없을 때 보일 그림 (렌즈 기본 모형)
    var placeholder: AnyView? = nil
    @State private var pickerItem: PhotosPickerItem?
    @State private var showCamera = false
    @State private var cameraUnavailable = false
    @State private var lifting = false
    @State private var liftFailed = false
    @State private var canLift = false
    @State private var cut: CutoutSource?
    @State private var editingCut: CutoutSource?

    var body: some View {
        Section {
            ZStack {
                Group {
                    if let photo {
                        CameraImageView(data: photo)
                    } else if let placeholder {
                        placeholder
                    } else {
                        Image(systemName: symbol)
                            .font(.system(size: 42, weight: .light))
                            .foregroundStyle(.tertiary)
                    }
                }
                .frame(height: 160)
                .frame(maxWidth: .infinity)
                if lifting {
                    ProgressView("배경 지우는 중…")
                        .padding()
                        .background(.regularMaterial, in: .rect(cornerRadius: 10))
                }
            }
            .listRowSeparator(.hidden)
            #if os(iOS)
            // 늘 보인다. 카메라를 못 쓰는 때(맥 iPhone 미러링 등)는 안내만 띄운다
            Button("사진 찍기", systemImage: "camera") {
                if UIImagePickerController.isSourceTypeAvailable(.camera) { showCamera = true } else { cameraUnavailable = true }
            }
            #endif
            PhotosPicker(selection: $pickerItem, matching: .images) {
                Label("앨범에서 사진 고르기", systemImage: "photo")
            }
            if canLift, let current = photo {
                Button("배경 지우기", systemImage: "wand.and.stars") {
                    Task {
                        lifting = true
                        if let c = await SubjectLifter.cutout(current), let lifted = await SubjectLifter.compose(c) { cut = c; photo = lifted; canLift = false } else { liftFailed = true }
                        lifting = false
                    }
                }
                .disabled(lifting)
            }
            #if os(iOS)
            if photo != nil {
                Button("배경 다듬기", systemImage: "paintbrush.pointed") {
                    Task {
                        if cut == nil, let photo { cut = await SubjectLifter.source(from: photo) }
                        editingCut = cut
                    }
                }
                .disabled(lifting)
            }
            #endif
            if photo != nil {
                Button("사진 지우기", systemImage: "trash", role: .destructive) {
                    photo = nil
                    cut = nil
                    liftFailed = false
                }
            }
        } header: {
            Text("사진")
        } footer: {
            if liftFailed {
                Text("배경을 찾지 못했어요. 배경 다듬기로 직접 지울 수 있어요.")
            }
        }
        .onChange(of: pickerItem) { _, item in
            guard let item else { return }
            Task { await usePhoto(try? await item.loadTransferable(type: Data.self)) }
        }
        #if os(iOS)
        .alert("카메라를 쓸 수 없어요", isPresented: $cameraUnavailable) {
            Button("확인", role: .cancel) {}
        } message: {
            Text("맥의 iPhone 미러링 중에는 카메라가 열리지 않아요. 휴대폰에서 직접 눌러 주세요.")
        }
        .fullScreenCover(isPresented: $showCamera) {
            SystemCameraPicker { data in
                showCamera = false
                if let data { Task { await usePhoto(data) } }
            }
            .ignoresSafeArea()
        }
        .fullScreenCover(item: $editingCut) { cut in
            CutoutEditorView(source: cut) { edited in
                editingCut = nil
                guard let edited else { return }
                Task {
                    if let data = await SubjectLifter.compose(edited) { self.cut = edited; photo = data; canLift = false; liftFailed = false }
                }
            }
        }
        #endif
    }

    private func usePhoto(_ data: Data?) async {
        guard let data else { return }
        lifting = true
        liftFailed = false
        cut = nil
        // 배경이 이미 투명한 PNG는 그대로, 그냥 사진은 사진 그대로 (배경 지우기는 버튼으로 고를 때만)
        if let ready = await SubjectLifter.alreadyTransparent(data) {
            photo = ready
            canLift = false
        } else {
            photo = data
            canLift = true
        }
        lifting = false
    }
}

/// 액세서리 추가·수정 (필터, 그립, 스트랩 … 유형은 사용자가 더할 수 있다)
struct FilterEditView: View {
    let filter: FilterItem?
    var presetKind: String? = nil
    var onSaved: ((FilterItem) -> Void)? = nil
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    @State private var kind = AccessoryKinds.filter
    @State private var name = ""
    @State private var diameter = ""
    @State private var glass: String?
    @State private var photo: Data?
    @State private var hasDate = false
    @State private var date = Date()
    @State private var price = ""
    @State private var seller = ""
    @State private var tags: [String] = []
    @State private var confirm = false
    @State private var addingKind = false
    @State private var newKind = ""
    @State private var kinds = AccessoryKinds.all()

    private var isFilter: Bool { kind == AccessoryKinds.filter }

    var body: some View {
        NavigationStack {
            Form {
                // 렌즈 필터는 사진 대신 늘 기본 그림 (모양만 고른다)
                if isFilter {
                    Section { FilterRingView(glass: glass).frame(height: 190).frame(maxWidth: .infinity).padding(.vertical, 8) }
                } else {
                    GearPhotoEditor(photo: $photo, symbol: "shippingbox")
                }
                Section("액세서리") {
                    Picker("유형", selection: Binding(get: { kind }, set: { v in
                        if v == "__add" { addingKind = true } else { kind = v }
                    })) {
                        ForEach(kinds, id: \.self) { Text($0).tag($0) }
                        Text("유형 추가…").tag("__add")
                    }
                    TextField(isFilter ? "종류 (예: UV, ND8)" : "이름", text: $name)
                    if isFilter {
                        let hits = filterNames.filter { name.isEmpty || $0.localizedCaseInsensitiveContains(name) }.filter { $0 != name }.prefix(8)
                        if !hits.isEmpty {
                            chipRow(Array(hits)) { name = $0 }
                        }
                        HStack {
                            Text("직경")
                            TextField("", text: $diameter)
                                .multilineTextAlignment(.trailing)
                                #if os(iOS)
                                .keyboardType(.decimalPad)
                                #endif
                            Text("mm").foregroundStyle(.secondary)
                        }
                        .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
                        chipRow(filterDiameters.filter { $0 != diameter }) { diameter = $0 }
                    }
                }
                if isFilter { GlassPicker(glass: $glass) }
                TagField(tags: $tags)
                PurchaseFields(hasDate: $hasDate, date: $date, price: $price, seller: $seller)
                if filter != nil {
                    Section { Button("액세서리 삭제", role: .destructive) { confirm = true } }
                }
            }
            .navigationTitle(filter == nil ? "액세서리 추가" : "액세서리 수정")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("취소") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("저장") { save() }.disabled(name.nilIfBlank == nil)
                }
            }
            .alert("유형 추가", isPresented: $addingKind) {
                TextField("예: 핫슈 수평계", text: $newKind)
                Button("추가") {
                    if let k = newKind.nilIfBlank {
                        AccessoryKinds.add(k)
                        kinds = AccessoryKinds.all()
                        kind = k
                    }
                    newKind = ""
                }
                Button("취소", role: .cancel) { newKind = "" }
            }
            .onAppear {
                if let presetKind { kind = presetKind }
                guard let filter else { return }
                kind = filter.kindName
                if !kinds.contains(kind) { AccessoryKinds.add(kind); kinds = AccessoryKinds.all() }
                name = filter.name
                diameter = filter.diameter
                glass = filter.glass
                photo = filter.photo
                hasDate = filter.purchasedAt != nil
                date = filter.purchasedAt ?? Date()
                price = filter.price ?? ""
                seller = filter.seller ?? ""
                tags = filter.tags
            }
            .confirmationDialog("이 액세서리를 삭제할까요?", isPresented: $confirm, titleVisibility: .visible) {
                Button("삭제", role: .destructive) {
                    if let filter { context.delete(filter) }
                    dismiss()
                }
            }
        }
    }

    private func chipRow(_ items: [String], pick: @escaping (String) -> Void) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack {
                ForEach(items, id: \.self) { item in
                    Button(item) { pick(item) }.buttonStyle(.bordered).controlSize(.small)
                }
            }
        }
    }

    private func save() {
        let target = filter ?? {
            let item = FilterItem(name: "")
            context.insert(item)
            return item
        }()
        target.kind = kind
        target.name = name.trimmingCharacters(in: .whitespaces)
        target.diameter = isFilter ? diameter.filter { $0.isNumber || $0 == "." } : ""
        target.glass = isFilter ? glass : nil
        target.photo = isFilter ? nil : photo
        target.purchasedAt = hasDate ? date : nil
        target.price = PriceText.grouped(price).nilIfBlank
        target.seller = seller.nilIfBlank
        target.tags = tags
        if let place = seller.nilIfBlank { SellerDirectory.remember(place) }
        onSaved?(target)
        dismiss()
    }
}

struct FilmLotEditView: View {
    let lot: FilmLotItem?
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    @State private var filmID = ""
    @State private var format: FilmFormat = .f135
    @State private var count = 1
    /// 한 롤이 몇 장짜리인지. 규격을 바꾸면 그 규격 기본값으로 (nil)
    @State private var customEdit: CustomFilmTarget?
    @State private var shots: Int?
    @State private var lowAt = 1
    @State private var storage: FilmStorage = .fridge
    @State private var storagePlace = ""
    @State private var hasExpiry = false
    @State private var expiry = Date()
    @State private var hasDate = false
    @State private var date = Date()
    @State private var price = ""
    @State private var seller = ""
    @State private var confirm = false

    var body: some View {
        NavigationStack {
            Form {
                if let lot, filmID.isEmpty {
                    Section {
                        LabeledContent("지금 필름", value: lot.title)
                    } footer: {
                        Text("목록에서 찾을 수 없는 필름이에요. 그대로 저장해도 되고, 아래에서 다시 고를 수 있어요.")
                    }
                }
                // 이미 있는 재고는 필름 종류·포맷을 바꾸지 않는다 (직접 만든 필름은 다 고칠 수 있다)
                if canPickFilm {
                    FilmPickSection(filmID: Binding(get: { filmID.isEmpty ? nil : filmID }, set: { filmID = $0 ?? "" }), customEdit: $customEdit,
                                    format: format, onFormat: { if $0 != format { format = $0; shots = nil } }) { EmptyView() }
                } else if let stock = FilmStockCatalog.stock(id: filmID) {
                    Section {
                        HStack(spacing: 14) {
                            FilmCanisterView(stock: stock, format: format).frame(width: 52, height: 52)
                            VStack(alignment: .leading, spacing: 2) {
                                if !stock.brand.isEmpty { Text(stock.brand).font(.caption).foregroundStyle(.secondary) }
                                Text(stock.name).font(.headline)
                                Text(format.displayName).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                Section("보관") {
                    if canPickFilm {
                        Picker("포맷", selection: Binding(get: { format }, set: { if $0 != format { format = $0; shots = nil } })) {
                            ForEach(FilmFormat.allCases, id: \.self) { Text($0.displayName).tag($0) }
                        }
                    }
                    // 수량: 바로 적거나 −/+ 로
                    HStack {
                        Text("수량")
                        Spacer()
                        TextField("0", value: $count, format: .number)
                            .multilineTextAlignment(.trailing).frame(width: 56)
                            #if os(iOS)
                            .keyboardType(.numberPad)
                            #endif
                            .onChange(of: count) { _, v in if v < 0 || v > 99 { count = min(max(v, 0), 99) } }
                        Stepper("수량", value: $count, in: 0...99).labelsHidden()
                    }
                    ShotsField(format: format, shots: Binding(get: { shots ?? format.framesPerRoll(film: filmID) }, set: { shots = $0 }))
                    Stepper("부족 알림 \(lowAt)롤 이하", value: $lowAt, in: 0...20)
                    Picker("보관", selection: $storage) {
                        ForEach(FilmStorage.allCases) { Text($0.displayName).tag($0) }
                    }
                    if storage == .custom {
                        LabeledField("보관 장소", text: $storagePlace)
                    }
                    Toggle("유통기한", isOn: $hasExpiry)
                    if hasExpiry {
                        DatePicker("기한", selection: $expiry, displayedComponents: .date)
                    }
                }
                PurchaseFields(hasDate: $hasDate, date: $date, price: $price, seller: $seller)
                if lot != nil {
                    Section { Button("재고 삭제", role: .destructive) { confirm = true } }
                }
            }
            .customFilmSheet($customEdit, filmID: Binding(get: { filmID.isEmpty ? nil : filmID }, set: { filmID = $0 ?? "" }))
            .navigationTitle(lot == nil ? "필름 추가" : "필름 수정")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("취소") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("저장") { save() }.disabled(filmID.isEmpty && lot == nil)
                }
            }
            .onAppear {
                guard let lot else { return }
                filmID = lot.filmStockID
                if filmID.isEmpty {
                    filmID = FilmStockCatalog.allIncludingCustom.first { $0.displayName == lot.title }?.id ?? ""
                }
                format = lot.format
                count = lot.count
                shots = lot.exposures
                lowAt = lot.lowAt
                storage = lot.storage
                storagePlace = lot.storagePlace ?? ""
                hasExpiry = lot.expiresAt != nil
                expiry = lot.expiresAt ?? Date()
                hasDate = lot.purchasedAt != nil
                date = lot.purchasedAt ?? Date()
                price = lot.price ?? ""
                seller = lot.seller ?? ""
            }
            .confirmationDialog("이 재고를 삭제할까요?", isPresented: $confirm, titleVisibility: .visible) {
                Button("삭제", role: .destructive) {
                    if let lot { context.delete(lot) }
                    dismiss()
                }
            }
        }
    }

    /// 새 재고, 목록에 없는 필름, 직접 만든 필름이면 필름 종류·포맷을 고른다
    private var canPickFilm: Bool {
        guard lot != nil, let stock = FilmStockCatalog.stock(id: filmID) else { return true }
        return stock.isCustom
    }

    private func save() {
        let target = lot ?? {
            let item = FilmLotItem(filmStockID: filmID, format: format)
            context.insert(item)
            return item
        }()
        // 목록에 없는 필름을 다시 고르지 않았으면 원래 필름 그대로
        if !filmID.isEmpty {
            target.filmStockID = filmID
            target.customName = ""
        }
        target.format = format
        target.count = count
        target.exposures = shots.flatMap { $0 > 0 ? $0 : nil } ?? format.framesPerRoll(film: filmID)
        target.lowAt = lowAt
        target.storage = storage
        target.storagePlace = storage == .custom ? storagePlace.nilIfBlank : nil
        target.expiresAt = hasExpiry ? expiry : nil
        target.purchasedAt = hasDate ? date : nil
        target.price = PriceText.grouped(price).nilIfBlank
        target.seller = seller.nilIfBlank
        if let place = seller.nilIfBlank { SellerDirectory.remember(place) }
        dismiss()
    }
}

