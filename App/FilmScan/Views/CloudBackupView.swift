import SwiftUI
import SwiftData
import UniformTypeIdentifiers

/// 클라우드 백업: 어느 클라우드에 둘지 고르고, 연결 상태와 연결 확인
struct CloudBackupView: View {
    @Environment(\.modelContext) private var context
    @State private var picking = false
    @State private var pendingCloud: String?
    @State private var message: (text: String, ok: Bool)?
    @State private var photoProgress: (done: Int, total: Int, step: String)?
    @State private var driveMessage: (text: String, ok: Bool)?
    @State private var pendingUploads = 0
    @State private var revision = 0
    @State private var confirmDisconnect = false
    @State private var confirmRestore = false

    private let clouds: [(name: String, symbol: String, help: String)] = [
        ("구글 드라이브", "externaldrive.connected.to.line.below", "구글 드라이브 앱을 설치하고 로그인해 두세요. 고르는 창의 위치 목록에 Google Drive가 없으면 ⋯ 를 눌러 켜면 돼요."),
        ("iCloud Drive", "icloud", "iPhone 설정 > 내 이름 > iCloud에서 iCloud Drive가 켜져 있어야 해요."),
        ("OneDrive", "cloud", "OneDrive 앱을 설치하고 로그인해 두세요."),
        ("Dropbox", "shippingbox", "Dropbox 앱을 설치하고 로그인해 두세요."),
        ("다른 위치", "folder", "파일 앱에 보이는 어느 폴더든 고를 수 있어요."),
    ]

    private func driveRun(_ ok: String?, _ work: @escaping () async throws -> Void) {
        Task {
            do {
                try await work()
                if let ok { driveMessage = (ok, true) }
            } catch {
                driveMessage = (error.localizedDescription, false)
            }
            revision += 1
        }
    }

    var body: some View {
        let _ = revision
        let connected = AutoBackup.folderName != nil
        Form {
            Section {
                if GoogleAuth.isConnected {
                    LabeledContent("연결됨", value: GoogleAuth.account ?? "구글 드라이브")
                    if GoogleAuth.missingScope {
                        Label(GoogleAuth.scopeMessage, systemImage: "exclamationmark.triangle.fill")
                            .font(.footnote).foregroundStyle(.orange)
                    }
                    if let last = DriveSync.lastSync {
                        LabeledContent("마지막으로 맞춤", value: last.formatted(date: .abbreviated, time: .shortened))
                    }
                    // 기기끼리 같은 파일을 쓰는지 비교하는 표시 (웹 클라우드 백업 화면과 같음)
                    if let file = UserDefaults.standard.string(forKey: "filmscan.driveFileId") {
                        LabeledContent("기록 파일", value: "…\(file.suffix(6)) · 폴더 …\((UserDefaults.standard.string(forKey: "filmscan.driveRoot") ?? "").suffix(6))")
                    }
                    if let c = DrivePhotos.counts {
                        LabeledContent("드라이브의 스캔 사진", value: c.onDrive == c.total ? "\(c.total)장 모두" : "\(c.onDrive) / \(c.total)장")
                    }
                    if let c = DrivePhotos.counts, c.onDrive < c.total, pendingUploads == 0, photoProgress == nil {
                        let reasons = DrivePhotos.missingReasons
                        VStack(alignment: .leading, spacing: 3) {
                            Text("빠진 \(c.total - c.onDrive)장").font(.subheadline.weight(.semibold))
                            ForEach(reasons, id: \.self) { Text($0).font(.caption).foregroundStyle(.secondary) }
                            if reasons.isEmpty { Text("다시 확인하면 남은 사진을 올려요.").font(.caption).foregroundStyle(.secondary) }
                        }
                    }
                    if pendingUploads > 0 {
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("올리는 중 · \(pendingUploads)장 남음").monospacedDigit()
                        }
                    }
                    if let m = driveMessage {
                        Label(m.text, systemImage: m.ok ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
                            .font(.footnote)
                            .foregroundStyle(m.ok ? .green : .orange)
                    }
                    if let p = photoProgress {
                        HStack(spacing: 10) {
                            ProgressView()
                            VStack(alignment: .leading, spacing: 2) {
                                Text(p.total > 0 ? "사진 확인 중 \(p.done) / \(p.total)장" : "드라이브 확인 중…").monospacedDigit()
                                if !p.step.isEmpty { Text(p.step).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                            }
                        }
                    } else {
                        Button("사진 다시 확인하고 올리기", systemImage: "arrow.triangle.2.circlepath") {
                            photoProgress = (0, 0, "")
                            driveMessage = nil
                            Task {
                                // 보고 있는 동안은 화면을 켜 둔다
                                #if os(iOS)
                                UIApplication.shared.isIdleTimerDisabled = true
                                defer { UIApplication.shared.isIdleTimerDisabled = false }
                                #endif
                                // 다른 앱으로 넘어가도 이어서 올린다
                                BackgroundUpload.begin()
                                // 기록도 지금 앱과 똑같이 맞춘다
                                var pushError: String?
                                do { try await DriveSync.push(context) } catch { pushError = "기록을 올리지 못했어요. \(error.localizedDescription)" }
                                let photoError = await DrivePhotos.sync(context) { done, total, step in
                                    photoProgress = (done, total, step.isEmpty ? (photoProgress?.step ?? "") : step)
                                }
                                let error = [pushError, photoError].compactMap { $0 }.first
                                BackgroundUpload.end()
                                photoProgress = nil
                                if let error {
                                    driveMessage = (error, false)
                                } else if let c = DrivePhotos.counts {
                                    let queued = DrivePhotos.lastQueued
                                    driveMessage = c.onDrive == c.total
                                        ? ("스캔 사진 \(c.total)장이 모두 드라이브에 있어요.", true)
                                        : queued > 0
                                        ? ("\(queued)장을 올리고 있어요. 다른 앱으로 가거나 앱을 닫아도 계속 올라가요.", true)
                                        : ("드라이브에 \(c.onDrive) / \(c.total)장 있어요. 사진 앱에서 지워진 사진은 올릴 수 없어요.", false)
                                }
                                pendingUploads = await DriveUploader.shared.pendingCount()
                                revision += 1
                            }
                        }
                    }
                    Button("드라이브에서 장비·기록 복구 (최신 파일)", systemImage: "arrow.down.doc") {
                        driveRun(nil) {
                            if let c = try await DriveSync.pull(context, force: true) {
                                driveMessage = ("카메라 \(c.cameras)대, 롤 \(c.rolls)개를 맞췄어요.", true)
                            } else { driveMessage = ("드라이브에 백업 파일이 아직 없어요.", false) }
                        }
                    }
                    Button("드라이브에서 백업 폴더 열기", systemImage: "folder") {
                        #if os(iOS)
                        UIApplication.shared.open(DriveClient.folderURL)
                        #endif
                    }
                    Button("연결 끊기", role: .destructive) { GoogleAuth.signOut(); DrivePhotos.forget(); revision += 1 }
                } else {
                    Button("구글 드라이브 연결", systemImage: "person.crop.circle.badge.checkmark") {
                        driveRun("구글 드라이브에 연결했어요. 웹·갤럭시와 같은 기록을 써요.") {
                            try await GoogleAuth.signIn()
                            _ = try await DriveSync.pull(context, force: true)
                            try await DriveSync.push(context, force: true)
                            await DrivePhotos.sync(context)
                        }
                    }
                }
            } header: {
                Text("구글 드라이브 (웹·갤럭시와 함께)")
            } footer: {
                Text("드라이브의 '필름함' 폴더에 장비·필름·롤 기록과 스캔 사진을 올려요. 바뀌면 바로 올리고, 앱을 보는 동안 웹앱·갤럭시에서 고친 기록을 받아 와요. 장비 기록은 파일 하나에 덮어써서 여러 번 불러와도 늘어나지 않아요.")
            }

            Section {
                HStack(spacing: 12) {
                    Image(systemName: connected ? "checkmark.icloud.fill" : "icloud.slash")
                        .font(.title2)
                        .foregroundStyle(connected ? Theme.safelight : .secondary)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(connected ? "연결됨 · \(AutoBackup.cloudName ?? "폴더")" : "폴더 연결 안 됨").font(.headline)
                        if let folder = AutoBackup.folderName { Text("폴더: \(folder)").font(.caption).foregroundStyle(.secondary) }
                        if let last = AutoBackup.lastBackup {
                            Text("마지막 백업 \(last.formatted(date: .abbreviated, time: .shortened))").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
                .padding(.vertical, 4)
                if AutoBackup.isLocalOnly {
                    Label("이 iPhone 안 폴더예요. 클라우드로 올라가지 않아요.", systemImage: "exclamationmark.triangle")
                        .font(.footnote).foregroundStyle(.orange)
                }
                if let message {
                    Label(message.text, systemImage: message.ok ? "checkmark.circle.fill" : "xmark.octagon.fill")
                        .font(.footnote)
                        .foregroundStyle(message.ok ? .green : .red)
                }
                if connected {
                    Button("연결 확인", systemImage: "checkmark.shield") {
                        if let failure = AutoBackup.verify() {
                            message = (failure, false)
                        } else {
                            message = ("\(AutoBackup.cloudName ?? "폴더")에 저장하고 다시 읽었어요. 연결돼 있어요.", true)
                        }
                        revision += 1
                    }
                    #if os(iOS)
                    if let open = AutoBackup.folderOpenURL {
                        Button("백업 폴더 열기", systemImage: "folder") { UIApplication.shared.open(open) }
                    }
                    #endif
                    Button("클라우드 백업에서 복구", systemImage: "arrow.down.doc") { confirmRestore = true }
                }
            } header: {
                Text(GoogleAuth.isConnected ? "파일 앱 폴더 (더 두고 싶을 때)" : "파일 앱 폴더")
            } footer: {
                Text("기록이 바뀌면 '\(DataBackup.fileName)' 하나에 덮어써요. 스캔 사진은 빠져요.")
            }

            Section {
                ForEach(clouds, id: \.name) { cloud in
                    Button {
                        pendingCloud = cloud.name
                        picking = true
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: cloud.symbol).frame(width: 26).foregroundStyle(Theme.safelight)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(cloud.name).foregroundStyle(.primary)
                                Text(cloud.help).font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                            if (connected && AutoBackup.cloudName == cloud.name) || (cloud.name == "구글 드라이브" && GoogleAuth.isConnected) {
                                Label("연결됨", systemImage: "checkmark.circle.fill")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(Theme.safelight)
                            }
                        }
                    }
                }
            } header: {
                Text(connected ? "다른 클라우드로 바꾸기" : "연결할 클라우드")
            } footer: {
                Text("누르면 파일 앱 창이 열려요. 그 클라우드 안에서 백업을 둘 폴더를 고르고 '열기'를 누르세요.")
            }

            Section {
                #if os(iOS)
                Button("설정 앱에서 필름함 권한 보기", systemImage: "gear") {
                    if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                }
                #endif
                if connected {
                    Button("연결 끊기", role: .destructive) { confirmDisconnect = true }
                }
            } footer: {
                Text("폴더 연결은 따로 권한을 받지 않아요. 저장이 안 되면 폴더를 다시 고르거나, 설정 > 필름함에서 권한을 확인해 주세요.")
            }
        }
        .navigationTitle("클라우드 백업")
        // 백그라운드로 올라가는 사진: 남은 장 수를 보여 준다
        .task {
            while !Task.isCancelled {
                let n = await DriveUploader.shared.pendingCount()
                if n != pendingUploads { pendingUploads = n; revision += 1 }
                try? await Task.sleep(for: .seconds(2))
            }
        }
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .fileImporter(isPresented: $picking, allowedContentTypes: [.folder]) { result in
            guard case .success(let url) = result else { return }
            AutoBackup.setFolder(url)
            AutoBackup.cloudName = pendingCloud
            if let failure = AutoBackup.verify() {
                message = (failure, false)
            } else {
                do {
                    try AutoBackup.run(context, force: true)
                    message = ("\(AutoBackup.cloudName ?? url.lastPathComponent)에 연결하고 첫 백업을 올렸어요.", true)
                } catch {
                    message = ("연결했지만 백업을 올리지 못했어요.", false)
                }
            }
            revision += 1
        }
        .confirmationDialog("클라우드의 '\(DataBackup.fileName)'로 기록을 되살릴까요? 지금 있는 기록은 지우지 않고 합쳐요.", isPresented: $confirmRestore, titleVisibility: .visible) {
            Button("복구") {
                do {
                    let c = try AutoBackup.restoreFromFolder(context)
                    message = ("카메라 \(c.cameras)대, 롤 \(c.rolls)개를 되살렸어요. 사진은 '사진으로 롤 복구'로 붙여 주세요.", true)
                } catch {
                    message = ("클라우드에서 백업 파일을 읽지 못했어요. 연결 확인을 눌러 보세요.", false)
                }
                revision += 1
            }
        }
        .confirmationDialog("클라우드 연결을 끊을까요? 이미 올린 백업 파일은 그대로 남아요.", isPresented: $confirmDisconnect, titleVisibility: .visible) {
            Button("연결 끊기", role: .destructive) {
                AutoBackup.clearFolder()
                message = nil
                revision += 1
            }
        }
    }
}

/// 설정·백업 화면에 보이는 클라우드 연결 상태 (구글 계정 연결과 파일 앱 폴더 중 하나라도)
enum CloudStatus {
    static var text: String {
        if GoogleAuth.isConnected { return "연결됨 · 구글 드라이브" }
        if AutoBackup.folderName != nil { return "연결됨 · \(AutoBackup.cloudName ?? "폴더")" }
        return "연결 안 됨"
    }
}
