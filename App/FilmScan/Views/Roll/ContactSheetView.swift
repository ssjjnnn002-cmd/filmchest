import SwiftUI
import FilmScanCore

/// 밀착 인화지 미리보기. 여기서는 저장하지 않는다.
struct ContactSheetView: View {
    let roll: RollItem
    @Environment(\.dismiss) private var dismiss

    @State private var image: CGImage?
    @State private var showExport = false
    /// 보기 버튼을 누른 탭이 만들기 버튼에 닿지 않게, 잠시 뒤에 연다.
    @State private var canMake = false

    // 내보내기 설정 (미리보기에도 그대로 반영)
    @State private var useTitle = false
    @State private var title = ""
    @State private var includeInfo = true
    /// 검은 바탕 (기본 흰 인화지). 롤 화면 밀착 인화지 보기와 같은 설정
    @AppStorage("contactSheetDark") private var dark = false
    /// 루페: 인화지는 네거티브처럼 뒤집어 보이고, 손가락 자리를 둥근 확대경으로 크게 (원래 사진으로) 본다
    @State private var loupe = false

    var body: some View {
        NavigationStack {
            ZStack {
                Theme.paper.ignoresSafeArea()
                if let image {
                    if loupe {
                        LoupeSheet(image: image).padding(12)
                    } else {
                        ZoomableImage(image: image, maxScale: 10)
                    }
                } else {
                    ProgressView("펼치는 중…")
                }
            }
            .navigationTitle(roll.filmName)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("닫기") { dismiss() } }
                ToolbarItem(placement: .primaryAction) {
                    Button { withAnimation(.snappy) { dark.toggle() } } label: {
                        Label(dark ? "검은 배경" : "흰 배경", systemImage: dark ? "circle.fill" : "circle")
                    }
                    .accessibilityLabel("인화지 배경")
                }
                ToolbarItem(placement: .primaryAction) {
                    Button { withAnimation(.snappy) { loupe.toggle() } } label: {
                        LoupeIcon(on: loupe, diameter: 30)
                            .accessibilityLabel("루페")
                    }
                    .disabled(image == nil)
                    .accessibilityValue(loupe ? "켜짐" : "꺼짐")
                }
            }
            .safeAreaInset(edge: .bottom) {
                Button { showExport = true } label: {
                    Text("밀착 인화지로 만들기").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .tint(Theme.safelight)
                .disabled(image == nil || !canMake)
                .padding(.horizontal, 20)
                .padding(.top, 8)
                .padding(.bottom, 4)
                .background(Theme.paper)
            }
            .task {
                try? await Task.sleep(for: .milliseconds(500))
                canMake = true
            }
            .sheet(isPresented: $showExport) {
                ContactSheetExportView(roll: roll, image: image, useTitle: $useTitle, title: $title,
                                       includeInfo: $includeInfo, dark: $dark)
                    #if os(iOS)
                    .presentationDetents([.medium, .large])
                    .presentationBackgroundInteraction(.enabled(upThrough: .medium))
                    #endif
            }
            // 제목/정보 설정이 바뀌면 미리보기를 다시 그린다
            .task(id: "\(useTitle)|\(title)|\(includeInfo)|\(dark)") {
                try? await Task.sleep(for: .milliseconds(image == nil ? 0 : 350))
                image = await ContactSheetBuilder.render(roll: roll, width: 4200,
                                                         title: useTitle ? title.nilIfBlank : nil,
                                                         includeInfo: includeInfo, dark: dark)
            }
            .onAppear {
                // 롤 제목이 있으면 그걸, 없으면 메모를 제목으로
                if let name = (roll.hasCustomTitle ? roll.displayTitle : nil) ?? roll.note?.nilIfBlank {
                    title = name
                    useTitle = true
                }
            }
        }
        #if os(macOS)
        .frame(minWidth: 900, minHeight: 760)
        #endif
    }
}

/// 내보내기: 제목 넣기(선택), 촬영 정보 넣기, 사진 앱 저장 / 공유
private struct ContactSheetExportView: View {
    let roll: RollItem
    let image: CGImage?
    @Binding var useTitle: Bool
    @Binding var title: String
    @Binding var includeInfo: Bool
    @Binding var dark: Bool

    @Environment(\.dismiss) private var dismiss
    @State private var fileURL: URL?
    @State private var saving = false
    @State private var armed = false
    @State private var message: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Toggle("제목 넣기", isOn: $useTitle)
                    if useTitle {
                        LabeledField("제목", text: $title)
                    }
                } footer: {
                    if roll.note?.nilIfBlank != nil {
                        Text("롤 메모로 제목을 채웠어요.")
                    }
                }
                Section {
                    Picker("배경", selection: $dark) {
                        Text("흰 배경").tag(false)
                        Text("검은 배경").tag(true)
                    }
                    .pickerStyle(.segmented)
                }
                Section {
                    Toggle("촬영 정보 넣기", isOn: $includeInfo)
                } footer: {
                    Text("필름, 카메라, 날짜, 장소, 현상소가 한 줄로 들어가요.")
                }
                Section {
                    Button {
                        Task { await saveToPhotos() }
                    } label: {
                        HStack {
                            Label("사진 앱에 저장", systemImage: "square.and.arrow.down")
                            if saving { Spacer(); ProgressView().controlSize(.small) }
                        }
                    }
                    .disabled(image == nil || saving || !armed)
                    if armed, let fileURL {
                        ShareLink(item: fileURL) { Label("공유…", systemImage: "square.and.arrow.up") }
                    } else if !armed {
                        Button("공유…", systemImage: "square.and.arrow.up") {}
                            .disabled(true)
                    } else {
                        HStack { ProgressView().controlSize(.small); Text("파일 준비 중…").foregroundStyle(.secondary) }
                    }
                } footer: {
                    if let message { Text(message) }
                }
            }
            .filmForm()
            .navigationTitle("밀착 인화지로 만들기")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("완료") { dismiss() } }
            }
            .task(id: image.map { ObjectIdentifier($0) }) { await prepareFile() }
            .task {
                try? await Task.sleep(for: .milliseconds(500))
                armed = true
            }
        }
        #if os(macOS)
        .frame(minWidth: 420, minHeight: 420)
        #endif
    }

    private var fileName: String {
        let base = (useTitle ? title.nilIfBlank : nil) ?? roll.albumTitle
        return "\(base) 밀착.jpg".replacingOccurrences(of: "/", with: "-")
    }

    private func prepareFile() async {
        fileURL = nil
        guard let image else { return }
        let name = fileName
        fileURL = await Task.detached {
            guard let data = ImageEncoder.data(image, quality: 0.9) else { return nil }
            let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
            try? data.write(to: url)
            return url
        }.value
    }

    private func saveToPhotos() async {
        guard let image else { return }
        saving = true
        defer { saving = false }
        do {
            try await PhotoLibrary.requestAccess()
            let data = await Task.detached { ImageEncoder.data(image, quality: 0.9) }.value
            guard let data else { return }
            try await PhotoLibrary.add(imageData: data, to: PhotoLibrary.existingAlbum(id: roll.albumIdentifier))
            message = "사진 앱 '\(roll.albumTitle)' 앨범에 저장했어요."
        } catch {
            message = error.localizedDescription
        }
    }
}

/// 루페로 보는 밀착 인화지: 인화지는 네거티브처럼 뒤집고, 손가락을 대면 그 자리를 둥근 확대경에 원래 사진으로 3배 크게 보여 준다.
/// 확대경은 손가락에 가리지 않게 손가락 위쪽에 뜬다 (위 끝에서는 아래로).
struct LoupeSheet: View {
    let image: CGImage
    var zoom: CGFloat = 3
    var diameter: CGFloat = 230
    /// 확대경 가운데 (인화지 안 좌표, 0~1). 켜자마자 가운데에 떠 있다
    @State private var spot = CGPoint(x: 0.5, y: 0.5)
    @State private var dragFrom: CGPoint?
    @State private var shown = false

    var body: some View {
        GeometryReader { geo in
            let aspect = CGFloat(image.width) / CGFloat(max(image.height, 1))
            let fit = geo.size.width / geo.size.height > aspect
                ? CGSize(width: geo.size.height * aspect, height: geo.size.height)
                : CGSize(width: geo.size.width, height: geo.size.width / aspect)
            let origin = CGPoint(x: (geo.size.width - fit.width) / 2, y: (geo.size.height - fit.height) / 2)
            // 확대경이 놓인 자리 = 그 자리를 그대로 크게
            let local = CGPoint(x: spot.x * fit.width, y: spot.y * fit.height)
            ZStack(alignment: .topLeading) {
                Image(decorative: image, scale: 1)
                    .resizable()
                    .interpolation(.medium)
                    .frame(width: fit.width, height: fit.height)
                    .offset(x: origin.x, y: origin.y)
                Image(decorative: image, scale: 1)
                    .resizable()
                    .interpolation(.high)
                    .frame(width: fit.width * zoom, height: fit.height * zoom)
                    .offset(x: diameter / 2 - local.x * zoom, y: diameter / 2 - local.y * zoom)
                    .frame(width: diameter, height: diameter, alignment: .topLeading)
                    .background(Color.black)
                    .clipShape(Circle())
                    .overlay(Circle().strokeBorder(Color.black, lineWidth: 6))
                    .overlay(Circle().strokeBorder(Color.white.opacity(0.22), lineWidth: 1).padding(6))
                    .shadow(color: .black.opacity(0.4), radius: 12, y: 6)
                    .scaleEffect(shown ? 1 : 0.6)
                    .opacity(shown ? 1 : 0)
                    .position(x: origin.x + local.x, y: origin.y + local.y)
                    .allowsHitTesting(false)
            }
            .frame(width: geo.size.width, height: geo.size.height, alignment: .topLeading)
            .contentShape(Rectangle())
            // 목록 안에서도 스크롤보다 먼저 손가락을 받는다. 끄는 만큼 확대경이 따라 움직인다
            .highPriorityGesture(
                DragGesture(minimumDistance: 0)
                    .onChanged { v in
                        let from = dragFrom ?? spot
                        if dragFrom == nil { dragFrom = spot }
                        spot = CGPoint(x: min(max(from.x + v.translation.width / fit.width, 0), 1),
                                       y: min(max(from.y + v.translation.height / fit.height, 0), 1))
                    }
                    .onEnded { _ in dragFrom = nil }
            )
            .onAppear { withAnimation(.spring(duration: 0.3, bounce: 0.2)) { shown = true } }
            .accessibilityLabel("루페: 끌어서 옮기면 그 자리를 크게 볼 수 있어요")
        }
    }
}

/// 롤 화면 '밀착 인화지' 보기: 화면 그대로 인화지로 바꿔 본다. 종이는 앱 테마를 따른다 (밝으면 흰색, 어두우면 검정)
struct InlineContactSheet: View {
    let roll: RollItem
    var loupe = false
    @Environment(\.colorScheme) private var scheme
    @State private var image: CGImage?
    private var dark: Bool { scheme == .dark }

    var body: some View {
        Group {
            if let image {
                let aspect = CGFloat(image.width) / CGFloat(max(image.height, 1))
                if loupe {
                    LoupeSheet(image: image, diameter: 200)
                        .aspectRatio(aspect, contentMode: .fit)
                } else {
                    Image(decorative: image, scale: 1).resizable().interpolation(.high)
                        .aspectRatio(aspect, contentMode: .fit)
                }
            } else {
                ProgressView().frame(maxWidth: .infinity).frame(height: 160)
            }
        }
        .zIndex(1)
        .task(id: "\(dark)|\(roll.sortedFrames.count)") {
            image = await ContactSheetBuilder.render(roll: roll, width: 2400, title: nil, includeInfo: false, dark: dark, marginRatio: 0.035)
        }
    }
}

/// 롤 화면 보기 줄: 왼쪽 기본/밀착 인화지 (아이콘 두 개), 밀착 인화지일 때 오른쪽에 배경·루페
struct SheetViewBar: View {
    @Binding var sheetMode: Bool
    @Binding var loupe: Bool

    var body: some View {
        HStack(spacing: 8) {
            HStack(spacing: 2) {
                mode(false, "film", "기본")
                mode(true, "square.grid.3x3", "밀착 인화지")
            }
            .padding(2)
            .background(Color.primary.opacity(0.07), in: Capsule())
            Spacer(minLength: 0)
            if sheetMode {
                Button { withAnimation(.snappy) { loupe.toggle() } } label: {
                    LoupeIcon(on: loupe, diameter: 32)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("루페").accessibilityValue(loupe ? "켜짐" : "꺼짐")
                .transition(.scale.combined(with: .opacity))
            }
        }
        .frame(height: 32)
    }

    private func mode(_ value: Bool, _ symbol: String, _ label: String) -> some View {
        Button {
            withAnimation(.snappy) { sheetMode = value; if !value { loupe = false } }
        } label: {
            Image(systemName: symbol).font(.system(size: 13, weight: .semibold))
                .frame(width: 40, height: 28)
                .background(sheetMode == value ? Color(.systemBackground) : .clear, in: Capsule())
                .shadow(color: .black.opacity(sheetMode == value ? 0.12 : 0), radius: 2, y: 1)
                .foregroundStyle(sheetMode == value ? Theme.safelight : Color.secondary)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label).accessibilityAddTraits(sheetMode == value ? .isSelected : [])
    }
}

/// 루페 버튼 얼굴: 실제 루페 그림(Assets의 Loupe.svg, 웹·갤럭시와 같은 그림).
/// 꺼짐은 흰 동그라미, 켜짐은 파란 유리 동그라미 (앱 아이콘처럼)
struct LoupeIcon: View {
    var on = false
    var diameter: CGFloat = 32
    private static let blue = LinearGradient(colors: [Color(red: 0.42, green: 0.76, blue: 1), Color(red: 0.12, green: 0.44, blue: 0.90)],
                                             startPoint: .topLeading, endPoint: .bottomTrailing)
    var body: some View {
        ZStack {
            if on {
                Circle().fill(Self.blue)
                    .overlay(Circle().strokeBorder(.white.opacity(0.45), lineWidth: 0.8))
                    .shadow(color: Color(red: 0.12, green: 0.44, blue: 0.90).opacity(0.35), radius: 4, y: 1)
            } else {
                Circle().fill(.white).shadow(color: .black.opacity(0.14), radius: 2.5, y: 1)
            }
            Image("Loupe").resizable().scaledToFit()
                .frame(width: diameter * 0.66, height: diameter * 0.66)
                .scaleEffect(on ? 1.06 : 1)
        }
        .frame(width: diameter, height: diameter)
        .animation(.snappy, value: on)
    }
}
