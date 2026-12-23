import Foundation
import CryptoKit
import CoreLocation
import Photos
import SwiftData
import ImageIO
import FilmScanCore

/// zip/파일 분석 결과 (저장 전 미리보기용)
struct ScanPreview: Sendable {
    let result: ScanImportResult
    let scanner: ScannerInfo?
    var frameCount: Int { result.primary.frames.count }
}

/// 저장할 때 필요한 롤 정보 스냅샷 (SwiftData 객체를 다른 스레드로 넘기지 않기 위해)
struct RollSnapshot: Sendable {
    let roll: Roll
    let camera: Camera?           // nil = 알 수 없음
    let lens: Lens?
    /// 중간에 바꿔 낀 렌즈 (시작 컷, 렌즈)
    var lensSteps: [LensStep] = []
    let film: FilmStock?
    let dateUnknown: Bool         // true면 원본 날짜를 그대로 둔다
    let albumTitle: String        // 롤마다 앨범일 때 이름
    let cameraAlbumTitle: String  // 카메라별 앨범일 때 이름
    let existingAlbumID: String?
    /// 필름 칸 번호 → 그 칸의 노출 기록
    var exposures: [Int: ExposureNote] = [:]
    /// 필름 칸 번호 → 상세 기록한 그 컷의 시간·장소·렌즈·카메라 ISO (있으면 촬영일·장소 기록보다 먼저)
    var shots: [Int: ShotInfo] = [:]

    struct ShotInfo: Sendable {
        let date: Date?
        let place: LocationSegment?
        let lens: Lens?
        let iso: Int?
    }

    /// 사진마다 날짜·장소: 촬영일·장소 기록으로 펼친 뒤, 상세 기록한 컷은 그 컷 값으로
    func frameTimeline(count: Int, offset: Int) -> [FrameInfo] {
        FrameTimeline.build(roll: roll, frameCount: count).map { info in
            guard let s = shots[info.frame - offset] else { return info }
            var place = s.place
            // 컷에 이름만 있으면 같은 이름 장소의 위치를 쓴다
            if let p = place, p.point == nil { place?.point = roll.locations.first { $0.name == p.name && $0.point != nil }?.point }
            return FrameInfo(frame: info.frame, date: s.date ?? info.date, timeZone: info.timeZone, location: place ?? info.location)
        }
    }

    /// 카메라를 옮겨 이어 찍은 롤: (시작 컷, 카메라). 비어 있으면 camera 하나
    var cameraSteps: [CameraStep] = []
    func camera(at frame: Int) -> Camera? {
        cameraSteps.sorted { $0.startFrame > $1.startFrame }.first { $0.startFrame <= frame }?.camera ?? camera
    }

    func lens(at frame: Int, offset: Int) -> Lens? { shots[frame - offset]?.lens ?? lens(at: frame) }
    func iso(at frame: Int, offset: Int) -> Int? { shots[frame - offset]?.iso ?? roll.shotISO }
}

struct CameraStep: Sendable {
    let startFrame: Int
    let camera: Camera
}

struct LensStep: Sendable {
    let startFrame: Int
    let lens: Lens
}

extension RollSnapshot {
    /// n번 컷의 렌즈
    func lens(at frame: Int) -> Lens? {
        lensSteps.sorted { $0.startFrame > $1.startFrame }.first { $0.startFrame <= frame }?.lens ?? lens
    }
}

struct ImportedFrame: Sendable {
    let index: Int
    let assetIdentifier: String
    let thumbnail: Data?
    let takenAt: Date?
    let locationName: String?
    let pixelWidth: Int?
    let pixelHeight: Int?
    let byteSize: Int64
    let format: String?
}

struct ImportOutcome: Sendable {
    let frames: [ImportedFrame]
    let albumIdentifier: String?
    let scannerName: String?
}

enum RollImporter {
    static func analyze(zipURL: URL, progress: (@Sendable (Int, Int) -> Void)? = nil) async throws -> ScanPreview {
        // 압축을 푼 폴더도 같은 길로
        if ScanFolder.isFolder(zipURL) { return try await analyze(files: ScanFolder.images(in: zipURL), progress: progress) }
        return try await Task.detached(priority: .userInitiated) {
            let result = try ScanImporter.importZip(at: zipURL, progress: progress)
            return ScanPreview(result: result, scanner: detectScanner(result))
        }.value
    }

    /// zip이 아닌 낱장 이미지 파일들 (zip이 섞여 있으면 zip을 우선)
    static func analyze(files: [URL], progress: (@Sendable (Int, Int) -> Void)? = nil) async throws -> ScanPreview {
        if let zip = files.first(where: { $0.pathExtension.lowercased() == "zip" }) {
            return try await analyze(zipURL: zip, progress: progress)
        }
        return try await Task.detached(priority: .userInitiated) {
            let result = try ScanImporter.importFiles(files, progress: progress)
            return ScanPreview(result: result, scanner: detectScanner(result))
        }.value
    }

    private static func detectScanner(_ result: ScanImportResult) -> ScannerInfo? {
        result.primary.frames.first.flatMap { ScannerDetector.detect(fileURL: $0.fileURL) }
    }

    /// 설정한 저장 방식에 맞는 앨범 (앨범 없이 저장이면 nil)
    static func targetAlbum(for snapshot: RollSnapshot) async throws -> PHAssetCollection? {
        switch AppSettings.albumMode {
        case .none:
            return nil
        case .single:
            return try await PhotoLibrary.album(titled: AlbumMode.singleAlbumTitle)
        case .perCamera:
            return try await PhotoLibrary.album(titled: snapshot.cameraAlbumTitle)
        case .perRoll:
            if let existing = PhotoLibrary.existingAlbum(id: snapshot.existingAlbumID) { return existing }
            return try await PhotoLibrary.album(titled: snapshot.albumTitle, fresh: true)
        }
    }

    /// 메타데이터를 기록하고 사진 앱에 순서대로 저장한다.
    /// reversed: 프리와인딩 롤. 마지막 파일을 1번 컷으로 거꾸로 저장한다
    static func save(preview: ScanPreview, using set: ScanSet? = nil, snapshot: RollSnapshot, reversed: Bool = false,
                     meterOffset: Int = 0, keepWorkingFiles: Bool = false,
                     progress: @escaping @Sendable (Int, Int) -> Void) async throws -> ImportOutcome {
        try await PhotoLibrary.requestAccess()
        let base = set ?? preview.result.primary
        let frames = (reversed ? base.reversedOrder() : base).frames
        let album = try await targetAlbum(for: snapshot)
        let timeline = snapshot.frameTimeline(count: frames.count, offset: meterOffset)
        let outDir = preview.result.workingDirectory.appendingPathComponent("out", isDirectory: true)
        try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
        let scannerName = snapshot.roll.scannerName ?? preview.scanner?.name

        var imported: [ImportedFrame] = []
        for (frame, info) in zip(frames, timeline) {
            try Task.checkCancellation()
            let date: Date? = snapshot.dateUnknown ? nil : info.date
            let meta = FrameMetadata(frame: frame.index, frameCount: frames.count, date: date, timeZone: info.timeZone,
                                     location: info.location, camera: snapshot.camera(at: frame.index - meterOffset), lens: snapshot.lens(at: frame.index, offset: meterOffset),
                                     film: snapshot.film, shotISO: snapshot.iso(at: frame.index, offset: meterOffset),
                                     labName: snapshot.roll.labName, scannerName: scannerName,
                                     rollID: snapshot.roll.id, exposure: snapshot.exposures[frame.index - meterOffset])
            let ext = frame.fileURL.pathExtension
            let out = outDir.appendingPathComponent(String(format: "%02d.%@", frame.index, ext))
            try MetadataWriter.write(source: frame.fileURL, destination: out, metadata: meta)

            let location = info.location?.point.map {
                CLLocation(coordinate: CLLocationCoordinate2D(latitude: $0.latitude, longitude: $0.longitude),
                           altitude: $0.altitude ?? 0, horizontalAccuracy: 50, verticalAccuracy: -1, timestamp: info.date)
            }
            let originalName = (frame.originalName as NSString).lastPathComponent
            let assetID = try await PhotoLibrary.add(fileURL: out, originalName: originalName, date: date,
                                                     location: location, to: album)
            let thumb = ImageThumbnail.make(url: out, maxPixel: 1200).flatMap { ImageEncoder.data($0, quality: 0.85) }
            let size = pixelSize(frame.fileURL)
            imported.append(ImportedFrame(index: frame.index, assetIdentifier: assetID, thumbnail: thumb,
                                          takenAt: date, locationName: info.location?.name,
                                          pixelWidth: size?.0, pixelHeight: size?.1, byteSize: Int64(frame.byteSize),
                                          format: ScanImporter.formatFamily(frame.originalName)))
            try? FileManager.default.removeItem(at: out)
            progress(frame.index, frames.count)
        }
        // 암실 효과가 스캔 파일을 보여 주는 동안은 남겨 두고, 부른 쪽이 discard로 지운다
        if !keepWorkingFiles { try? FileManager.default.removeItem(at: preview.result.workingDirectory) }
        return ImportOutcome(frames: imported, albumIdentifier: album?.localIdentifier, scannerName: scannerName)
    }

    /// 이미 사진 앱에 있는 사진들을 롤로 묶는다. 복사하지 않고, 아는 정보(날짜/위치)만 고친다.
    static func link(assetIDs: [String], snapshot: RollSnapshot,
                     progress: @escaping @Sendable (Int, Int) -> Void) async throws -> ImportOutcome {
        try await PhotoLibrary.requestAccess()
        let album = try await targetAlbum(for: snapshot)
        let timeline = snapshot.frameTimeline(count: assetIDs.count, offset: 0)
        var imported: [ImportedFrame] = []
        for (i, (id, info)) in zip(assetIDs, timeline).enumerated() {
            try Task.checkCancellation()
            let date: Date? = snapshot.dateUnknown ? nil : info.date
            let location = info.location?.point.map {
                CLLocation(coordinate: CLLocationCoordinate2D(latitude: $0.latitude, longitude: $0.longitude),
                           altitude: $0.altitude ?? 0, horizontalAccuracy: 50, verticalAccuracy: -1, timestamp: info.date)
            }
            let asset = try await PhotoLibrary.update(assetID: id, date: date, location: location, addTo: album)
            let thumb = await PhotoLibrary.image(assetID: id, maxPixel: 1200).flatMap { ImageEncoder.data($0, quality: 0.85) }
            imported.append(ImportedFrame(index: i + 1, assetIdentifier: id, thumbnail: thumb,
                                          takenAt: date ?? asset?.creationDate, locationName: info.location?.name,
                                          pixelWidth: asset?.pixelWidth, pixelHeight: asset?.pixelHeight, byteSize: 0,
                                          format: nil))
            progress(i + 1, assetIDs.count)
        }
        return ImportOutcome(frames: imported, albumIdentifier: album?.localIdentifier, scannerName: snapshot.roll.scannerName)
    }

    private static func pixelSize(_ url: URL) -> (Int, Int)? {
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
              let p = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
              let w = p[kCGImagePropertyPixelWidth] as? Int, let h = p[kCGImagePropertyPixelHeight] as? Int else { return nil }
        return (w, h)
    }

    static func discard(_ preview: ScanPreview) {
        try? FileManager.default.removeItem(at: preview.result.workingDirectory)
    }
}

extension RollItem {
    @MainActor
    func snapshot() -> RollSnapshot {
        let all = (try? modelContext?.fetch(FetchDescriptor<LensItem>())) ?? []
        let steps = lensChanges.compactMap { c in all.first { $0.id == c.lensID }.map { LensStep(startFrame: c.startFrame, lens: $0.core) } }
        let notes = Dictionary(meterShots.map { ($0.pos, $0.exposureNote) }, uniquingKeysWith: { _, last in last })
        // 상세 기록: 컷마다 시간·장소·렌즈·카메라 ISO
        let shotInfo = Dictionary(meterShots.map { s -> (Int, RollSnapshot.ShotInfo) in
            let place = s.place.map { name in
                LocationSegment(startFrame: s.pos, name: name, point: s.lat.flatMap { la in s.lon.map { GeoPoint(latitude: la, longitude: $0) } })
            }
            let lens = s.lensId.flatMap { id in all.first { $0.id.uuidString.caseInsensitiveCompare(id) == .orderedSame }?.core }
            return (s.pos, .init(date: s.at.flatMap(MeterShot.parseAt), place: place, lens: lens, iso: s.iso.map { Int($0) }))
        }, uniquingKeysWith: { _, last in last })
        var snap = RollSnapshot(roll: coreRoll(), camera: camera?.core, lens: lens?.core, lensSteps: steps, film: film, dateUnknown: dateUnknown,
                                albumTitle: albumTitle, cameraAlbumTitle: cameraName,
                                existingAlbumID: albumIdentifier, exposures: notes)
        snap.shots = shotInfo
        // 카메라를 옮겨 이어 찍었으면 컷마다 그때 카메라
        let changes = cameraChanges.sorted { $0.startFrame < $1.startFrame }
        if let first = changes.first {
            let cams = (try? modelContext?.fetch(FetchDescriptor<CameraItem>())) ?? []
            func core(_ id: UUID?, _ brand: String, _ model: String) -> Camera {
                cams.first { $0.id == id }?.core ?? Camera(brand: brand, model: model, format: format)
            }
            snap.cameraSteps = [CameraStep(startFrame: 1, camera: core(first.fromCameraID, first.fromBrand, first.fromModel))]
                + changes.map { CameraStep(startFrame: $0.startFrame, camera: core($0.cameraID, $0.brand, $0.model)) }
        }
        return snap
    }

    @MainActor
    func apply(_ outcome: ImportOutcome) {
        for old in frames ?? [] { modelContext?.delete(old) }
        frames = outcome.frames.map {
            let f = FrameItem(index: $0.index, assetIdentifier: $0.assetIdentifier, thumbnail: $0.thumbnail,
                              takenAt: $0.takenAt, locationName: $0.locationName)
            f.pixelWidth = $0.pixelWidth
            f.pixelHeight = $0.pixelHeight
            f.byteSize = $0.byteSize > 0 ? $0.byteSize : nil
            return f
        }
        // 대표 해상도: 가장 많은 컷이 가진 크기
        let sizes = Dictionary(grouping: outcome.frames.compactMap { f in f.pixelWidth.map { ($0, f.pixelHeight ?? 0) } }) { "\($0.0)x\($0.1)" }
        if let common = sizes.max(by: { $0.value.count < $1.value.count })?.value.first {
            scanPixelWidth = common.0
            scanPixelHeight = common.1
        }
        scanFormat = outcome.frames.first?.format
        let bytes = outcome.frames.reduce(0) { $0 + $1.byteSize }
        scanBytes = bytes > 0 ? bytes : nil
        frameCount = outcome.frames.count
        albumIdentifier = outcome.albumIdentifier
        scannerName = outcome.scannerName
        importedAt = Date()
        status = .imported
    }
}

extension RollImporter {
    /// 촬영일·장소를 고친 뒤: 사진 앱에 저장한 이 롤 사진의 날짜·위치를 새 기록으로 바꾼다.
    /// 사진을 새로 만들지 않고 같은 사진의 정보만 바꿔서, 앨범·즐겨찾기·편집은 그대로 남는다. 바꾼 장 수를 돌려준다.
    @MainActor
    static func refreshPhotoInfo(for roll: RollItem) async -> Int {
        let frames = (roll.frames ?? []).filter { $0.assetIdentifier != nil && $0.index >= 1 }
        guard !frames.isEmpty, (try? await PhotoLibrary.requestAccess()) != nil else { return 0 }
        let snapshot = roll.snapshot()
        let count = max(roll.frameCount ?? 0, frames.map(\.index).max() ?? 0)
        let timeline = snapshot.frameTimeline(count: count, offset: roll.meterOffset)
        var changed = 0
        for frame in frames.sorted(by: { $0.index < $1.index }) {
            guard frame.index <= timeline.count, let id = frame.assetIdentifier else { continue }
            let info = timeline[frame.index - 1]
            let date: Date? = snapshot.dateUnknown ? nil : info.date
            let location = info.location?.point.map {
                CLLocation(coordinate: CLLocationCoordinate2D(latitude: $0.latitude, longitude: $0.longitude),
                           altitude: $0.altitude ?? 0, horizontalAccuracy: 50, verticalAccuracy: -1, timestamp: info.date)
            }
            guard (try? await PhotoLibrary.update(assetID: id, date: date, location: location, addTo: nil)) != nil else { continue }
            if let date { frame.takenAt = date }
            frame.locationName = info.location?.name
            changed += 1
        }
        return changed
    }
}

extension RollImporter {
    /// 이 컷의 촬영 정보 (지금 롤 기록 기준: 카메라·렌즈·날짜·장소·노출)
    @MainActor
    static func metadata(for frame: FrameItem, roll: RollItem) -> FrameMetadata? {
        var timelines: [Int: [FrameInfo]] = [:]
        return metadata(index: frame.index, frameCount: roll.frameCount ?? 0, offset: roll.meterOffset, scanner: roll.scannerName,
                        snapshot: roll.snapshot(), timelines: &timelines)
    }

    /// 화면 기록 객체를 만지지 않는 계산 (어느 스레드에서나). timelines: 한 롤을 여러 컷 볼 때 한 번 펼친 날짜·장소를 다시 쓴다
    private static func metadata(index: Int, frameCount: Int, offset: Int, scanner: String?, snapshot: RollSnapshot,
                                 timelines: inout [Int: [FrameInfo]]) -> FrameMetadata? {
        let count = max(frameCount, index)
        let timeline = timelines[count] ?? snapshot.frameTimeline(count: count, offset: offset)
        timelines[count] = timeline
        guard index >= 1, index <= timeline.count else { return nil }
        let info = timeline[index - 1]
        return FrameMetadata(frame: index, frameCount: count, date: snapshot.dateUnknown ? nil : info.date, timeZone: info.timeZone,
                             location: info.location, camera: snapshot.camera(at: index - offset), lens: snapshot.lens(at: index, offset: offset),
                             film: snapshot.film, shotISO: snapshot.iso(at: index, offset: offset),
                             labName: snapshot.roll.labName, scannerName: scanner,
                             rollID: snapshot.roll.id, exposure: snapshot.exposures[index - offset])
    }

    /// 이미 가져온 롤의 컷 순서를 거꾸로 (프리와인딩인데 정순으로 가져온 경우 등).
    /// 앱 안 번호를 뒤집고, 사진 앱 사진도 새 번호의 날짜·정보로 순서대로 다시 넣는다
    @MainActor
    static func reverseOrder(of roll: RollItem) async -> (count: Int, removedOld: Bool) {
        let frames = roll.frames ?? []
        guard frames.count > 1 else { return (0, true) }
        let n = frames.map(\.index).max() ?? frames.count
        for f in frames { f.index = n + 1 - f.index }
        if let cover = roll.coverFrameIndex { roll.coverFrameIndex = n + 1 - cover }
        guard frames.contains(where: { $0.assetIdentifier != nil }) else { return (0, true) }
        return await rewritePhotos(for: roll)
    }

    /// 롤 카메라를 바꾼 뒤: 사진 앱 사진을 새 촬영 정보로 다시 넣는다.
    /// 사진 앱은 처음 넣은 원본의 카메라 정보를 보여 줘서(편집본에 써도 안 바뀜), 원본에 새 정보를 쓴 사진을 같은 앨범에 새로 넣고
    /// 예전 사진은 지운다 (사진 앱이 한 번 묻는다. 거절하면 예전 사진도 남는다). 날짜·위치·즐겨찾기·돌린 것은 이어 간다.
    /// 돌려준 값: (바꾼 장 수, 예전 사진을 지웠는지)
    @MainActor
    static func rewritePhotos(for roll: RollItem) async -> (count: Int, removedOld: Bool) {
        let frames = (roll.frames ?? []).filter { $0.assetIdentifier != nil }.sorted { $0.index < $1.index }
        guard !frames.isEmpty, (try? await PhotoLibrary.requestAccess()) != nil else { return (0, true) }
        let album = PhotoLibrary.existingAlbum(id: roll.albumIdentifier)
        var old: [String] = []
        var rotate: [(assetID: String, turns: Int, metadata: FrameMetadata?)] = []
        var replaced: [(FrameItem, String)] = []
        for frame in frames {
            guard let oldID = frame.assetIdentifier, let meta = metadata(for: frame, roll: roll),
                  let orig = await PhotoLibrary.originalFile(assetID: oldID) else { continue }
            defer { try? FileManager.default.removeItem(at: orig.url.deletingLastPathComponent()) }
            let out = orig.url.deletingLastPathComponent().appendingPathComponent("new-" + orig.url.lastPathComponent)
            guard (try? MetadataWriter.write(source: orig.url, destination: out, metadata: meta)) != nil else { continue }
            let location = meta.location?.point.map {
                CLLocation(coordinate: CLLocationCoordinate2D(latitude: $0.latitude, longitude: $0.longitude),
                           altitude: $0.altitude ?? 0, horizontalAccuracy: 50, verticalAccuracy: -1, timestamp: meta.date ?? Date())
            }
            guard let newID = try? await PhotoLibrary.add(fileURL: out, originalName: orig.name, date: meta.date, location: location, to: album),
                  !newID.isEmpty else { continue }
            if orig.favorite { await PhotoLibrary.setFavorite(assetID: newID, true) }
            if frame.turns != 0 { rotate.append((assetID: newID, turns: frame.turns, metadata: meta)) }
            old.append(oldID)
            replaced.append((frame, newID))
        }
        for (frame, newID) in replaced { frame.assetIdentifier = newID; frame.photoRotation = 0 }
        if !rotate.isEmpty {
            let done = Set(await PhotoLibrary.setRotation(rotate))
            for (frame, newID) in replaced where done.contains(newID) { frame.photoRotation = frame.turns }
        }
        let removed = await PhotoLibrary.delete(assetIDs: old)
        return (replaced.count, removed)
    }

    /// 사진에 쓰는 롤 정보의 짧은 지문 (컷 번호: 지문). 바뀌면 드라이브 사진을 다시 올린다.
    /// 롤 기록은 한 번만 읽고 계산은 화면 스레드 밖에서 한다 (컷마다 하면 스크롤이 끊긴다)
    @MainActor
    static func infoStamps(frames: [FrameItem], roll: RollItem) async -> [Int: String] {
        let snapshot = roll.snapshot()
        let shots = frames.map { (index: $0.index, turns: $0.turns) }
        let frameCount = roll.frameCount ?? 0, offset = roll.meterOffset, scanner = roll.scannerName
        return await Task.detached(priority: .utility) {
            var timelines: [Int: [FrameInfo]] = [:], out: [Int: String] = [:]
            for s in shots {
                guard let meta = metadata(index: s.index, frameCount: frameCount, offset: offset, scanner: scanner,
                                          snapshot: snapshot, timelines: &timelines) else { out[s.index] = "0"; continue }
                let text = String(describing: meta) + "|\(s.turns)"
                out[s.index] = String(SHA256.hash(data: Data(text.utf8)).prefix(6).map { String(format: "%02x", $0) }.joined())
            }
            return out
        }.value
    }

    /// 사진 파일 속 날짜·위치·카메라 정보를 지금 롤 기록으로 다시 쓴 사본 (드라이브에 올릴 때). 못 쓰면 nil
    @MainActor
    static func withCurrentInfo(_ data: Data, frame: FrameItem, roll: RollItem) async -> Data? {
        guard let meta = metadata(for: frame, roll: roll) else { return nil }
        return await Task.detached(priority: .utility) { rewritten(data, meta) }.value
    }

    private static func rewritten(_ data: Data, _ meta: FrameMetadata) -> Data? {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("drive-\(UUID().uuidString)", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let src = dir.appendingPathComponent("in.jpg"), out = dir.appendingPathComponent("out.jpg")
        guard (try? data.write(to: src)) != nil, (try? MetadataWriter.write(source: src, destination: out, metadata: meta)) != nil else { return nil }
        return try? Data(contentsOf: out)
    }
}
