import SwiftUI
import SwiftData
import FilmScanCore

/// 목록 사진을 스크롤이 끊기지 않게 읽는다.
/// 파일 읽기와 줄이기는 화면 스레드 밖에서 하나씩 하고, 한 번 줄인 사진은 기억해 두었다가 바로 보여 준다.
enum ThumbCache {
    nonisolated(unsafe) private static let cache: NSCache<NSString, CGImage> = {
        let c = NSCache<NSString, CGImage>()
        c.totalCostLimit = 96 * 1024 * 1024   // 넘치거나 메모리가 모자라면 스스로 비운다
        return c
    }()

    static func get(_ key: String) -> CGImage? { cache.object(forKey: key as NSString) }
    static func set(_ image: CGImage, _ key: String) {
        cache.setObject(image, forKey: key as NSString, cost: image.bytesPerRow * image.height)
    }

    /// 사진 데이터의 열쇠: 전체를 훑지 않고 크기와 앞·가운데·끝 조금만 본다
    static func key(_ data: Data, maxPixel: Int) -> String {
        var h = Hasher()
        h.combine(data.prefix(512)); h.combine(data.suffix(512))
        let mid = data.startIndex + data.count / 2
        h.combine(data[mid..<min(mid + 512, data.endIndex)])
        return "d\(data.count)|\(h.finalize())|\(maxPixel)"
    }

    static func image(data: Data, maxPixel: Int) async -> CGImage? {
        let k = key(data, maxPixel: maxPixel)
        if let hit = get(k) { return hit }
        let image = await Task.detached(priority: .userInitiated) { ImageThumbnail.make(data: data, maxPixel: maxPixel) }.value
        if let image { set(image, k) }
        return image
    }
}

/// 롤 대표 사진. 한 번에 하나씩 읽어서 스크롤 중에 폰이 한꺼번에 바빠지지 않게 한다
actor CoverLoader {
    static let shared = CoverLoader()

    /// 화면이 쓰는 저장소 창구와 따로 열어 읽는다 (화면의 기록 객체를 다른 스레드에서 만지면 앱이 꺼진다)
    func load(_ id: PersistentIdentifier, container: ModelContainer, turns: Int, maxPixel: Int, key: String) -> CGImage? {
        if let hit = ThumbCache.get(key) { return hit }
        guard !Task.isCancelled else { return nil }   // 벌써 지나간 카드
        return autoreleasepool {
            let context = ModelContext(container)
            var find = FetchDescriptor<FrameItem>(predicate: #Predicate { $0.persistentModelID == id })
            find.fetchLimit = 1
            guard let data = (try? context.fetch(find))?.first?.thumbnail,
                  let image = ImageThumbnail.make(data: data, maxPixel: maxPixel)?.rotated(quarterTurns: turns) else { return nil }
            ThumbCache.set(image, key)
            return image
        }
    }
}

/// 앱을 켠 뒤 롤마다 컷 기록을 한 번에 읽어 둔다.
/// 안 읽어 두면 카드가 처음 나타날 때 컷을 하나씩(한 롤에 36번) 읽느라 스크롤이 멈칫한다
enum FrameWarmer {
    @MainActor
    static func run(_ context: ModelContext) async {
        let rolls = (try? context.fetch(FetchDescriptor<RollItem>(sortBy: [SortDescriptor(\.loadedAt, order: .reverse)]))) ?? []
        for roll in rolls {
            guard !Task.isCancelled else { return }
            guard roll.modelContext != nil, roll.deletedAt == nil else { continue }
            let id = roll.id
            let frames = (try? context.fetch(FetchDescriptor<FrameItem>(predicate: #Predicate { $0.roll?.id == id }))) ?? []
            withExtendedLifetime(frames) { _ = roll.coverFrame }
            try? await Task.sleep(for: .milliseconds(4))
        }
    }
}

/// 목록에서 롤 대표 사진이 들어갈 자리. 사진이 없는 롤이면 필름 상자 그림
struct RollCoverImage: View {
    let roll: RollItem
    let maxPixel: Int
    @State private var loaded: (key: String, image: CGImage)?

    var body: some View {
        let frame = roll.coverFrame
        let key = frame.map { roll.coverCacheKey($0, maxPixel: maxPixel) }
        // 이미 줄여 둔 사진이면 첫 프레임부터 바로 보인다
        let image = key.flatMap { k in ThumbCache.get(k) ?? (loaded?.key == k ? loaded?.image : nil) }
        ZStack {
            // 상자 그림 뒤에는 어두운 바탕을 깔지 않는다 (흰 상자의 둥근 모서리에 비친다)
            if image != nil || (frame != nil && loaded?.key != "none") { Theme.filmBase }
            if let image {
                Color.clear.overlay { Image(cgImage: image).resizable().scaledToFill() }.clipped()
            } else if frame == nil || loaded?.key == "none" {
                FilmCanisterView(stock: roll.film, format: roll.format, fill: true)
            }
        }
        .task(id: key) {
            guard let key else { return }
            if image == nil {
                if let made = await roll.coverImage(maxPixel: maxPixel) { loaded = (key, made) }
                else if !Task.isCancelled, let blank = Self.blank { loaded = ("none", blank) }   // 사진 파일이 없는 컷
            } else if loaded?.key != key, let image {
                loaded = (key, image)   // 보이는 동안 기억 공간이 비워져도 사라지지 않게
            }
        }
    }

    private static let blank: CGImage? = CGContext(data: nil, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 0,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)?.makeImage()
}

extension RollItem {
    /// 대표 사진이 바뀌거나 돌리면 달라진다
    func coverCacheKey(_ frame: FrameItem, maxPixel: Int) -> String {
        "r\(id)|\(frame.persistentModelID.hashValue)|\(frame.index)|\(frame.turns)|\(frameCount ?? 0)|\(importedAt?.timeIntervalSince1970 ?? 0)|\(maxPixel)"
    }

    /// 대표 사진 작은 이미지. 돌려 둔 사진이면 돌린 방향 그대로 (가로 원본을 세로로 세운 경우 등)
    /// 롤 기록은 화면(메인)에서만 읽고, 사진 파일은 CoverLoader가 따로 읽는다
    @MainActor
    func coverImage(maxPixel: Int) async -> CGImage? {
        guard let frame = coverFrame else { return nil }
        let key = coverCacheKey(frame, maxPixel: maxPixel), turns = frame.turns
        if let hit = ThumbCache.get(key) { return hit }
        if let container = modelContext?.container,
           let image = await CoverLoader.shared.load(frame.persistentModelID, container: container, turns: turns, maxPixel: maxPixel, key: key) { return image }
        // 방금 만들어 아직 저장되지 않은 컷
        guard !Task.isCancelled, !frame.isDeleted, frame.modelContext != nil, let data = frame.thumbnail else { return nil }
        let image = await Task.detached { ImageThumbnail.make(data: data, maxPixel: maxPixel)?.rotated(quarterTurns: turns) }.value
        if let image { ThumbCache.set(image, key) }
        return image
    }
}
