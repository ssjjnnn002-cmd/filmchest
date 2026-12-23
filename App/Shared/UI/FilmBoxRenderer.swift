import CoreText
import Foundation
import FilmScanCore

/// 직접 만든 필름의 상자 그림. 웹 filmBox.ts의 boldWide(컬러)·bwHeavy(흑백)와 같은 배치.
/// 목록에 있는 필름은 미리 뽑아 둔 PNG를 쓴다. 여백 없이 끝까지 칠하고, 모서리는 보여 주는 칸에서 자른다
enum FilmBoxRenderer {
    static func render(_ st: FilmStock, format: FilmFormat, width: Int) -> CGImage? {
        let height = Int((Double(width) / 1.6).rounded())
        guard let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        let box = Box(ctx: ctx, w: CGFloat(width), h: CGFloat(height))
        if st.process == .bw { heavy(box, st, sizeText(format)) } else { wide(box, st, sizeText(format)) }
        return ctx.makeImage()
    }

    private static func sizeText(_ f: FilmFormat) -> String {
        switch f {
        case .f110: "110"
        case .sheet45: "4×5"
        case .sheet810: "8×10"
        case .instaxMini, .instaxSquare, .instaxWide, .polaroid: ""
        default: f.is120 ? "120" : "135-36"
        }
    }

    private static func nameOnly(_ st: FilmStock) -> String {
        let tail = " \(st.iso)"
        return st.name.hasSuffix(tail) ? String(st.name.dropLast(tail.count)) : st.name
    }

    private static func wide(_ b: Box, _ st: FilmStock, _ size: String) {
        let s = st.style
        let pale = ["#F5F5F2", "#F4EFE4", "#EDEDED"].contains(s.body.uppercased())
        let bg = pale ? s.band : s.body
        let whiteBand = ["#F5F5F2", "#FFFFFF"].contains(s.bandText.uppercased())
        let accent = (whiteBand && bg == s.band) || s.bandText == bg ? "#FFFFFF" : s.bandText
        b.fill(bg, 0, 0, 1, 1)
        b.text(st.brand.uppercased(), y: 0.3, size: 0.08, weight: 800, color: "#FFFFFF", track: 0.12)
        b.text(nameOnly(st).uppercased(), y: 0.6, size: 0.28, weight: 600, stretch: 112.5, color: "#FFFFFF", maxW: 0.86)
        b.text("ISO \(st.iso) COLOUR FILM", y: 0.76, size: 0.075, weight: 800, color: accent, track: 0.05)
        b.text(size, y: 0.92, size: 0.065, weight: 600, color: "#FFFFFF")
    }

    private static func heavy(_ b: Box, _ st: FilmStock, _ size: String) {
        let bg = "#F4F4F1", ink = "#141414"
        b.fill(bg, 0, 0, 1, 1)
        b.text(st.brand.uppercased(), y: 0.2, size: 0.15, weight: 900, stretch: 87.5, color: ink)
        let words = nameOnly(st).uppercased().components(separatedBy: " ")
        b.text(words[0], y: 0.52, size: 0.34, weight: 900, stretch: 75, color: st.style.band, maxW: 0.75, stroke: ink)
        let rest = words.dropFirst().joined(separator: " ")
        if !rest.isEmpty {
            let tw = min(b.width(rest, size: 0.13, weight: 900) + b.h * 0.12, b.w * 0.7) / b.w
            b.fill(ink, 0.5 - tw / 2, 0.56, tw, 0.16)
            b.text(rest, y: 0.69, size: 0.13, weight: 900, stretch: 87.5, color: bg, maxW: tw * 0.9)
        }
        b.text("BLACK & WHITE FILM", y: 0.82, size: 0.065, weight: 600, color: ink, track: 0.04)
        b.fill(ink, 0.08, 0.88, 0.84, 0.012)
        b.text("ISO \(st.iso)  ·  \(size)", y: 0.97, size: 0.065, weight: 700, color: ink)
    }

    /// 위에서 아래로 0…1 자리. 글씨 크기는 높이의 비율, 글씨는 모두 가운데
    private struct Box {
        let ctx: CGContext, w: CGFloat, h: CGFloat

        func fill(_ hex: String, _ x: CGFloat, _ y: CGFloat, _ fw: CGFloat, _ fh: CGFloat) {
            ctx.setFillColor(FilmBoxRenderer.color(hex))
            ctx.fill(CGRect(x: x * w, y: h - (y + fh) * h, width: fw * w, height: fh * h))
        }

        func width(_ s: String, size: CGFloat, weight: CGFloat) -> CGFloat { line(s, size * h, weight, 100, 0, nil, nil).1 }

        func text(_ s: String, y: CGFloat, size: CGFloat, weight: CGFloat, stretch: CGFloat = 100, color: String,
                  track: CGFloat = 0, maxW: CGFloat? = nil, stroke: String? = nil) {
            guard !s.isEmpty else { return }
            var px = size * h
            let full = line(s, px, weight, stretch, track, color, nil).1
            if let m = maxW, full > m * w { px *= m * w / full }
            for edge in stroke == nil ? [nil] : [stroke, nil] {
                let (l, lw) = line(s, px, weight, stretch, track, color, edge)
                ctx.setLineJoin(.round)
                ctx.textPosition = CGPoint(x: (w - lw) / 2, y: h - y * h)
                CTLineDraw(l, ctx)
            }
        }

        private func line(_ s: String, _ px: CGFloat, _ weight: CGFloat, _ stretch: CGFloat, _ track: CGFloat, _ hex: String?, _ edge: String?) -> (CTLine, CGFloat) {
            var a: [NSAttributedString.Key: Any] = [
                .init(kCTFontAttributeName as String): FilmBoxRenderer.font(px, weight, stretch),
                .init(kCTKernAttributeName as String): track * px,
            ]
            if let hex { a[.init(kCTForegroundColorAttributeName as String)] = FilmBoxRenderer.color(hex) }
            if let edge {   // 테두리만 (두께는 글씨 크기의 9%)
                a[.init(kCTStrokeWidthAttributeName as String)] = 9
                a[.init(kCTStrokeColorAttributeName as String)] = FilmBoxRenderer.color(edge)
            }
            let l = CTLineCreateWithAttributedString(NSAttributedString(string: s, attributes: a))
            return (l, CGFloat(CTLineGetTypographicBounds(l, nil, nil, nil)))
        }
    }

    /// 상자 글꼴 Archivo (웹과 같은 파일). 굵기·폭을 바꿔 쓰는 글꼴
    nonisolated(unsafe) private static let base: CTFontDescriptor? = Bundle.main.url(forResource: "Archivo", withExtension: "ttf")
        .flatMap { (CTFontManagerCreateFontDescriptorsFromURL($0 as CFURL) as? [CTFontDescriptor])?.first }

    private static func font(_ size: CGFloat, _ weight: CGFloat, _ stretch: CGFloat) -> CTFont {
        guard let base else { return CTFontCreateWithName("HelveticaNeue-CondensedBlack" as CFString, size, nil) }
        let axes = [0x77676874: weight, 0x77647468: stretch] as [Int: CGFloat]   // wght, wdth
        return CTFontCreateWithFontDescriptor(CTFontDescriptorCreateCopyWithAttributes(base, [kCTFontVariationAttribute: axes] as CFDictionary), size, nil)
    }

    private static func color(_ hex: String) -> CGColor {
        let v = Int(hex.trimmingCharacters(in: CharacterSet(charactersIn: "#")), radix: 16) ?? 0
        return CGColor(srgbRed: CGFloat((v >> 16) & 255) / 255, green: CGFloat((v >> 8) & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
    }
}
