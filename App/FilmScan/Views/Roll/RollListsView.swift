import SwiftUI
import SwiftData
import UniformTypeIdentifiers
import FilmScanCore

/// 촬영 중: 카메라별로 장착된 필름
struct ShootingView: View {
    @Environment(Router.self) private var router
    @Query(filter: #Predicate<RollItem> { $0.statusRaw == "loaded" }, sort: \RollItem.loadedAt, order: .reverse)
    private var rolls: [RollItem]
    /// 목록 줄 안에 시트를 두면 키보드가 목록을 밀 때 입력 칸이 다시 만들어져 커서가 빠진다
    @State private var dropOff: RollItem?
    @State private var dropOffHeld: RollItem?
    @State private var dropOffWasLoaded = false
    @State private var showMeterOnly = false
    /// 상세 기록 (노출계로 컷마다 기록). 목록 줄 안에 두면 목록이 다시 그려질 때 노출계가 새로 만들어져 값이 풀린다
    @State private var meterRoll: RollItem?
    @State private var dropOffAfterMeter: RollItem?
    /// 길게 누르거나 밀어서 지우기 (롤 보관함과 같은 확인)
    @State private var deleting: RollItem?
    /// 노출계는 아직 개발자 모드에서만 (설정 > 버전 > 개발자 모드)
    @AppStorage("devMode") private var devMode = false

    private var visible: [RollItem] { rolls.filter { $0.deletedAt == nil } }

    var body: some View {
        List {
            if visible.isEmpty {
                ContentUnavailableView {
                    Label("장착된 필름이 없어요", systemImage: "film")
                } actions: {
                    Button("필름 장착하기") { router.loadFilm() }.buttonStyle(.borderedProminent)
                }
                .listRowBackground(Color.clear)
            }
            ForEach(visible) { roll in
                Section {
                    NavigationLink(value: roll) { LoadedRollCard(roll: roll) }
                        .listRowSeparator(.hidden, edges: .bottom)
                        // 롤 보관함과 같게: 길게 누르면 메뉴, 왼쪽→오른쪽 밀면 즐겨찾기, 오른쪽→왼쪽 밀면 삭제
                        .contextMenu {
                            Button(roll.isFavorite ? "즐겨찾기 해제" : "즐겨찾기", systemImage: "star") { roll.isFavorite.toggle() }
                            Button("삭제", systemImage: "trash", role: .destructive) { deleting = roll }
                        }
                        .swipeActions(edge: .leading) {
                            Button { roll.isFavorite.toggle() } label: {
                                Label(roll.isFavorite ? "해제" : "즐겨찾기", systemImage: roll.isFavorite ? "star.slash" : "star.fill")
                            }
                            .tint(.yellow)
                        }
                        .swipeActions(edge: .trailing) {
                            Button("삭제", systemImage: "trash", role: .destructive) { deleting = roll }.tint(.red)
                        }
                    RollQuickActions(roll: roll, onMeter: { meterRoll = roll }) { openDropOff(roll) }
                }
            }
        }
        .listSectionSpacing(16)
        .scrollContentBackground(.hidden)
        .background(Theme.paper)
        .navigationTitle("촬영 중")
        .confirmationDialog("이 롤 기록을 삭제할까요? 24시간 안에는 설정에서 되돌릴 수 있어요.",
                            isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
                            titleVisibility: .visible) {
            Button("삭제", role: .destructive) {
                // 카메라에서 빼고 휴지통으로 (롤 보관함 삭제와 같음)
                deleting?.deletedAt = Date()
                deleting = nil
            }
        }
        .navigationDestination(for: RollItem.self) { RollDetailView(roll: $0) }
        .toolbar {
            #if os(iOS)
            // 노출계는 정확도 문제로 보류 (설정 > 노출계 시험에서만)
            #endif
            ToolbarItem { Button("필름 장착하기", systemImage: "plus") { router.loadFilm() } }
        }
        #if os(iOS)
        // 노출계만: 카메라·필름 없이 재기만 (감도는 노출계에서 고른다)
        .fullScreenCover(isPresented: $showMeterOnly) {
            NativeMeterView(gear: MeterGear(cameraName: "노출계"), session: "meter-only", onClose: { showMeterOnly = false })
        }
        // 노출계에서 촬영을 끝내면 닫히고 나서 현상 맡기기로 이어진다
        .fullScreenCover(item: $meterRoll, onDismiss: {
            if let roll = dropOffAfterMeter { dropOffAfterMeter = nil; openDropOff(roll) }
        }) { roll in
            // 상세 기록: 노출계 없이 다이얼로 셔터·조리개를 골라 컷마다 기록 (장소·시간 포함)
            RollManualRecordView(roll: roll)
        }
        #endif
        .settingsButton()
        .sheet(item: $dropOff, onDismiss: endDropOffIfNeeded) { LabDropOffView(roll: $0) }
    }

    private func openDropOff(_ roll: RollItem) {
        dropOffWasLoaded = roll.status == .loaded
        dropOffHeld = roll
        dropOff = roll
    }

    /// 저장해야만 현상 맡김으로 넘어간다. 취소하면 아무것도 바꾸지 않는다 (촬영 중이던 롤은 그대로).
    /// 촬영 중이던 롤을 현상소에 맡겼으면 현상 스캔으로 넘어간다.
    private func endDropOffIfNeeded() {
        if dropOffWasLoaded, dropOffHeld?.status == .atLab {
            router.tab = .pending
        }
        dropOffHeld = nil
        dropOffWasLoaded = false
    }
}

struct LoadedRollCard: View {
    let roll: RollItem
    @Environment(Router.self) private var router

    var body: some View {
        HStack(spacing: 14) {
            Group {
                if let camera = roll.camera { CameraCoverView(camera: camera) } else { Color.clear }
            }
                .frame(width: 88, height: 64)
                .overlay(alignment: .bottomTrailing) {
                    FilmCanisterView(stock: roll.film, format: roll.format)
                        .frame(width: 40, height: 40)
                        .offset(x: 2, y: 8) // 오른쪽 글자와 붙지 않게 조금 왼쪽 (웹·갤럭시와 같음)
                }
            VStack(alignment: .leading, spacing: 4) {
                Text(roll.cameraName).font(.headline)
                Text(roll.filmName + (roll.shotISO.map { " @ \($0)" } ?? "")).font(.subheadline).foregroundStyle(Theme.safelight)
                Text("\(Fmt.day.string(from: roll.loadedAt)) 장착 · 촬영일 \(roll.shootingDays.count)일")
                    .font(.caption).foregroundStyle(.secondary)
                if router.locatingRollIDs.contains(roll.id) {
                    HStack(spacing: 6) {
                        ProgressView().controlSize(.mini)
                        Text("현재 위치 기록 중…").font(.caption).foregroundStyle(.secondary)
                    }
                } else if let place = roll.sortedLocations.map(\.name).filter({ !$0.isEmpty }).joined(separator: " → ").nilIfBlank {
                    let weather = roll.sortedLocations.last?.weather.map { " · \($0.summary)" } ?? ""
                    Text(place + weather).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
            }
        }
        .padding(.vertical, 4)
    }
}

struct RollQuickActions: View {
    let roll: RollItem
    var onMeter: () -> Void = {}
    var onDropOff: () -> Void
    @State private var showPlace = false

    /// 촬영일 추가는 롤 화면에서. 장소가 이미 있으면 촬영 끝내기만.
    /// 촬영 끝내기는 현상 맡기기 창으로 이어진다. 닫으면 촬영 완료로 남긴다.
    var body: some View {
        HStack(spacing: 8) {
            if roll.locations.isEmpty {
                Button("장소 추가", systemImage: "mappin.and.ellipse") { showPlace = true }
                    .buttonStyle(.bordered)
                    .labelStyle(.titleAndIcon)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
            }
            #if os(iOS)
            // 장소 추가 · 상세 기록(다이얼로 컷마다 기록) · 촬영 끝내기
            Button {
                onMeter()
            } label: {
                Text("상세 기록").frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)
            Button {
                onDropOff()
            } label: {
                Text("촬영 끝내기").frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .tint(Theme.safelight)
            #else
            Button {
                onDropOff()
            } label: {
                Text("촬영 끝내기").frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .tint(Theme.safelight)
            #endif
        }
        .font(.subheadline.weight(.semibold))
        .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 12, trailing: 16))
        .sheet(isPresented: $showPlace) { PlaceEditView(roll: roll, segment: nil) }
    }
}

/// 현상 스캔: 촬영 완료 / 현상 맡긴 롤
struct PendingView: View {
    @Environment(Router.self) private var router
    @Query(filter: #Predicate<RollItem> { $0.statusRaw == "finished" || $0.statusRaw == "atLab" },
           sort: \RollItem.loadedAt, order: .reverse)
    private var rolls: [RollItem]
    @State private var dropOff: RollItem?
    @State private var showArchive = false
    @State private var showChoice = false
    @State private var showMultiZip = false
    @State private var queue: [ImportQueueStore.Job] = ImportQueueStore.load()
    @State private var presented: ImportQueueStore.Job?
    /// 지금 창이 닫힌 뒤에 열 파일. 닫히는 중에 바로 열면 창이 도로 꺼진다.
    @State private var followUp: ImportQueueStore.Job?
    @State private var confirmClearQueue = false

    var body: some View {
        List {
            if !queue.isEmpty {
                Section {
                    ForEach(queue) { job in
                        Button {
                            presented = job
                        } label: {
                            HStack {
                                Image(systemName: "doc.zipper")
                                Text(job.name).lineLimit(1)
                                Spacer()
                                if presented?.id == job.id {
                                    Text("지금").font(.caption.weight(.semibold)).foregroundStyle(Theme.safelight)
                                }
                                Button { removeJob(job) } label: {
                                    Image(systemName: "trash")
                                        .font(.subheadline)
                                        .foregroundStyle(.red)
                                        .frame(width: 34, height: 34)
                                        .background(Color.red.opacity(0.12), in: Circle())
                                }
                                .buttonStyle(.borderless)
                                .accessibilityLabel("\(job.name) 대기열에서 삭제")
                            }
                        }
                        .swipeActions {
                            Button("삭제", role: .destructive) { removeJob(job) }
                        }
                    }
                } header: {
                    HStack {
                        Text("가져오기 대기열 · \(queue.count)")
                        Spacer()
                        Button("모두 비우기", role: .destructive) { confirmClearQueue = true }
                            .font(.footnote.weight(.semibold))
                            .textCase(nil)
                    }
                } footer: {
                    Text("닫아도 여기 남아요. 줄을 누르면 이어서 입력해요.")
                }
            }

            Section {
                Button("zip 파일 열기", systemImage: "doc.zipper") { router.pickZip() }
            } footer: {
                #if os(iOS)
                Text("다 고른 뒤 오른쪽 위 '열기'를 눌러야 들어와요. 파일 앱에서 zip을 공유 → '필름함'을 눌러도 돼요.")
                #else
                Text("zip 파일을 창으로 끌어다 놓아도 돼요.")
                #endif
            }

            let atLab = rolls.filter { $0.deletedAt == nil && $0.status == .atLab }
            let finished = rolls.filter { $0.deletedAt == nil && $0.status == .finished }

            if !atLab.isEmpty {
            // 자가현상은 맡긴 롤과 따로 묶는다
            ForEach([false, true], id: \.self) { own in
                let group = atLab.filter { $0.isSelfDev == own }
                if !group.isEmpty {
                    Section("\(own ? SelfDev.name : "현상 맡김") · \(group.count)") {
                        ForEach(group) { roll in
                            pendingRow(roll, label: "불러오기", prominent: true) { router.pickZip(for: roll) }
                        }
                    }
                }
            }
            }
            if !finished.isEmpty {
            Section("촬영 완료 · \(finished.count)") {
                ForEach(finished) { roll in
                    pendingRow(roll, label: "현상 방법 고르기", prominent: false) { dropOff = roll }
                }
            }
            }
            if atLab.isEmpty && finished.isEmpty && queue.isEmpty {
                ContentUnavailableView("현상할 롤이 없어요", systemImage: "tray")
                    .listRowBackground(Color.clear)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.paper)
        .navigationTitle("현상 스캔")
        .confirmationDialog("대기열의 zip \(queue.count)개를 모두 지울까요?", isPresented: $confirmClearQueue, titleVisibility: .visible) {
            Button("모두 지우기", role: .destructive) {
                for job in queue { ImportQueueStore.remove(job) }
                queue = ImportQueueStore.load()
                presented = nil
            }
        }
        .navigationDestination(for: RollItem.self) { RollDetailView(roll: $0) }
        .sheet(item: $dropOff) { LabDropOffView(roll: $0) }
        .sheet(isPresented: $showArchive) { ArchiveImportView(onSaved: { router.showRoll($0) }) }
        .sheet(item: $presented, onDismiss: openFollowUp) { job in
            ArchiveImportView(presetFileURL: ImportQueueStore.fileURL(job), sourceName: job.displayName, stepTitle: "\(job.index) / \(job.total)") {
                handOff(job)
            }
        }
        .sheet(isPresented: $showChoice) {
            ImportChoiceSheet(
                onOne: {
                    showChoice = false
                    Task { @MainActor in
                        try? await Task.sleep(for: .milliseconds(450))
                        showArchive = true
                    }
                },
                onMany: {
                    showChoice = false
                    Task { @MainActor in
                        try? await Task.sleep(for: .milliseconds(450))
                        showMultiZip = true
                    }
                }
            )
        }
        .fileImporter(isPresented: $showMultiZip, allowedContentTypes: [.zip, .folder], allowsMultipleSelection: true) { result in
            if case .success(let urls) = result { enqueue(urls) }
        }
        // 파일 앱 등에서 받은 여러 롤을 대기열에 넣었을 때
        .onChange(of: router.queueAdded) { _, added in
            guard added != nil else { return }
            let wasEmpty = presented == nil
            queue = ImportQueueStore.load()
            guard wasEmpty, let first = queue.first else { return }
            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(600))
                if presented == nil { presented = first }
            }
        }
        .toolbar {
            ToolbarItem {
                Button("기존 롤 가져오기", systemImage: "plus") { showChoice = true }
            }
        }
        .settingsButton()
    }

    /// 롤 한 줄 + 아래에 넓은 버튼 (촬영 중 카드와 같은 모양. 옆에 두면 이름이 잘린다)
    private func pendingRow(_ roll: RollItem, label: String, prominent: Bool, action: @escaping () -> Void) -> some View {
        Group {
            NavigationLink(value: roll) { RollRow(roll: roll) }
                .listRowSeparator(.hidden, edges: .bottom)
            Group {
                if prominent {
                    Button(action: action) { Text(label).frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent)
                } else {
                    Button(action: action) { Text(label).frame(maxWidth: .infinity) }.buttonStyle(.bordered)
                }
            }
            .tint(Theme.safelight)
            .font(.subheadline.weight(.semibold))
            .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 12, trailing: 16))
            .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
        }
    }

    private func enqueue(_ urls: [URL]) {
        Task { @MainActor in
            let wasEmpty = queue.isEmpty
            let jobs = await router.addToQueue(urls)
            guard !jobs.isEmpty else { return }
            queue = ImportQueueStore.load()
            guard wasEmpty, let first = jobs.first else { return }
            try? await Task.sleep(for: .milliseconds(600))
            if presented == nil { presented = first }
        }
    }

    private func handOff(_ job: ImportQueueStore.Job) {
        let index = queue.firstIndex { $0.id == job.id } ?? 0
        ImportQueueStore.remove(job)
        queue = ImportQueueStore.load()
        followUp = queue.indices.contains(index) ? queue[index] : nil
        presented = nil
    }

    private func openFollowUp() {
        guard let next = followUp else { return }
        followUp = nil
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(400))
            if presented == nil { presented = next }
        }
    }

    private func removeJob(_ job: ImportQueueStore.Job) {
        ImportQueueStore.remove(job)
        queue = ImportQueueStore.load()
        if followUp?.id == job.id { followUp = nil }
        if presented?.id == job.id { presented = nil }
    }
}

/// 롤 보관함: 전체 기록 + 필터
struct RollsView: View {
    @Environment(\.modelContext) private var context
    @Environment(Router.self) private var router
    @Query(sort: \RollItem.loadedAt, order: .reverse) private var rolls: [RollItem]
    @Query private var projects: [ProjectItem]
    @State private var search = ""
    @State private var favoritesOnly = false
    @AppStorage("rollStatusTab") private var statusTab: RollStatusTab = .all
    @AppStorage("rollViewMode") private var mode: RollViewMode = .list
    @AppStorage("rollSortField") private var sort: RollSort = .time
    @AppStorage("rollSortAscending") private var ascending = false
    @AppStorage("rollGroupBy") private var groupBy: RollGroupBy = .period
    @AppStorage("rollGrouping") private var period: RollGrouping = .month
    @State private var deleting: RollItem?
    @State private var filing: RollItem?
    @State private var showChoice = false
    @State private var showArchive = false
    @State private var showMultiZip = false

    private var filtered: [RollItem] {
        rolls.filter { r in
            if r.deletedAt != nil { return false }
            if favoritesOnly && !r.isFavorite { return false }
            if !statusTab.includes(r.status) { return false }
            if !search.isEmpty {
                // 태그도 검색된다 (#를 붙여도 된다)
                let q = search.hasPrefix("#") ? String(search.dropFirst()) : search
                let text = [r.displayTitle, r.filmName, r.cameraName, r.labName ?? "", r.note ?? "",
                            r.locations.map { "\($0.name) \($0.memo ?? "")" }.joined(separator: " "), r.tags.joined(separator: " ")]
                if !SearchAlias.matches(q, text) { return false }
            }
            return true
        }
    }

    /// 정렬 기준 + 오름·내림차순. 기준 값이 같으면 시간 순
    private func sorted(_ list: [RollItem]) -> [RollItem] {
        let time: (RollItem) -> Date = { $0.sortedDays.first?.startedAt ?? $0.loadedAt }
        func text(_ r: RollItem) -> String {
            switch sort {
            case .name: r.displayTitle
            case .tag: r.tags.sorted().first ?? ""
            case .film: r.filmName
            case .time: ""
            }
        }
        return list.sorted { a, b in
            if sort != .time {
                let x = text(a), y = text(b)
                // 태그가 없는 롤은 늘 맨 아래
                if x.isEmpty != y.isEmpty { return y.isEmpty }
                let c = x.localizedStandardCompare(y)
                if c != .orderedSame { return ascending ? c == .orderedAscending : c == .orderedDescending }
            }
            return ascending ? time(a) < time(b) : time(a) > time(b)
        }
    }

    /// 그룹화 기준대로 묶기
    private var groups: [(key: String, title: String, rolls: [RollItem])] {
        let list = filtered
        switch groupBy {
        case .period:
            // 촬영일을 모르는 롤은 맨 아래 '날짜 알 수 없음'으로 (키 0)
            let older = sort == .time && ascending
            let byKey: [Int: [RollItem]] = Dictionary(grouping: list) { r -> Int in
                r.dateUnknown ? 0 : period.key(for: r.sortedDays.first?.startedAt ?? r.loadedAt)
            }
            let keys: [Int] = byKey.keys.sorted { a, b in
                if (a == 0) != (b == 0) { return b == 0 }
                return older ? a < b : a > b
            }
            return keys.map { k in
                (key: String(k), title: k == 0 ? "날짜 알 수 없음" : period.title(for: k), rolls: sorted(byKey[k] ?? []))
            }
        case .project:
            let live = projects.filter { !$0.isArchived }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
            var out = live.compactMap { p -> (key: String, title: String, rolls: [RollItem])? in
                let ids = Set(p.rollIDs)
                let inP = list.filter { ids.contains($0.id) }
                return inP.isEmpty ? nil : (key: "p:\(p.id)", title: p.name.isEmpty ? "이름 없는 프로젝트" : p.name, rolls: sorted(inP))
            }
            let filed = Set(live.flatMap(\.rollIDs))
            let none = list.filter { !filed.contains($0.id) }
            if !none.isEmpty { out.append((key: "p:none", title: "프로젝트 없음", rolls: sorted(none))) }
            return out
        case .camera:
            let byCam: [String: [RollItem]] = Dictionary(grouping: list) { r -> String in r.cameraLabel ?? "" }
            let names: [String] = byCam.keys.sorted { a, b in
                if a.isEmpty != b.isEmpty { return b.isEmpty }
                return a.localizedStandardCompare(b) == .orderedAscending
            }
            return names.map { n in
                (key: "c:\(n)", title: n.isEmpty ? "카메라 알 수 없음" : n, rolls: sorted(byCam[n] ?? []))
            }
        case .film:
            return Dictionary(grouping: list, by: \.filmName)
                .sorted { $0.key.localizedStandardCompare($1.key) == .orderedAscending }
                .map { (key: "f:\($0.key)", title: $0.key, rolls: sorted($0.value)) }
        }
    }

    var body: some View {
        content
            .toolbar {
                ToolbarItem {
                    Menu {
                        Picker("보기", selection: $mode) {
                            ForEach(RollViewMode.allCases) { Label($0.displayName, systemImage: $0.symbol).tag($0) }
                        }
                    } label: {
                        Image(systemName: mode.symbol)
                    }
                    .accessibilityLabel("보기 방식")
                }
                // 현상 스캔과 같은 '기존 롤 가져오기'
                ToolbarItem {
                    Button("기존 롤 가져오기", systemImage: "plus") { showChoice = true }
                }
            }
            .settingsButton()
            .sheet(isPresented: $showChoice) {
                ImportChoiceSheet(
                    onOne: {
                        showChoice = false
                        Task { @MainActor in
                            try? await Task.sleep(for: .milliseconds(450))
                            showArchive = true
                        }
                    },
                    onMany: {
                        showChoice = false
                        Task { @MainActor in
                            try? await Task.sleep(for: .milliseconds(450))
                            showMultiZip = true
                        }
                    }
                )
            }
            .sheet(isPresented: $showArchive) { ArchiveImportView(onSaved: { router.showRoll($0) }) }
            // 여러 롤: 대기열에 넣고 현상 스캔에서 차례로 입력
            .fileImporter(isPresented: $showMultiZip, allowedContentTypes: [.zip, .folder], allowsMultipleSelection: true) { result in
                if case .success(let urls) = result { router.enqueueArchive(urls) }
            }
            .background(Theme.paper)
            .navigationTitle("롤 보관함")
            .task(id: "\(mode.rawValue)|\(rolls.count)") { await warmCovers() }
            .navigationDestination(for: RollItem.self) { RollDetailView(roll: $0) }
            .navigationDestination(for: ProjectRoute.self) { ProjectRouteView(route: $0) }
            .sheet(item: $filing) { RollProjectsPicker(roll: $0) }
            .confirmationDialog("이 롤 기록을 삭제할까요? 24시간 안에는 설정에서 되돌릴 수 있어요. '기록만 삭제'는 사진 앱 사진을 남겨요.",
                                isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
                                titleVisibility: .visible) {
                Button(deleting?.photoAssetIDs.isEmpty != false ? "삭제" : "기록만 삭제", role: .destructive) {
                    deleting?.deletedAt = Date()
                    deleting = nil
                }
                if let roll = deleting, !roll.photoAssetIDs.isEmpty {
                    Button("사진 앱 사진까지 삭제", role: .destructive) {
                        deleting = nil
                        Task { _ = await roll.deleteWithPhotos() }
                    }
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        switch mode {
        case .gallery:
            // 갤러리: 목록의 화살표 없이 카드만
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    controls
                    emptyState
                    ForEach(groups, id: \.key) { group in
                        VStack(alignment: .leading, spacing: 8) {
                            groupTitle(group)
                                .padding(.horizontal, 20)
                            LazyVGrid(columns: [GridItem(.adaptive(minimum: 150, maximum: 240), spacing: 10)], spacing: 10) {
                                ForEach(group.rolls) { roll in
                                    NavigationLink(value: roll) { RollGridCard(roll: roll) }
                                        .buttonStyle(.plain)
                                        .contextMenu { rollMenu(roll) }
                                }
                            }
                            .padding(.horizontal, 16)
                        }
                    }
                }
                .padding(.vertical, 8)
            }
        case .list:
            List {
                Section { controls }
                    // 목록 카드 왼쪽 끝과 줄을 맞춘다 (안쪽 여백 16을 되돌림)
                    .listRowInsets(EdgeInsets(top: 0, leading: -16, bottom: 0, trailing: -16))
                    .listRowBackground(Color.clear)
                emptyState.listRowBackground(Color.clear)
                ForEach(groups, id: \.key) { group in
                    Section { groupRows(group) } header: { groupTitle(group) }
                }
            }
            .scrollContentBackground(.hidden)
        }
    }

    /// 화면을 연 뒤 아래쪽 롤 사진도 미리 하나씩 줄여 둔다 (처음 내릴 때도 끊기지 않게)
    private func warmCovers() async {
        try? await Task.sleep(for: .milliseconds(600))
        for roll in rolls.prefix(120) {
            guard !Task.isCancelled else { return }
            guard roll.modelContext != nil, roll.deletedAt == nil else { continue }
            _ = await roll.coverImage(maxPixel: mode == .gallery ? 500 : 160)
            try? await Task.sleep(for: .milliseconds(8))
        }
    }

    private func groupTitle(_ group: (key: String, title: String, rolls: [RollItem])) -> some View {
        Text("\(group.title) · \(group.rolls.count)롤")
            .font(.headline).foregroundStyle(Color(.secondaryLabel))
    }

    @ViewBuilder
    private func groupRows(_ group: (key: String, title: String, rolls: [RollItem])) -> some View {
        ForEach(group.rolls) { roll in
            NavigationLink(value: roll) { RollRow(roll: roll) }
                .swipeActions(edge: .leading) {
                    Button {
                        roll.isFavorite.toggle()
                    } label: {
                        Label(roll.isFavorite ? "해제" : "즐겨찾기", systemImage: roll.isFavorite ? "star.slash" : "star.fill")
                    }
                    .tint(.yellow)
                }
                .swipeActions(edge: .trailing) {
                    Button("삭제", systemImage: "trash", role: .destructive) { deleting = roll }.tint(.red)
                }
                .contextMenu { rollMenu(roll) }
                // 구분선 없이 촘촘하게 (사진이 줄을 나눈다)
                .listRowSeparator(.hidden)
                // 카드 맨 위·맨 아래는 여유 있게
                .listRowInsets(EdgeInsets(top: roll.id == group.rolls.first?.id ? 14 : 5, leading: 14,
                                          bottom: roll.id == group.rolls.last?.id ? 14 : 5, trailing: 16))
        }
    }

    /// 상태 탭 + 정렬·그룹화·즐겨찾기
    private var controls: some View {
        VStack(spacing: 10) {
            ProjectStrip(rolls: rolls)
            // 검색은 늘 보이게 (내 장비와 같은 모양, 웹·갤럭시와 같은 자리)
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField("필름, 카메라, 장소, 메모, #태그", text: $search).autocorrectionDisabled()
                if !search.isEmpty {
                    Button { search = "" } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.tertiary) }
                        .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 10).padding(.vertical, 8)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 12))
            .padding(.horizontal, 16)
            if rolls.contains(where: { $0.deletedAt == nil }) {
                Picker("상태", selection: $statusTab) {
                    ForEach(RollStatusTab.allCases) { Text($0.displayName).tag($0) }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                filterBar
            }
        }
        .padding(.vertical, 4)
    }

    @ViewBuilder
    private var emptyState: some View {
        if rolls.allSatisfy({ $0.deletedAt != nil }) {
            ContentUnavailableView("아직 롤이 없어요", systemImage: "square.stack")
        } else if filtered.isEmpty {
            ContentUnavailableView {
                Label("조건에 맞는 롤이 없어요", systemImage: "line.3.horizontal.decrease.circle")
            } actions: {
                Button("처음으로") { favoritesOnly = false; statusTab = .all; search = "" }
            }
        }
    }

    @ViewBuilder
    private func rollMenu(_ roll: RollItem) -> some View {
        Button(roll.isFavorite ? "즐겨찾기 해제" : "즐겨찾기", systemImage: "star") { roll.isFavorite.toggle() }
        Button("프로젝트에 담기", systemImage: "folder.badge.plus") { filing = roll }
        Button("삭제", systemImage: "trash", role: .destructive) { deleting = roll }
    }

    private var filterBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                // 정렬: 기준 하나 + 선 아래 오름·내림차순
                Menu {
                    Picker("정렬 기준", selection: $sort) {
                        ForEach(RollSort.allCases) { Text($0.displayName).tag($0) }
                    }
                    Divider()
                    Picker("순서", selection: $ascending) {
                        Text("오름차순").tag(true)
                        Text("내림차순").tag(false)
                    }
                } label: {
                    chipLabel("\(sort.displayName) \(ascending ? "↑" : "↓")", icon: "arrow.up.arrow.down")
                }
                .buttonStyle(FilterChipStyle(active: false))

                // 그룹화: 네 가지 중 하나 + 기간이면 선 아래 단위
                Menu {
                    Picker("그룹화 기준", selection: $groupBy) {
                        ForEach(RollGroupBy.allCases) { Text($0.displayName).tag($0) }
                    }
                    if groupBy == .period {
                        Divider()
                        Picker("기간 단위", selection: $period) {
                            ForEach(RollGrouping.allCases) { Text($0.displayName).tag($0) }
                        }
                    }
                } label: {
                    chipLabel(groupBy == .period ? period.groupName : groupBy.groupName, icon: "square.stack.3d.up")
                }
                .buttonStyle(FilterChipStyle(active: false))

                Button { favoritesOnly.toggle() } label: {
                    HStack(spacing: 4) {
                        Image(systemName: favoritesOnly ? "star.fill" : "star").font(.caption.weight(.semibold))
                        Text("즐겨찾기").lineLimit(1)
                    }
                }
                .buttonStyle(FilterChipStyle(active: favoritesOnly))

            }
            .padding(.horizontal, 16)
        }
    }

    private func chipLabel(_ text: String, icon: String) -> some View {
        HStack(spacing: 4) {
            Image(systemName: icon).font(.caption.weight(.semibold))
            Text(text).lineLimit(1)
            Image(systemName: "chevron.down").font(.caption2.weight(.bold))
        }
    }
}

struct FilterChipStyle: ButtonStyle {
    let active: Bool

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.medium))
            .lineLimit(1)
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .background(Capsule().fill(active ? Theme.safelight : Theme.card))
            .overlay(Capsule().strokeBorder(active ? .clear : .secondary.opacity(0.25)))
            .foregroundStyle(active ? .white : .primary)
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

/// 롤 보관함 보기 방식
enum RollViewMode: String, CaseIterable, Identifiable {
    case gallery, list
    var id: String { rawValue }
    var displayName: String {
        switch self {
        case .gallery: "갤러리 보기"
        case .list: "목록 보기"
        }
    }
    var symbol: String {
        switch self {
        case .gallery: "square.grid.2x2"
        case .list: "list.bullet"
        }
    }
}

/// 롤 보관함 상태 탭
enum RollStatusTab: String, CaseIterable, Identifiable {
    case all, loaded, waiting, done
    var id: String { rawValue }
    var displayName: String {
        switch self {
        case .all: "전체"
        case .loaded: "촬영 중"
        case .waiting: "현상 스캔"
        case .done: "완료"
        }
    }
    /// 현상 스캔(탭과 같은 이름): 다 찍은 롤과 현상 맡긴 롤
    func includes(_ s: RollStatus) -> Bool {
        switch self {
        case .all: true
        case .loaded: s == .loaded
        case .waiting: s == .finished || s == .atLab
        case .done: s == .imported
        }
    }
}

/// 정렬 기준 (오름·내림차순은 따로)
enum RollSort: String, CaseIterable, Identifiable {
    case name, time, tag, film
    var id: String { rawValue }
    var displayName: String {
        switch self {
        case .name: "이름"
        case .time: "시간"
        case .tag: "태그"
        case .film: "종류"
        }
    }
}

/// 그룹화 기준
enum RollGroupBy: String, CaseIterable, Identifiable {
    case period, project, camera, film
    var id: String { rawValue }
    var displayName: String {
        switch self {
        case .period: "기간"
        case .project: "프로젝트"
        case .camera: "카메라"
        case .film: "필름 종류"
        }
    }
    var groupName: String {
        switch self {
        case .period: "기간별"
        case .project: "프로젝트별"
        case .camera: "카메라별"
        case .film: "필름별"
        }
    }
}

/// 기간 단위
enum RollGrouping: String, CaseIterable, Identifiable {
    case month, quarter, half, year

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .month: "월"
        case .quarter: "분기"
        case .half: "반기"
        case .year: "년"
        }
    }
    var groupName: String {
        switch self {
        case .month: "월별"
        case .quarter: "분기별"
        case .half: "반기별"
        case .year: "연도별"
        }
    }

    /// 정렬 가능한 기간 키 (예: 2026년 3분기 → 2026*100 + 3)
    func key(for date: Date) -> Int {
        let c = Calendar.current.dateComponents([.year, .month], from: date)
        let y = c.year ?? 0, m = c.month ?? 1
        switch self {
        case .month: return y * 100 + m
        case .quarter: return y * 100 + (m - 1) / 3 + 1
        case .half: return y * 100 + (m <= 6 ? 1 : 2)
        case .year: return y * 100
        }
    }

    func title(for key: Int) -> String {
        let y = key / 100, n = key % 100
        switch self {
        case .month: return "\(y)년 \(n)월"
        case .quarter: return "\(y)년 \(n)분기"
        case .half: return "\(y)년 \(n == 1 ? "상반기" : "하반기")"
        case .year: return "\(y)년"
        }
    }
}

/// 롤 그리드 카드: 첫 컷(없으면 필름 통) + 필름 + 날짜
struct RollGridCard: View {
    let roll: RollItem

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            // 사진이 없으면 상자 그림을 썸네일처럼 꽉 채운다
            RollCoverImage(roll: roll, maxPixel: 500)
            .frame(height: 104)
            .frame(maxWidth: .infinity)
            .clipped()
            .clipShape(RoundedRectangle(cornerRadius: 10))
            .overlay(alignment: .topTrailing) {
                if roll.isFavorite {
                    Image(systemName: "star.fill").font(.caption).foregroundStyle(.yellow).padding(6).shadow(radius: 2)
                }
            }
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 4) {
                    Text(roll.displayTitle).font(.subheadline.weight(.semibold)).lineLimit(1)
                    Spacer(minLength: 0)
                    StatusBadge(status: roll.status, selfDev: roll.isSelfDev)
                }
                Text([roll.hasCustomTitle ? roll.filmName : nil, roll.cameraName].compactMap { $0 }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                Text(roll.dateRangeText).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                // 목록형과 같이 장소·메모 한 줄 (비어 있어도 자리를 지켜 카드 높이가 같다)
                Text(roll.placeAndMemo.nilIfBlank ?? " ").font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                TagLine(tags: roll.tags)
            }
        }
        .padding(10)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 14))
    }
}

/// 기존 롤 가져오기. 툴바에서 뜨는 화살표 메뉴 대신, 웹처럼 아래에서 올라온다.
struct ImportChoiceSheet: View {
    var onOne: () -> Void
    var onMany: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            Text("기존 롤 가져오기")
                .font(.headline)
                .frame(maxWidth: .infinity)
                .padding(.top, 18)
                .padding(.bottom, 8)
            Button(action: onOne) {
                choiceRow("한 롤", "사진, zip, 폴더 하나를 바로 입력해요")
            }
            .buttonStyle(.plain)
            Divider().padding(.leading, 20)
            Button(action: onMany) {
                choiceRow("여러 롤", "zip이나 폴더를 여러 개 고르면 대기열에서 차례로 입력해요")
            }
            .buttonStyle(.plain)
            Spacer(minLength: 0)
        }
        .background(Theme.paper)
        .presentationDetents([.height(260)])
        .presentationDragIndicator(.visible)
        .presentationBackground(Theme.paper)
    }

    private func choiceRow(_ title: String, _ detail: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(.body.weight(.semibold)).foregroundStyle(.primary)
            Text(detail).font(.subheadline).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20)
        .padding(.vertical, 16)
        .contentShape(Rectangle())
    }
}

/// 모든 탭 왼쪽 위: 설정 (웹·갤럭시와 같은 자리)
private struct SettingsButtonModifier: ViewModifier {
    @State private var show = false
    func body(content: Content) -> some View {
        content
            #if os(iOS)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("설정", systemImage: "gearshape") { show = true }
                }
            }
            .sheet(isPresented: $show) { SettingsView() }
            #endif
    }
}

extension View {
    func settingsButton() -> some View { modifier(SettingsButtonModifier()) }
}
