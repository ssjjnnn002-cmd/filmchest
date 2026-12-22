import SwiftUI
import MapKit
import FilmScanCore

/// 지도 검색 자동완성
@Observable
final class PlaceSearch: NSObject, MKLocalSearchCompleterDelegate {
    var query = "" { didSet { completer.queryFragment = query } }
    var results: [MKLocalSearchCompletion] = []
    var isResolving = false

    @ObservationIgnored private let completer = MKLocalSearchCompleter()

    override init() {
        super.init()
        completer.delegate = self
        completer.resultTypes = [.pointOfInterest, .address]
    }

    func completerDidUpdateResults(_ completer: MKLocalSearchCompleter) {
        results = Array(completer.results.prefix(8))
    }

    func completer(_ completer: MKLocalSearchCompleter, didFailWithError error: Error) {
        results = []
    }

    /// 자동완성 항목을 실제 좌표로 바꾼다
    func resolve(_ completion: MKLocalSearchCompletion) async -> LocationProvider.Place? {
        isResolving = true
        defer { isResolving = false }
        let response = try? await MKLocalSearch(request: MKLocalSearch.Request(completion: completion)).start()
        guard let item = response?.mapItems.first else { return nil }
        let c = item.placemark.coordinate
        return LocationProvider.Place(name: item.name ?? completion.title,
                                      point: GeoPoint(latitude: c.latitude, longitude: c.longitude))
    }
}

/// 장소 고르기: 검색 또는 현재 위치. 고른 장소는 지도로 확인한다.
struct PlacePickerSection: View {
    @Binding var name: String
    @Binding var point: GeoPoint?
    /// 현재 위치로 고르면 그 자리 날씨도 채운다 (검색한 장소면 비운다)
    var weather: Binding<WeatherNote?>? = nil

    @State private var search = PlaceSearch()
    @State private var location = LocationProvider()
    @State private var searching = false

    var body: some View {
        Section {
            if let point, !searching {
                VStack(alignment: .leading, spacing: 8) {
                    Label(name.isEmpty ? "선택한 위치" : name, systemImage: "mappin.circle.fill")
                        .font(.headline)
                        .foregroundStyle(Theme.safelight)
                    Map(initialPosition: .region(MKCoordinateRegion(
                        center: CLLocationCoordinate2D(latitude: point.latitude, longitude: point.longitude),
                        latitudinalMeters: 800, longitudinalMeters: 800))) {
                        Marker(name, coordinate: CLLocationCoordinate2D(latitude: point.latitude, longitude: point.longitude))
                            .tint(Theme.safelight)
                    }
                    .id("\(point.latitude),\(point.longitude)")
                    .frame(height: 150)
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                    .allowsHitTesting(false)
                }
                Button("장소 바꾸기", systemImage: "magnifyingglass") { searching = true }
                if let w = weather?.wrappedValue {
                    Label(w.summary, systemImage: "cloud.sun")
                        .foregroundStyle(.secondary)
                }
                Button("장소 지우기", systemImage: "xmark.circle", role: .destructive) {
                    self.point = nil
                    name = ""
                    weather?.wrappedValue = nil
                }
            } else {
                HStack {
                    Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                    TextField("장소 검색", text: $search.query)
                        .autocorrectionDisabled()
                    if search.isResolving { ProgressView().controlSize(.small) }
                }
                ForEach(search.results, id: \.self) { result in
                    Button {
                        Task {
                            if let place = await search.resolve(result) {
                                name = place.name
                                point = place.point
                                weather?.wrappedValue = nil
                                searching = false
                                search.query = ""
                            }
                        }
                    } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(result.title).foregroundStyle(.primary)
                            if !result.subtitle.isEmpty {
                                Text(result.subtitle).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                Button {
                    Task {
                        if let place = await location.currentPlace() {
                            name = place.name
                            point = place.point
                            weather?.wrappedValue = place.weather
                            searching = false
                        }
                    }
                } label: {
                    HStack {
                        Label(location.isLocating ? "현재 위치 찾는 중…" : "현재 위치", systemImage: "location.fill")
                        if location.isLocating { Spacer(); ProgressView().controlSize(.small) }
                    }
                }
                .disabled(location.isLocating)
                if point != nil {
                    Button("취소") { searching = false }
                }
            }
        } header: {
            Text("장소")
        } footer: {
            if point == nil {
                Text("검색하거나 현재 위치를 고르면 사진에 위치가 기록돼요.")
            }
        }
    }
}

/// 사진에 위치가 안 들어가는 컷. name: 이름만 있고 위치를 모르는 장소 (없으면 장소 기록이 아예 없는 컷). 일부러 고른 '장소 미상'은 뺀다
struct LocationGap: Identifiable {
    let name: String?
    let count: Int
    var id: String { name ?? "" }

    init?(_ timeline: [FrameInfo]) {
        let named = timeline.first { $0.location.map { !$0.name.isEmpty && $0.point == nil } ?? false }?.location?.name
        name = named
        count = timeline.filter { info in
            guard let named else { return info.location == nil }
            return info.location?.name == named && info.location?.point == nil
        }.count
        if count == 0 { return nil }
    }

    var message: String {
        if let name { return "\(count)장은 '\(name)'의 위치를 몰라서 사진에 장소가 안 들어가요." }
        return "\(count)장은 장소 기록이 없어서 사진에 장소가 안 들어가요."
    }
}

/// 빈 위치 채우기 (웹·갤럭시 LocationGap과 같음)
struct LocationFillView: View {
    let roll: RollItem
    let gap: LocationGap
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var point: GeoPoint?

    var body: some View {
        NavigationStack {
            Form { PlacePickerSection(name: $name, point: $point) }
                .navigationTitle("위치 넣기")
                #if os(iOS)
                .navigationBarTitleDisplayMode(.inline)
                #endif
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("취소") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) { Button("저장", action: save).disabled(point == nil) }
                }
        }
        #if os(macOS)
        .frame(minWidth: 460, minHeight: 420)
        #endif
    }

    private func save() {
        guard let point else { return }
        let title = name.nilIfBlank ?? gap.name ?? "현재 위치"
        if let from = gap.name {
            roll.locations = roll.locations.map { l in
                guard l.name == from, l.point == nil else { return l }
                var l = l; l.name = title; l.point = point; return l
            }
            roll.meterShots = roll.meterShots.map { s in
                guard s.place == from, s.lat == nil || s.lon == nil else { return s }
                var s = s; s.place = title; s.lat = point.latitude; s.lon = point.longitude; return s
            }
        } else {
            roll.locations.insert(LocationSegment(startFrame: 1, name: title, point: point), at: 0)
        }
        dismiss()
    }
}
