import Foundation
import SwiftData
import UIKit

/// 개발자 모드 '샘플 기록' 채우기 (웹·갤럭시 sampleSeed와 같은 내용).
/// Resources/sample.json(웹 core/sampleData.ts로 만든 웹 백업 형식)을 WebFormat.merge로 넣고,
/// 날짜는 오늘 기준으로 옮긴다. 사진은 컷 번호만 크게 적힌 주황 그림으로 (사진 앱에는 저장하지 않는다)
enum SampleSeed {
    private static let dateKeys: Set<String> = ["loadedAt", "finishedAt", "droppedAt", "importedAt", "createdAt", "purchasedAt",
                                               "expiresAt", "startedAt", "batteryAt", "startAt"]
    @MainActor private static var running = false

    @MainActor
    static func fillIfEmpty(_ context: ModelContext) async {
        guard Store.isSample, !running, ((try? context.fetchCount(FetchDescriptor<RollItem>())) ?? 0) == 0,
              let url = Bundle.main.url(forResource: "sample", withExtension: "json"),
              let raw = try? Data(contentsOf: url),
              let file = try? JSONSerialization.jsonObject(with: raw) as? [String: Any] else { return }
        running = true
        defer { running = false }
        let now = Date().timeIntervalSince1970 * 1000
        let generated = file["generatedAt"] as? Double ?? now
        // 날짜는 하루 단위로 옮긴다 (시각은 그대로)
        let delta = ((now - generated) / 864e5).rounded(.down) * 864e5
        guard var shifted = shift(file, delta) as? [String: Any] else { return }
        let photos = shifted.removeValue(forKey: "samplePhotos") as? [[String: Any]] ?? []
        guard let data = try? JSONSerialization.data(withJSONObject: shifted),
              (try? WebFormat.merge(data, into: context)) != nil else { return }
        let rolls = (try? context.fetch(FetchDescriptor<RollItem>())) ?? []
        for p in photos {
            guard let rid = p["rollId"] as? String, let count = p["count"] as? Int, let format = p["format"] as? String,
                  let roll = rolls.first(where: { $0.id.uuidString.caseInsensitiveCompare(rid) == .orderedSame }) else { continue }
            let start = (p["startAt"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) }
            let place = p["place"] as? String
            for i in 1...max(1, count) {
                guard Store.isSample, let (jpeg, w, h) = card(i, format: format) else { return }
                let frame = FrameItem(index: i, assetIdentifier: nil, thumbnail: jpeg,
                                      takenAt: start?.addingTimeInterval(Double(i - 1) * 900), locationName: place)
                frame.pixelWidth = w; frame.pixelHeight = h; frame.byteSize = Int64(jpeg.count)
                frame.roll = roll
                context.insert(frame)
                if i % 12 == 0 { try? context.save(); await Task.yield() }
            }
        }
        try? context.save()
    }

    /// 샘플 기록을 처음 상태로: 샘플 저장소를 비우고 다시 채운다
    @MainActor
    static func reset(_ context: ModelContext) async {
        guard Store.isSample else { return }
        try? context.delete(model: FrameItem.self)
        try? context.delete(model: RollItem.self)
        try? context.delete(model: ProjectItem.self)
        try? context.delete(model: FilmLotItem.self)
        try? context.delete(model: FilterItem.self)
        try? context.delete(model: LensItem.self)
        try? context.delete(model: CameraItem.self)
        try? context.delete(model: CustomFilmItem.self)
        try? context.save()
        await fillIfEmpty(context)
    }

    /// 날짜 칸(ms)과 컷 기록 시각(at, ISO 글자)을 delta만큼 옮긴다
    private static func shift(_ v: Any, _ delta: Double) -> Any {
        if let d = v as? [String: Any] {
            var out: [String: Any] = [:]
            for (k, x) in d {
                if dateKeys.contains(k), let n = x as? Double { out[k] = n + delta }
                else if k == "at", let s = x as? String, let t = iso.date(from: s) { out[k] = iso.string(from: t.addingTimeInterval(delta / 1000)) }
                else { out[k] = shift(x, delta) }
            }
            return out
        }
        if let a = v as? [Any] { return a.map { shift($0, delta) } }
        return v
    }

    private static let iso: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    /// 샘플 사진 한 장: 어두운 바탕에 컷 번호만 크게, 주황색 (웹 core/sampleCard와 같음)
    static func card(_ n: Int, format: String) -> (Data, Int, Int)? {
        let ratios: [String: Double] = ["135": 1.5, "135-half": 0.75, "120-645": 0.75, "120-66": 1, "120-67": 7.0 / 6, "120-69": 1.5]
        let ratio = ratios[format] ?? 1.5
        let w = ratio >= 1 ? 1200.0 : (1200 * ratio).rounded()
        let h = ratio >= 1 ? (1200 / ratio).rounded() : 1200.0
        let rf = UIGraphicsImageRendererFormat()
        rf.scale = 1
        let image = UIGraphicsImageRenderer(size: CGSize(width: w, height: h), format: rf).image { ctx in
            UIColor(red: 0x1C / 255, green: 0x1C / 255, blue: 0x1E / 255, alpha: 1).setFill()
            ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
            let text = "\(n)" as NSString
            var size = min(w, h) * 0.7
            var attrs: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: size, weight: .heavy),
                                                       .foregroundColor: UIColor(red: 1, green: 0x8A / 255, blue: 0, alpha: 1)]
            let width = text.size(withAttributes: attrs).width
            if width > w * 0.86 {
                size *= (w * 0.86) / width
                attrs[.font] = UIFont.systemFont(ofSize: size, weight: .heavy)
            }
            let box = text.size(withAttributes: attrs)
            text.draw(at: CGPoint(x: (w - box.width) / 2, y: (h - box.height) / 2), withAttributes: attrs)
        }
        guard let data = image.jpegData(compressionQuality: 0.85) else { return nil }
        return (data, Int(w), Int(h))
    }
}
