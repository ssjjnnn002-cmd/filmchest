import Combine
import SwiftUI
import SwiftData
import UniformTypeIdentifiers

struct RootView: View {
    @Environment(Router.self) private var router
    @Environment(\.modelContext) private var context
    @Query private var rolls: [RollItem]
    @Environment(\.scenePhase) private var scenePhase
    /// 저장소를 바꿔(샘플 기록) 다시 그릴 때는 시작 화면을 다시 보이지 않는다
    nonisolated(unsafe) private static var introDone = false
    @State private var showIntro = !RootView.introDone
    @State private var showWelcome = false
    @AppStorage("filmscan.welcomeSeen") private var welcomeSeen = false
    @AppStorage("filmscan.notesSeen") private var notesSeen = ""
    @State private var news: [ReleaseNote] = []
    /// 기록이 바뀌면 잠깐 기다렸다가 드라이브·폴더에 올린다 (연달아 고칠 땐 한 번만)
    @State private var syncTask: Task<Void, Never>?
    /// 앱을 보고 있는 동안 다른 기기(웹·갤럭시)에서 고친 기록을 가끔 받아 온다
    @State private var pullTimer = Timer.publish(every: 60, on: .main, in: .default).autoconnect()
    /// 다른 기기에서 고친 기록을 거의 바로 받도록 5초마다 확인 (드라이브 파일이 바뀌었을 때만 받는다)
    /// .default: 스크롤하는 동안에는 돌지 않는다 (스크롤 중에 저장·맞추기가 끼어들면 화면이 멈칫한다)
    @State private var quickTimer = Timer.publish(every: 5, on: .main, in: .default).autoconnect()

    private var loadedCount: Int { rolls.filter { $0.deletedAt == nil && $0.status == .loaded }.count }
    private var pendingCount: Int { rolls.filter { $0.deletedAt == nil && ($0.status == .finished || $0.status == .atLab) }.count }

    /// 바뀐 기록을 올린다: 파일 앱 폴더, 구글 드라이브 기록, 스캔 사진 (바뀐 게 없으면 건너뛴다)
    private func syncNow(delay: Double, keepAwake: Bool = false) {
        syncTask?.cancel()
        let awake = keepAwake ? BackgroundUpload.beginSync() : nil
        syncTask = Task {
            defer { if let awake { BackgroundUpload.endSync(awake) } }
            if delay > 0 { try? await Task.sleep(for: .seconds(delay)) }
            // 스크롤 중이면 멈춘 뒤에 올린다 (뒤로 갈 때는 기다리지 않는다)
            while !keepAwake, !Task.isCancelled, RunLoop.main.currentMode == .tracking { try? await Task.sleep(for: .milliseconds(300)) }
            guard !Task.isCancelled, !Store.isSample else { return }
            await AutoBackup.runQuietly(context)
            guard GoogleAuth.isConnected else { return }
            try? await DriveSync.push(context)
            await DrivePhotos.sync(context)
        }
    }

    /// 예전 버전에서 한 앨범에 섞인 롤들을 롤마다 앨범으로 나눈다 (한 번 나누면 다음부터는 할 일이 없다)
    private func splitMergedAlbums() async {
        guard AppSettings.albumMode == .perRoll else { return }
        let items = rolls.filter { $0.deletedAt == nil && $0.albumIdentifier != nil }
            .sorted { ($0.importedAt ?? $0.loadedAt) < ($1.importedAt ?? $1.loadedAt) }
            .map { r in
                PhotoLibrary.RollAlbum(rollID: r.id, albumID: r.albumIdentifier!, title: r.albumTitle,
                                       assetIDs: (r.frames ?? []).sorted { $0.index < $1.index }.compactMap(\.assetIdentifier))
            }
        let moved = await PhotoLibrary.splitMergedAlbums(items)
        guard !moved.isEmpty else { return }
        for r in rolls { if let id = moved[r.id] { r.albumIdentifier = id } }
        try? context.save()
    }

    private var importing: Bool {
        router.importRequest != nil || router.incoming != nil || router.incomingPhotos != nil || router.fetching != nil
    }

    /// 업데이트 뒤 처음 열 때 한 번: 새로워진 점 (가져오기로 열렸으면 다음에)
    private func showNews() {
        guard !importing, let latest = ReleaseNote.all.first?.id else { return }
        let cameras = (try? context.fetchCount(FetchDescriptor<CameraItem>())) ?? 0
        news = ReleaseNote.unseen(since: notesSeen, hasRecords: cameras + rolls.count > 0)
        notesSeen = latest
    }

    var body: some View {
        @Bindable var router = router
        TabView(selection: $router.tab) {
            Tab("내 장비", systemImage: "camera", value: AppTab.library) {
                NavigationStack { LibraryView() }
            }
            Tab("촬영 중", systemImage: "film", value: AppTab.shooting) {
                NavigationStack { ShootingView() }
            }
            .badge(loadedCount)
            Tab("현상 스캔", systemImage: "tray.and.arrow.down", value: AppTab.pending) {
                NavigationStack { PendingView() }
            }
            .badge(pendingCount)
            Tab("롤 보관함", systemImage: "square.stack", value: AppTab.rolls) {
                NavigationStack(path: $router.rollsPath) { RollsView() }
            }
        }
        .tabViewStyle(.sidebarAdaptable)
        .syncCustomFilms()
        .sheet(isPresented: $router.showLoadFilm) {
            LoadFilmView(initialCamera: router.loadFilmCamera)
        }
        .sheet(item: $router.importRequest) { request in
            ImportFlowView(zipURL: request.zipURL, preselectedRoll: request.roll) { saved in
                router.importRequest = nil
                guard let saved else { return }
                Task { @MainActor in
                    try? await Task.sleep(for: .milliseconds(350))
                    router.showRoll(saved)
                }
            }
            #if os(macOS)
            .frame(minWidth: 520, minHeight: 620)
            #endif
        }
        .sheet(item: $router.incoming) { incoming in
            IncomingImportView(zips: incoming.urls) { saved in
                router.incoming = nil
                guard let saved else { return }
                Task { @MainActor in
                    try? await Task.sleep(for: .milliseconds(350))
                    router.showRoll(saved)
                }
            }
        }
        .sheet(item: $router.incomingPhotos) { incoming in
            PhotoImportFlow(photos: incoming.photos, missing: incoming.missing) { router.incomingPhotos = nil }
        }
        .alert("사진을 찾지 못했어요", isPresented: $router.photoMissingAlert) {
            Button("확인", role: .cancel) {}
        } message: {
            Text("사진 앱에서 같은 사진을 찾지 못했어요. 필름함 › 현상 스캔 › + › 기존 롤 가져오기 › 사진 앱에서 고르기로 가져와 주세요.")
        }
        .alert("파일을 열지 못했어요", isPresented: $router.openFailed) {
            Button("확인", role: .cancel) {}
        } message: {
            Text("파일을 기기에 내려받은 뒤 다시 골라 주세요.")
        }
        .fileImporter(isPresented: $router.showZipPicker, allowedContentTypes: [.zip, .folder], allowsMultipleSelection: true) { result in
            guard case .success(let urls) = result, !urls.isEmpty else { return }
            // 롤 화면에서 고른 경우는 그 롤로 바로, 아니면 어디로 넣을지 묻는다
            if let roll = router.zipTargetRoll, let url = urls.first { router.openZip(url, roll: roll) }
            else { router.receiveZips(urls) }
        }
        .overlay { if let fetching = router.fetching { FetchingOverlay(state: fetching) } }
        // 개발자 모드 샘플 기록: 비어 있으면 채우고, 화면 위에 '샘플' 표시
        .task { await SampleSeed.fillIfEmpty(context) }
        .task { await FrameWarmer.run(context) }
        .overlay(alignment: .top) {
            if Store.isSample {
                Text("샘플").font(.caption2.weight(.bold)).foregroundStyle(.white)
                    .padding(.horizontal, 10).padding(.vertical, 2)
                    .background(Color(red: 1, green: 0.54, blue: 0), in: Capsule())
                    .allowsHitTesting(false)
            }
        }
        .task {
            Trash.purge(in: context)
            await splitMergedAlbums()
            if Subscriptions.subscriptionEnabled { await Subscriptions.shared.listen() }
        }
        #if DEBUG
        .task { DebugSeed.run(context: context, router: router) }
        #endif
        // 가져오기 확장(filmchest://import) 또는 공유 시트의 '필름함' 앱으로 받은 파일
        .onOpenURL { url in
            if url.isFileURL {
                router.receiveZips([url])
            } else if url.scheme == "filmchest", url.host == "folders" {
                router.receiveFolderLinks(url)
            } else if url.scheme == "filmchest", url.host == "photos" {
                let refs = SharedPhotoRef.decode(url)
                let files = Store.takeAllFromInbox()
                Task { await router.receiveSharedPhotos(refs, files: files) }
            } else if url.scheme == "filmchest" {
                router.receiveFiles(Store.takeAllFromInbox())
            }
        }
        // 확장이 앱을 열지 못했을 때를 대비해, 앱이 앞으로 올 때 대기함을 확인한다
        .onChange(of: scenePhase) { _, phase in
            // 뒤로 가거나 닫아도 iOS가 주는 시간(약 30초) 안에 기록 올리기를 끝낸다
            if phase == .background { syncNow(delay: 0, keepAwake: true) }
            // 열 때: 다른 기기 기록을 받고, 아직 안 올린 기록·사진을 올린다
            if phase == .active { DriveSync.onActive(context); syncNow(delay: 3) }
            if phase == .active, router.importRequest == nil, router.incoming == nil, router.incomingPhotos == nil {
                router.receiveFiles(Store.takeAllFromInbox())
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: ModelContext.didSave)) { _ in syncNow(delay: 1.5) }
        .sheet(isPresented: $showWelcome) { WelcomeView() }
        .sheet(isPresented: Binding(get: { !news.isEmpty }, set: { if !$0 { news = [] } })) { WhatsNewSheet(notes: news) }
        // 안내가 떠 있을 때 공유로 파일이 들어오면 가져오기가 먼저다
        .onChange(of: importing) { _, on in if on { news = [] } }
        // 로그아웃하면 시작 화면으로 (기록은 기기에 남아 있다)
        .onReceive(NotificationCenter.default.publisher(for: DriveSync.signedOut)) { _ in showWelcome = true }
        .onReceive(pullTimer) { _ in if scenePhase == .active { DriveSync.onActive(context) } }
        .onReceive(quickTimer) { _ in
            guard scenePhase == .active else { return }
            // 고친 기록은 저장소가 스스로 저장할 때까지 기다리지 않고 바로 저장한다 → 곧바로 드라이브에 올라간다
            if context.hasChanges { try? context.save() }
            DriveSync.quickPull(context)
        }
        .overlay {
            if showIntro {
                IntroView {
                    showIntro = false
                    RootView.introDone = true
                    // 처음 켤 때 한 번: 구글로 시작하기 (이미 연결했으면 묻지 않는다)
                    if !GoogleAuth.isConnected && (!welcomeSeen || DriveSync.keptAccount != nil) { showWelcome = true } else { showNews() }
                }
                    .transition(.opacity)
            }
        }
        // Mac/iPad: zip을 창으로 끌어다 놓기
        .dropDestination(for: URL.self) { urls, _ in
            let zips = urls.filter { $0.pathExtension.lowercased() == "zip" }
            guard !zips.isEmpty else { return false }
            router.receiveZips(zips)
            return true
        }
        // 맨 바깥에: 여기서 여는 창(장착·가져오기·시작하기)의 글씨·스위치도 같은 색
        .tint(Theme.safelight)
    }
}
