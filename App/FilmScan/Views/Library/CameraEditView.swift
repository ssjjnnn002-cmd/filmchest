import SwiftUI
import SwiftData
import PhotosUI
import FilmScanCore

struct CameraEditView: View {
    let camera: CameraItem?

    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    @Query private var cameras: [CameraItem]

    @State private var brand = ""
    @State private var model = ""
    @State private var nickname = ""
    @State private var format: FilmFormat = .f135
    @State private var interchangeable = false
    @State private var mount = ""
    @State private var fixedLens = ""
    @State private var manualStyle: CameraBodyStyle?        // nil이면 모델명으로 자동
    @State private var battery = ""
    @State private var hasBatteryDate = false
    @State private var batteryDate = Date()
    @State private var prewind: Bool?
    @State private var hasPurchaseDate = false
    @State private var purchaseDate = Date()
    @State private var price = ""
    @State private var seller = ""
    @State private var digital = false
    /// 직접 고친 노출 사양 (nil이면 카메라 목록 값을 그대로 따른다)
    @State private var specEdit: BodySpecForm?
    @State private var hasSoldDate = false
    @State private var soldDate = Date()
    @State private var soldPrice = ""
    @State private var showCatalog = false
    @FocusState private var focus: Field?

    private enum Field { case brand, model }
    @State private var photo: Data?
    @State private var spin: [Data] = []
    @State private var pickerItem: PhotosPickerItem?
    @State private var lifting = false
    @State private var liftFailed = false
    @State private var canLift = false
    @State private var cut: CutoutSource?
    @State private var editingCut: CutoutSource?
    @State private var showCamera = false
    @State private var cameraUnavailable = false
    @State private var photoScale: Double = 1
    @State private var photoOffset = CGSize.zero          // 칸 크기 대비 비율
    @State private var dragStart: CGSize?
    @State private var pinchStart: Double?
    @State private var tags: [String] = []
    @State private var accessoryIDs: [UUID] = []

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledField("제조사", text: $brand)
                        .focused($focus, equals: .brand)
                        .autocorrectionDisabled()
                    if focus == .brand {
                        brandSuggestions
                    }
                    LabeledField("모델", text: $model)
                        .focused($focus, equals: .model)
                        .autocorrectionDisabled()
                    if focus == .model {
                        modelSuggestions
                    }
                    LabeledField("별명 (선택)", text: $nickname)
                    Toggle("디지털 카메라", isOn: $digital)
                    if !digital {
                        Picker("포맷", selection: $format) {
                            ForEach(FilmFormat.allCases, id: \.self) { Text($0.displayName).tag($0) }
                        }
                    }
                } header: {
                    HStack {
                        Text("카메라")
                        Spacer()
                        Button("목록에서 고르기") { showCatalog = true }
                            .font(.caption.weight(.semibold))
                            .textCase(nil)
                    }
                } footer: {
                    if let known = CameraCatalog.match(brand: brand, model: model) {
                        Label("\(known.kindText)로 자동 설정했어요.", systemImage: "checkmark.circle")
                    }
                }

                Section {
                    VStack(spacing: 12) {
                        ZStack {
                            preview.frame(height: 200)
                            if lifting { ProgressView("배경 지우는 중…").padding().background(.regularMaterial, in: .rect(cornerRadius: 10)) }
                        }
                        Text(previewCaption).font(.caption).foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity)
                    .listRowSeparator(.hidden)
                    if photo != nil {
                        HStack {
                            Text("크기")
                            Slider(value: $photoScale, in: 0.3...3, step: 0.05)
                            Button("기본") { photoScale = 1; photoOffset = .zero }
                                .buttonStyle(.borderless)
                                .disabled(photoScale == 1 && photoOffset == .zero)
                        }
                        Text("사진을 끌어서 옮기고, 두 손가락으로 키우거나 줄여요. 칸 밖은 잘려요.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    if photo == nil && spin.isEmpty {
                        styleRow
                    }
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
                        Button("배경 다듬기", systemImage: "paintbrush.pointed") { Task { await openCutout() } }
                            .disabled(lifting)
                    }
                    #endif
                    if photo != nil || !spin.isEmpty {
                        Button("사진 지우기", systemImage: "trash", role: .destructive) {
                            photo = nil
                            cut = nil
                            spin = []
                            liftFailed = false
                        }
                    }
                } header: {
                    Text("외관")
                } footer: {
                    if liftFailed {
                        Text("카메라를 찾지 못했어요. 배경 다듬기로 직접 지울 수 있어요.")
                    } else if photo == nil && spin.isEmpty {
                        Text("사진이 없으면 고른 형태의 기본 모형으로 보여요.")
                    }
                }

                TagField(tags: $tags)

                Section("렌즈") {
                    Toggle("렌즈 교환식", isOn: $interchangeable)
                    if interchangeable {
                        LabeledField("마운트", text: $mount)
                    } else {
                        LabeledField("렌즈", text: $fixedLens)
                    }
                }

                if !digital { specSection }

                Section {
                    LabeledField("배터리 종류", text: $battery)
                    OptionalDateRow(label: "마지막 교체", isSet: $hasBatteryDate, date: $batteryDate)
                } header: {
                    Text("배터리")
                } footer: {
                    Text("교체한 지 1년이 지나면 내 장비에서 알려 드려요.")
                }

                PurchaseFields(hasDate: $hasPurchaseDate, date: $purchaseDate, price: $price, seller: $seller)
                SoldFields(hasDate: $hasSoldDate, date: $soldDate, price: $soldPrice)

                AccessoryLinkFields(ids: $accessoryIDs, bodyPrice: price)

                if !digital {
                Section {
                    HStack(spacing: 8) {
                        windChoice(title: "정순", detail: "1 → 끝", value: false)
                        windChoice(title: "프리와인딩", detail: "끝 → 1", value: true)
                    }
                } header: {
                    Text("필름 감기")
                } footer: {
                    Text("프리와인딩은 필름을 먼저 끝까지 감아 두고 카운트가 거꾸로 줄어드는 카메라예요. 스캔을 가져올 때 마지막 사진을 1번 컷으로 거꾸로 넣어요.")
                }
                }
            }
            .filmForm()
            .filmKeyboard()
            .navigationTitle(camera == nil ? "카메라 추가" : "카메라 수정")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("취소") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("저장") { save() }
                        .disabled(brand.nilIfBlank == nil || model.nilIfBlank == nil || lifting)
                }
            }
            .onAppear(perform: load)
            // 직접 입력한 이름이 아는 모델과 같으면 비어 있는 정보만 채운다
            .onChange(of: "\(brand)|\(model)") { _, _ in
                guard let known = CameraCatalog.match(brand: brand, model: model),
                      mount.isEmpty, fixedLens.isEmpty else { return }
                format = known.format
                interchangeable = known.isInterchangeable
                mount = known.mount ?? ""
                fixedLens = known.lens ?? ""
                if battery.isEmpty, let b = known.battery { battery = b }
            }
            .sheet(isPresented: $showCatalog) {
                CameraCatalogPicker { apply($0) }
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
            #if os(iOS)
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
            .fullScreenCover(isPresented: $showCamera) {
                SystemCameraPicker { data in
                    showCamera = false
                    if let data { Task { await usePhoto(data) } }
                }
                .ignoresSafeArea()
            }
            #endif
        }
        #if os(macOS)
        .frame(minWidth: 480, minHeight: 680)
        #endif
    }

    @ViewBuilder
    private var preview: some View {
        if !spin.isEmpty {
            SpinViewer(frames: spin)
        } else if let photo {
            GeometryReader { geo in
                CameraImageView(data: photo)
                    .scaleEffect(photoScale)
                    .offset(x: photoOffset.width * geo.size.width, y: photoOffset.height * geo.size.height)
                    .frame(width: geo.size.width, height: geo.size.height)
                    .contentShape(Rectangle())
                    .gesture(
                        DragGesture()
                            .onChanged { v in
                                let base = dragStart ?? photoOffset
                                dragStart = base
                                photoOffset = CGSize(width: base.width + v.translation.width / max(geo.size.width, 1),
                                                     height: base.height + v.translation.height / max(geo.size.height, 1))
                            }
                            .onEnded { _ in dragStart = nil }
                            .simultaneously(with: MagnifyGesture()
                                .onChanged { v in
                                    let base = pinchStart ?? photoScale
                                    pinchStart = base
                                    photoScale = min(max(base * v.magnification, 0.3), 3)
                                }
                                .onEnded { _ in pinchStart = nil })
                    )
            }
            .clipped()
        } else {
            DummyCamera3DView(id: DummyModelID(brand: brand, model: model, style: style), colorHex: CameraBodyStyle.defaultColorHex)
        }
    }

    private var previewCaption: String {
        if !spin.isEmpty { return "360° 사진 \(spin.count)장" }
        if photo != nil { return "사진 한 장" }
        return "기본 모형 · 끌어서 돌려 보기"
    }

    /// 모델명으로 정한 형태
    private var autoStyle: CameraBodyStyle {
        CameraBodyStyle.infer(brand: brand, model: model, format: format, interchangeable: interchangeable)
    }

    private var style: CameraBodyStyle { manualStyle ?? autoStyle }

    /// 형태: 기본은 자동, 필요하면 바꾸기
    private var styleRow: some View {
        LabeledContent("형태") {
            Menu {
                ForEach(CameraBodyStyle.allCases) { s in
                    Button { manualStyle = s } label: {
                        if style == s { Label(s.displayName, systemImage: "checkmark") } else { Text(s.displayName) }
                    }
                }
            } label: {
                Text(style.displayName)
            }
        }
    }

    private func windChoice(title: String, detail: String, value: Bool) -> some View {
        let on = (prewind ?? false) == value   // 고르기 전에는 정순
        return Button { prewind = value } label: {
            VStack(spacing: 2) {
                Text(title).font(.subheadline.weight(.semibold))
                Text(detail).font(.caption2)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 8)
        }
        .buttonStyle(.bordered)
        .tint(on ? Theme.safelight : .secondary)
    }

    // MARK: 셔터 · 노출

    private var baseSpec: BodySpec {
        .catalog(brand: brand, model: model, compact: style == .compact, fixedLens: interchangeable ? nil : fixedLens)
    }
    private func spec<T>(_ key: WritableKeyPath<BodySpecForm, T>) -> Binding<T> {
        Binding { (specEdit ?? BodySpecForm(baseSpec))[keyPath: key] } set: { v in
            var form = specEdit ?? BodySpecForm(baseSpec)
            form[keyPath: key] = v
            // 화면이 그려지며 같은 값이 다시 들어온 것은 고친 게 아니다
            if form != (specEdit ?? BodySpecForm(baseSpec)) { specEdit = form }
        }
    }

    private var specSection: some View {
        Section {
            let form = specEdit ?? BodySpecForm(baseSpec)
            Toggle("셔터속도 직접 맞추기", isOn: spec(\.manual))
            if form.manual {
                SpecValueField(title: "가장 빠른 셔터", text: spec(\.fast), unit: "1/", leading: true, prompt: "1000", keyboard: .number)
                SpecValueField(title: "가장 느린 셔터", text: spec(\.slow), unit: "초", prompt: "1 또는 1/15", keyboard: .fraction)
            }
            Toggle("조리개 우선 (A)", isOn: spec(\.a))
            if form.manual { Toggle("셔터 우선 (S)", isOn: spec(\.s)) }
            Toggle("프로그램 (P)", isOn: spec(\.p))
            if !interchangeable, fixedLens.nilIfBlank != nil {
                SpecValueField(title: "최대개방", text: spec(\.open), unit: "f/", leading: true, prompt: "2.8", keyboard: .decimal)
                SpecValueField(title: "최소개방", text: spec(\.close), unit: "f/", leading: true, prompt: "22", keyboard: .decimal)
            }
            if specEdit != nil {
                Button(CameraCatalog.match(brand: brand, model: model) == nil ? "기본값으로" : "목록 값으로") { specEdit = nil }
            }
        } header: {
            Text("셔터 · 노출")
        } footer: {
            Text("상세 기록 다이얼에 이 값만 나와요.")
        }
    }

    private func load() {
        guard let camera else { return }
        brand = camera.brand
        model = camera.model
        nickname = camera.nickname ?? ""
        format = camera.format
        interchangeable = camera.isInterchangeable
        mount = camera.mount ?? ""
        fixedLens = camera.fixedLensName ?? ""
        photo = camera.photo
        spin = camera.spinFrames
        photoScale = camera.photoScale
        photoOffset = CGSize(width: camera.photoOffsetX, height: camera.photoOffsetY)
        tags = camera.tags
        accessoryIDs = camera.accessoryIDs
        manualStyle = camera.bodyStyleManual ? camera.bodyStyle : nil
        battery = camera.batteryType ?? ""
        hasBatteryDate = camera.batteryReplacedAt != nil
        batteryDate = camera.batteryReplacedAt ?? Date()
        prewind = camera.prewind
        hasPurchaseDate = camera.purchasedAt != nil
        purchaseDate = camera.purchasedAt ?? Date()
        price = camera.price ?? ""
        seller = camera.seller ?? ""
        digital = camera.digital
        specEdit = camera.customSpec == nil ? nil : BodySpecForm(camera.spec)
        hasSoldDate = camera.soldAt != nil
        soldDate = camera.soldAt ?? Date()
        soldPrice = camera.soldPrice ?? ""
    }

    // MARK: 자동완성

    /// 제조사 칩
    private var brandSuggestions: some View {
        let list = brand.isEmpty ? CameraCatalog.brands : CameraCatalog.brands(matching: brand)
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(list, id: \.self) { b in
                    Button(b) {
                        brand = b
                        focus = .model
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }
            }
        }
    }

    /// 모델 추천: 고르면 형태/포맷/렌즈/배터리까지 채운다
    private var modelSuggestions: some View {
        let hits = CameraCatalog.models(brand: brand, matching: model)
        let exact = CameraCatalog.match(brand: brand, model: model)
        let list = (exact.map { [$0] } ?? []) + hits.filter { $0 != exact }
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(Array(list.prefix(24))) { cam in
                    Button(brand.isEmpty ? cam.displayName : cam.model) { apply(cam) }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                }
            }
        }
    }

    /// 카탈로그 정보로 채우기
    private func apply(_ cam: CatalogCamera) {
        if cam != CameraCatalog.match(brand: brand, model: model) { specEdit = nil }
        brand = cam.brand
        model = cam.model
        format = cam.format
        interchangeable = cam.isInterchangeable
        mount = cam.mount ?? ""
        fixedLens = cam.lens ?? ""
        if let b = cam.battery { battery = b }
        manualStyle = nil
        focus = nil
    }

    /// 배경 다듬기: 지운 적이 없으면 지금 사진(투명한 곳은 지운 곳)으로 시작
    private func openCutout() async {
        if cut == nil, let photo { cut = await SubjectLifter.source(from: photo) }
        editingCut = cut
    }

    private func usePhoto(_ data: Data?) async {
        guard let data else { return }
        lifting = true
        liftFailed = false
        cut = nil
        photoScale = 1
        photoOffset = .zero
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

    private func save() {
        let target = camera ?? {
            let c = CameraItem(brand: "", model: "")
            c.sortOrder = (cameras.map(\.sortOrder).max() ?? 0) + 1
            context.insert(c)
            return c
        }()
        target.brand = brand.trimmingCharacters(in: .whitespaces)
        target.model = model.trimmingCharacters(in: .whitespaces)
        target.nickname = nickname.nilIfBlank
        target.format = format
        target.mount = interchangeable ? mount.nilIfBlank : nil
        target.fixedLensName = interchangeable ? nil : fixedLens.nilIfBlank
        target.bodyStyle = style
        target.bodyStyleManual = manualStyle != nil
        target.modelColorHex = CameraBodyStyle.defaultColorHex
        target.batteryType = battery.nilIfBlank
        target.batteryReplacedAt = hasBatteryDate ? batteryDate : nil
        target.prewind = prewind
        target.purchasedAt = hasPurchaseDate ? purchaseDate : nil
        target.price = PriceText.grouped(price).nilIfBlank
        target.seller = seller.nilIfBlank
        target.digital = digital
        target.customSpec = specEdit?.spec(base: baseSpec)
        target.soldAt = hasSoldDate ? soldDate : nil
        target.soldPrice = hasSoldDate ? PriceText.grouped(soldPrice).nilIfBlank : nil
        if let place = seller.nilIfBlank { SellerDirectory.remember(place) }
        target.photo = photo
        target.spinFrames = spin
        target.photoScale = photoScale
        target.photoOffsetX = photoOffset.width
        target.photoOffsetY = photoOffset.height
        target.tags = tags
        target.accessoryIDs = accessoryIDs
        for roll in target.rolls ?? [] { roll.rememberCamera() }
        dismiss()
    }
}

/// 앱이 아는 카메라 목록에서 고르기
struct CameraCatalogPicker: View {
    var onPick: (CatalogCamera) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var search = ""
    /// 브랜드별 또는 유형별(SLR·RF·P&S·중형)로 묶어 보기
    @AppStorage("cameraPickGroup") private var byType = false

    private var grouped: [(brand: String, cameras: [CatalogCamera])] {
        let q = search.lowercased()
        let list = CameraCatalog.all.filter { q.isEmpty || $0.displayName.lowercased().contains(q) }
        if byType {
            let order: [CameraBodyStyle] = [.slr, .rangefinder, .compact, .mediumFormat]
            return order.compactMap { st in
                let cams = list.filter { $0.style == st }.sorted { $0.displayName < $1.displayName }
                return cams.isEmpty ? nil : (st.displayName, cams)
            }
        }
        return Dictionary(grouping: list, by: \.brand).map { ($0.key, $0.value) }.sorted { $0.brand < $1.brand }
    }

    var body: some View {
        NavigationStack {
            List {
                Picker("묶어 보기", selection: $byType) {
                    Text("브랜드").tag(false); Text("유형").tag(true)
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
                ForEach(grouped, id: \.brand) { group in
                    Section("\(group.brand) · \(group.cameras.count)") {
                        ForEach(group.cameras) { cam in
                            Button {
                                onPick(cam)
                                dismiss()
                            } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    // 유형별로 볼 때는 브랜드까지 적는다
                                    Text(byType ? cam.displayName : cam.model).foregroundStyle(.primary)
                                    Text([cam.kindText, cam.battery].compactMap { $0 }.joined(separator: " · "))
                                        .font(.caption).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
            }
            .searchable(text: $search, prompt: "제조사나 모델 검색")
            .navigationTitle("카메라 목록")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("닫기") { dismiss() } }
            }
        }
        #if os(macOS)
        .frame(minWidth: 460, minHeight: 600)
        #endif
    }
}

/// 단위가 붙은 사양 칸 (카메라 셔터·조리개, 렌즈 사양)
struct SpecValueField: View {
    enum Keyboard { case number, decimal, fraction }
    let title: String
    @Binding var text: String
    let unit: String
    var leading = false
    var prompt = ""
    var keyboard: Keyboard = .decimal

    var body: some View {
        HStack(spacing: 6) {
            Text(title)
            Spacer(minLength: 8)
            if leading { Text(unit).foregroundStyle(.secondary) }
            TextField(prompt, text: $text)
                .multilineTextAlignment(.trailing)
                .frame(maxWidth: 120)
                #if os(iOS)
                .keyboardType(keyboard == .number ? .numberPad : keyboard == .decimal ? .decimalPad : .numbersAndPunctuation)
                #endif
            if !leading { Text(unit).foregroundStyle(.secondary) }
        }
    }
}
