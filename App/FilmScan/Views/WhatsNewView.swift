import SwiftUI

/// 새로워진 점. 글은 web/src/core/releaseNotes.json 하나에만 쓰고 sync-galaxy-core.mjs가 여기(Resources)로 복사한다 (웹 core/releaseNotes.ts와 같은 규칙)
struct ReleaseNote: Identifiable {
    let id: String
    let version: String?
    let items: [String]
    var title: String { [version, id.prefix(10).replacingOccurrences(of: "-", with: ".")].compactMap(\.self).joined(separator: " · ") }

    static let all: [ReleaseNote] = {
        struct Raw: Decodable {
            struct Item: Decodable { let text: String; let on: [String]? }
            let id: String
            let version: String?
            let items: [Item]
        }
        guard let url = Bundle.main.url(forResource: "release-notes", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let raw = try? JSONDecoder().decode([Raw].self, from: data) else { return [] }
        return raw.map { n in
            ReleaseNote(id: n.id, version: n.version, items: n.items.filter { $0.on?.contains("ios") ?? true }.map(\.text))
        }.filter { !$0.items.isEmpty }
    }()

    /// 업데이트 뒤 처음 열었을 때 보여 줄 것. 본 적이 없으면: 쓰던 사람은 최신 하나, 처음 쓰는 사람은 없음
    static func unseen(since seen: String, hasRecords: Bool) -> [ReleaseNote] {
        guard !seen.isEmpty else { return hasRecords ? Array(all.prefix(1)) : [] }
        return all.filter { $0.id > seen }
    }
}

struct WhatsNewView: View {
    var notes = ReleaseNote.all

    var body: some View {
        Form {
            ForEach(notes) { note in
                Section(note.title) {
                    ForEach(note.items, id: \.self) { Text($0) }
                }
            }
        }
        .filmForm()
        .navigationTitle("새로워진 점")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
    }
}

/// 업데이트 뒤 처음 열 때 한 번 뜨는 창
struct WhatsNewSheet: View {
    let notes: [ReleaseNote]
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            WhatsNewView(notes: notes)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) { Button("확인") { dismiss() } }
                }
        }
        .tint(Theme.safelight)
    }
}
