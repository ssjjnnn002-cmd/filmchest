import SwiftUI
import SwiftData
import FilmScanCore

enum LabMemory {
    private static let hiddenKey = "filmscan.hiddenLabs"

    static func remember(_ raw: String) {
        let name = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty, name != SelfDev.name else { return }
        let hidden = hiddenNames().filter { $0.caseInsensitiveCompare(name) != .orderedSame }
        UserDefaults.standard.set(hidden, forKey: hiddenKey)
    }

    static func forget(_ raw: String) {
        let name = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        var hidden = hiddenNames().filter { $0.caseInsensitiveCompare(name) != .orderedSame }
        hidden.insert(name, at: 0)
        UserDefaults.standard.set(Array(hidden.prefix(40)), forKey: hiddenKey)
    }

    static func isHidden(_ name: String) -> Bool {
        hiddenNames().contains { $0.caseInsensitiveCompare(name) == .orderedSame }
    }

    private static func hiddenNames() -> [String] {
        UserDefaults.standard.stringArray(forKey: hiddenKey) ?? []
    }
}

/// 현상소에 맡겼는지 직접 현상했는지 고른다. 현상소는 직접 적거나 예전에 적은 곳을 고른다.
struct LabField: View {
    @Binding var lab: String
    @Query private var rolls: [RollItem]
    @State private var revision = 0
    /// 자가현상으로 바꿨다 돌아오면 적던 현상소 이름을 되살린다
    @State private var typed = ""
    private var isSelf: Bool { lab == SelfDev.name }

    private var labs: [String] {
        _ = revision
        return Dictionary(grouping: rolls.filter { $0.deletedAt == nil }.compactMap { $0.labName?.nilIfBlank }.filter { $0 != SelfDev.name && !LabMemory.isHidden($0) }, by: { $0 })
            .sorted { $0.value.count > $1.value.count }
            .map(\.key)
    }

    var body: some View {
        Picker("현상 방법", selection: Binding(get: { isSelf }, set: { on in
            guard on != isSelf else { return }
            if on { typed = lab; lab = SelfDev.name } else { lab = typed }
        })) {
            Text("현상소").tag(false)
            Text(SelfDev.name).tag(true)
        }
        .pickerStyle(.segmented)
        .labelsHidden()
        if !isSelf { LabeledField("현상소", text: $lab) }
        if !isSelf, !labs.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                // 추천 칩을 스치면 키보드가 내려가지 않게
                HStack {
                    ForEach(labs, id: \.self) { name in
                        HStack(spacing: 2) {
                            Button(name) { lab = name }
                            Button {
                                LabMemory.forget(name)
                                revision += 1
                            } label: {
                                Image(systemName: "xmark")
                                    .font(.caption2.weight(.bold))
                            }
                            .accessibilityLabel("\(name) 추천 지우기")
                        }
                        .buttonStyle(.bordered)
                        .tint(lab == name ? Theme.safelight : .secondary)
                    }
                }
            }
            .scrollDismissesKeyboard(.never)
        }
    }
}

/// 필름이 몇 장짜리인지: 바로 적거나 자주 쓰는 장수를 고른다 (웹 ShotsField와 같음)
struct ShotsField: View {
    let format: FilmFormat
    @Binding var shots: Int

    var body: some View {
        HStack(spacing: 4) {
            Text("장수")
            Spacer()
            TextField("\(format.framesPerRoll)", text: Binding(get: { shots > 0 ? "\(shots)" : "" },
                                                             set: { shots = Int($0.filter(\.isNumber).prefix(3)) ?? 0 }))
                .multilineTextAlignment(.trailing).frame(width: 56)
                .accessibilityLabel("장수")
                #if os(iOS)
                .keyboardType(.numberPad)
                #endif
            Text("장")
        }
        if !format.shotChoices.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack {
                    ForEach(format.shotChoices, id: \.self) { n in
                        Button("\(n)장") { shots = n }
                            .buttonStyle(.bordered)
                            .tint(shots == n ? Theme.safelight : .secondary)
                    }
                }
            }
            .scrollDismissesKeyboard(.never)
        }
    }
}
