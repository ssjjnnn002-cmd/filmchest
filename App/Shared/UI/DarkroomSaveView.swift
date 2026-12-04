import SwiftUI
import FilmScanCore

/// 사진 앱에 저장하는 동안: 암실 안전등 아래에서 인화지에 사진이 서서히 떠오르고, 다 끝나면 불이 켜진다.
/// 저장 속도와 상관없이 한 장씩 천천히 보여 주고, 빠르면 가장 최근에 저장된 컷으로 건너뛴다.
@MainActor @Observable
final class DarkroomProgress {
    var done = 0
    var total = 0
    /// 저장이 끝났으면 불을 켠다
    var finished = false
}

struct DarkroomSaveView: View {
    /// 저장하는 컷 파일 (촬영 순서)
    let frames: [URL]
    let progress: DarkroomProgress
    /// 불이 켜지고 잠시 보여 준 뒤
    var onLightsOn: () -> Void = {}
    private var done: Int { progress.done }
    private var total: Int { progress.total }

    private enum Phase { case dark, safelight, lights }
    @State private var phase: Phase = .dark
    @State private var shown = 0
    @State private var images: [Int: CGImage] = [:]

    /// 안전등 빛 (사진은 이 색을 곱해 붉게 보인다)
    private static let safelightTint = Color(red: 1, green: 0.30, blue: 0.20)
    private static let room = Color(red: 0.20, green: 0.025, blue: 0.01)

    var body: some View {
        ZStack {
            (phase == .safelight ? Self.room : Color.black).ignoresSafeArea()
            GeometryReader { geo in
                let w = min(geo.size.width - 64, 460)
                ZStack {
                    if phase != .dark {
                        DarkroomPrint(image: images[shown], width: w)
                            .id(shown)
                            .transition(.asymmetric(insertion: .move(edge: .bottom).combined(with: .opacity),
                                                    removal: .offset(y: -40).combined(with: .opacity)))
                    }
                }
                .colorMultiply(phase == .lights ? .white : Self.safelightTint)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            VStack {
                Spacer()
                Text(phase == .lights ? "\(total)장 저장 완료" : "\(min(done, total)) / \(total)")
                    .font(.footnote.weight(.semibold)).monospacedDigit()
                    .foregroundStyle(phase == .lights ? Color.white.opacity(0.85) : Self.safelightTint.opacity(0.7))
                    .contentTransition(.numericText())
                    .padding(.bottom, 40)
            }
        }
        .animation(.easeInOut(duration: 0.6), value: phase)
        .task {
            try? await Task.sleep(for: .milliseconds(350))
            withAnimation(.easeInOut(duration: 0.8)) { phase = .safelight }
            // 한 장씩: 앞 장이 다 떠오르면 가장 최근에 저장된 컷으로
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(1500))
                let last = max(0, progress.total - 1)
                let target = progress.finished ? last : min(max(0, progress.done - 1), last)
                if target > shown {
                    await load(target)
                    withAnimation(.spring(duration: 0.55, bounce: 0.1)) { shown = target }
                } else if progress.finished {
                    break
                }
            }
            // 마지막 장이 떠오를 때까지 조금 기다렸다가 불을 켠다
            try? await Task.sleep(for: .milliseconds(1300))
            withAnimation(.easeInOut(duration: 0.9)) { phase = .lights }
            try? await Task.sleep(for: .milliseconds(1500))
            onLightsOn()
        }
        .task { await load(0) }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(phase == .lights ? "\(total)장 저장 완료" : "사진 앱에 저장 중, \(min(done, total)) / \(total)")
    }

    private func load(_ i: Int) async {
        guard images[i] == nil, frames.indices.contains(i) else { return }
        let url = frames[i]
        if let img = await Task.detached(operation: { ImageThumbnail.make(url: url, maxPixel: 900) }).value { images[i] = img }
    }
}

/// 인화지 한 장: 흰 종이에서 사진이 서서히 짙어진다
private struct DarkroomPrint: View {
    let image: CGImage?
    let width: CGFloat
    @State private var develop = 0.0

    var body: some View {
        let aspect = image.map { CGFloat($0.width) / CGFloat(max($0.height, 1)) } ?? 1.5
        let inner = width * 0.86
        ZStack {
            Rectangle().fill(Color.white)
            if let image {
                Image(decorative: image, scale: 1).resizable().interpolation(.medium)
                    .aspectRatio(aspect, contentMode: .fit)
                    .frame(width: inner)
                    .grayscale(0.2)
                    .contrast(0.35 + 0.75 * develop)
                    .brightness(0.35 * (1 - develop))
                    .opacity(develop)
            }
        }
        .frame(width: width, height: inner / aspect + width * 0.14)
        .shadow(color: .black.opacity(0.35), radius: 10, y: 6)
        .onAppear { withAnimation(.easeOut(duration: 1.4)) { develop = 1 } }
        .onChange(of: image == nil) { _, missing in
            if !missing { develop = 0; withAnimation(.easeOut(duration: 1.4)) { develop = 1 } }
        }
    }
}
