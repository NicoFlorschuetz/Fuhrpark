import SwiftUI
import AVFoundation
import UIKit

enum VehicleQR {
    static func vehicleID(_ text: String, origin: String? = nil) -> String? {
        // Basisadressen mit Pfad, z. B. https://fuhrpark-planer.de/juhw; alte Würzburger Karten ohne Kürzel.
        let origins = origin.map { [$0] } ?? [FleetStore.origin]
            + (FleetStore.servesWuerzburg ? [FleetStore.wuerzburgOrigin] + FleetStore.legacyOrigins : [])
        guard let link = URLComponents(string: text), link.scheme == "https",
              origins.contains(where: { candidate in
                  guard let allowed = URLComponents(string: candidate) else { return false }
                  let base = allowed.path.hasSuffix("/") ? String(allowed.path.dropLast()) : allowed.path
                  return link.host == allowed.host && link.port == allowed.port
                      && [base + "/maengelmeldung", base + "/maengelmeldung/"].contains(link.path)
              }),
              link.user == nil, link.password == nil, link.fragment == nil else { return nil }
        let items = link.queryItems ?? []
        // k: geheimer Fahrzeugschlüssel neuer Meldekarten (ab Dezember 2026).
        guard items.allSatisfy({ ["fahrzeug", "bereich", "k"].contains($0.name) }),
              items.filter({ $0.name == "fahrzeug" }).count == 1,
              items.filter({ $0.name == "bereich" }).count <= 1,
              items.filter({ $0.name == "k" }).count <= 1,
              let id = items.first(where: { $0.name == "fahrzeug" })?.value,
              !id.isEmpty, id.count <= 200 else { return nil }
        return id
    }
}

enum ReportCameraPermission {
    @MainActor static func available() async -> Bool {
        guard UIImagePickerController.isSourceTypeAvailable(.camera) else { return false }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: return true
        case .notDetermined: return await AVCaptureDevice.requestAccess(for: .video)
        default: return false
        }
    }

    @MainActor static func jpeg(_ image: UIImage) throws -> Data {
        guard image.size.width > 0, image.size.height > 0 else { throw FleetError("Foto ist ungültig.") }
        let scale = min(1, 1400 / max(image.size.width, image.size.height))
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let reduced = UIGraphicsImageRenderer(size: size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        guard let data = reduced.jpegData(compressionQuality: 0.65), data.count <= 1_000_000 else {
            throw FleetError("Foto ist zu groß. Bitte ein anderes Foto verwenden.")
        }
        return data
    }
}

struct ReportPhotoCamera: UIViewControllerRepresentable {
    let captured: (UIImage?) -> Void
    func makeCoordinator() -> Coordinator { Coordinator(captured) }
    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }
    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}
    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let captured: (UIImage?) -> Void
        init(_ captured: @escaping (UIImage?) -> Void) { self.captured = captured }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { captured(nil) }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            captured(info[.originalImage] as? UIImage)
        }
    }
}

struct ReportQRScanner: UIViewControllerRepresentable {
    let scanned: (String) -> Void
    let failed: () -> Void
    func makeUIViewController(context: Context) -> QRScannerController {
        let controller = QRScannerController()
        controller.scanned = scanned
        controller.failed = failed
        return controller
    }
    func updateUIViewController(_ controller: QRScannerController, context: Context) {}
    static func dismantleUIViewController(_ controller: QRScannerController, coordinator: ()) { controller.stop() }
}

final class QRScannerController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    private let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "fuhrpark.qr.capture")
    private var preview: AVCaptureVideoPreviewLayer?
    private var delivered = false
    var scanned: ((String) -> Void)?
    var failed: (() -> Void)?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        let layer = AVCaptureVideoPreviewLayer(session: session)
        layer.videoGravity = .resizeAspectFill
        view.layer.addSublayer(layer)
        preview = layer
        let session = session
        queue.async { [weak self] in
            guard let self else { return }
            session.beginConfiguration()
            guard let device = AVCaptureDevice.default(for: .video),
                  let input = try? AVCaptureDeviceInput(device: device), session.canAddInput(input) else {
                session.commitConfiguration()
                DispatchQueue.main.async { self.failed?() }
                return
            }
            session.addInput(input)
            let output = AVCaptureMetadataOutput()
            guard session.canAddOutput(output) else {
                session.commitConfiguration()
                DispatchQueue.main.async { self.failed?() }
                return
            }
            session.addOutput(output)
            output.setMetadataObjectsDelegate(self, queue: .main)
            output.metadataObjectTypes = [.qr]
            session.commitConfiguration()
            session.startRunning()
        }
    }
    override func viewDidLayoutSubviews() { super.viewDidLayoutSubviews(); preview?.frame = view.bounds }
    func stop() { let session = session; queue.async { session.stopRunning() } }
    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
        guard !delivered, let text = (objects.first as? AVMetadataMachineReadableCodeObject)?.stringValue else { return }
        delivered = true
        stop()
        scanned?(text)
    }
}
