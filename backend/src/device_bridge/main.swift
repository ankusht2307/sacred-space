import Foundation
import ImageCaptureCore

// MARK: - Data Models
struct DeviceStatusOutput: Codable {
    let connected: Bool
    let name: String?
    let model: String?
    let locked: Bool
    let batteryLevel: Int?
    let totalFiles: Int?
    let error: String?
}

struct MediaFileOutput: Codable {
    let name: String
    let sizeBytes: Int64
    let creationDate: String?
    let year: Int
    let month: String
    let uti: String?
    let isMovie: Bool
    let width: Int
    let height: Int
    let durationSeconds: Double?
}

struct DeviceCatalogOutput: Codable {
    let connected: Bool
    let deviceName: String
    let totalCount: Int
    let files: [MediaFileOutput]
    let error: String?
}

struct DownloadResultOutput: Codable {
    let success: Bool
    let name: String
    let path: String?
    let sizeBytes: Int64?
    let error: String?
}

struct QueuedDownload {
    let name: String
    let destPath: String
}

// MARK: - JSON Output Helper
func printJSON<T: Encodable>(_ object: T) {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.prettyPrinted]
    if let data = try? encoder.encode(object), let jsonString = String(data: data, encoding: .utf8) {
        print(jsonString)
        fflush(stdout)
    } else {
        print("{\"error\": \"Failed to encode output JSON\"}")
        fflush(stdout)
    }
}

// MARK: - Main Bridge Class
class SacredSpaceDeviceBridge: NSObject, ICDeviceBrowserDelegate, ICDeviceDelegate, ICCameraDeviceDelegate, ICCameraDeviceDownloadDelegate {
    let command: String
    let targetFileName: String?
    let targetDestPath: String?
    let defaultDestDir: String?

    var browser: ICDeviceBrowser?
    var camera: ICCameraDevice?
    var isDone = false
    var lockDetected = false
    var errorMessage: String?
    var downloadCompleted = false
    var downloadedFileError: Error?

    // Worker Mode State
    var mediaFilesByName: [String: ICCameraFile] = [:]
    var downloadQueue: [QueuedDownload] = []
    var isDownloading = false
    var currentDownload: QueuedDownload?

    init(command: String, targetFileName: String? = nil, targetDestPath: String? = nil, defaultDestDir: String? = nil) {
        self.command = command
        self.targetFileName = targetFileName
        self.targetDestPath = targetDestPath
        self.defaultDestDir = defaultDestDir
        super.init()
    }

    func run() {
        let browser = ICDeviceBrowser()
        self.browser = browser
        browser.delegate = self
        browser.browsedDeviceTypeMask = ICDeviceTypeMask(rawValue:
            ICDeviceTypeMask.camera.rawValue |
            ICDeviceLocationTypeMask.local.rawValue |
            ICDeviceLocationTypeMask.shared.rawValue |
            ICDeviceLocationTypeMask.bonjour.rawValue
        ) ?? .camera
        browser.start()

        let timeoutSeconds: TimeInterval
        switch command {
        case "status":
            timeoutSeconds = 12.0
        case "catalog":
            timeoutSeconds = 40.0
        case "download":
            timeoutSeconds = 180.0
        case "worker":
            timeoutSeconds = 60.0
        default:
            timeoutSeconds = 15.0
        }

        let deadline = Date(timeIntervalSinceNow: timeoutSeconds)
        while !isDone {
            if camera == nil, let devices = browser.devices {
                for device in devices {
                    if let cam = device as? ICCameraDevice {
                        self.camera = cam
                        cam.delegate = self
                        cam.requestOpenSession()
                        break
                    }
                }
            }

            if command == "worker" {
                if camera == nil && Date() >= deadline {
                    handleTimeout()
                    break
                }
            } else if Date() >= deadline {
                handleTimeout()
                break
            }

            RunLoop.current.run(mode: .default, before: Date(timeIntervalSinceNow: 0.1))
        }

        if !isDone {
            handleTimeout()
        }
    }

    func finish() {
        isDone = true
        camera?.requestCloseSession()
        browser?.stop()
    }

    func handleTimeout() {
        if let cam = camera {
            if lockDetected || cam.isAccessRestrictedAppleDevice {
                let status = DeviceStatusOutput(
                    connected: true,
                    name: cam.name,
                    model: cam.productKind ?? "iPhone",
                    locked: true,
                    batteryLevel: cam.batteryLevel >= 0 ? cam.batteryLevel : nil,
                    totalFiles: nil,
                    error: "Device is locked. Please unlock '\(cam.name ?? "iPhone")' with your passcode or Face ID."
                )
                printJSON(status)
            } else {
                let status = DeviceStatusOutput(
                    connected: true,
                    name: cam.name,
                    model: cam.productKind ?? "iPhone",
                    locked: false,
                    batteryLevel: cam.batteryLevel >= 0 ? cam.batteryLevel : nil,
                    totalFiles: cam.mediaFiles?.count ?? 0,
                    error: errorMessage
                )
                printJSON(status)
            }
        } else {
            let status = DeviceStatusOutput(
                connected: false,
                name: nil,
                model: nil,
                locked: false,
                batteryLevel: nil,
                totalFiles: nil,
                error: "No iPhone detected over USB. Ensure tethering cable is connected."
            )
            printJSON(status)
        }
        exit(0)
    }

    // MARK: - ICDeviceBrowserDelegate
    func deviceBrowser(_ browser: ICDeviceBrowser, didAdd device: ICDevice, moreComing: Bool) {
        if let cam = device as? ICCameraDevice, camera == nil {
            self.camera = cam
            cam.delegate = self
            cam.requestOpenSession()
        }
    }

    func deviceBrowser(_ browser: ICDeviceBrowser, didRemove device: ICDevice, moreGoing: Bool) {
        if device == camera {
            camera = nil
            if command == "worker" {
                let discPayload: [String: Any] = [
                    "event": "disconnected",
                    "error": "iPhone was disconnected from USB"
                ]
                if let d = try? JSONSerialization.data(withJSONObject: discPayload),
                   let s = String(data: d, encoding: .utf8) {
                    print(s)
                    fflush(stdout)
                }
            }
            finish()
            exit(0)
        }
    }

    // MARK: - ICDeviceDelegate
    func didRemove(_ device: ICDevice) {
        if device == camera {
            camera = nil
            if command == "worker" {
                let discPayload: [String: Any] = [
                    "event": "disconnected",
                    "error": "iPhone was disconnected from USB"
                ]
                if let d = try? JSONSerialization.data(withJSONObject: discPayload),
                   let s = String(data: d, encoding: .utf8) {
                    print(s)
                    fflush(stdout)
                }
            }
            finish()
            exit(0)
        }
    }

    func device(_ device: ICDevice, didOpenSessionWithError error: Error?) {
        if let error = error {
            errorMessage = error.localizedDescription
            let isLockError = error.localizedDescription.lowercased().contains("unlock")
            if isLockError {
                lockDetected = true
            }
            return
        }

        guard let cam = device as? ICCameraDevice else { return }
        lockDetected = false

        if command == "status" {
            guard !isDone else { return }
            let isRestricted = cam.isAccessRestrictedAppleDevice
            if isRestricted {
                let status = DeviceStatusOutput(
                    connected: true,
                    name: cam.name,
                    model: cam.productKind ?? "iPhone",
                    locked: true,
                    batteryLevel: cam.batteryLevel >= 0 ? cam.batteryLevel : nil,
                    totalFiles: nil,
                    error: "Please unlock “\(cam.name ?? "iPhone")”"
                )
                printJSON(status)
                finish()
                exit(0)
            }
        }
    }

    func device(_ device: ICDevice, didCloseSessionWithError error: Error?) {
        if let err = error {
            errorMessage = err.localizedDescription
        }
    }

    func cameraDeviceDidRemoveAccessRestriction(_ device: ICDevice) {
        lockDetected = false
        if let cam = device as? ICCameraDevice {
            cam.requestOpenSession()
        }
    }

    func cameraDeviceDidEnableAccessRestriction(_ device: ICDevice) {
        lockDetected = true
    }

    // MARK: - ICCameraDeviceDelegate
    func deviceDidBecomeReady(withCompleteContentCatalog camera: ICCameraDevice) {
        if command == "status" {
            guard !isDone else { return }
            let status = DeviceStatusOutput(
                connected: true,
                name: camera.name,
                model: camera.productKind ?? "iPhone",
                locked: false,
                batteryLevel: camera.batteryLevel >= 0 ? camera.batteryLevel : nil,
                totalFiles: camera.mediaFiles?.count ?? 0,
                error: nil
            )
            printJSON(status)
            finish()
            exit(0)
        } else if command == "catalog" {
            exportCatalog(camera: camera)
            finish()
            exit(0)
        } else if command == "download" {
            startDownload(camera: camera)
        } else if command == "worker" {
            startWorker(camera: camera)
        }
    }

    func cameraDevice(_ camera: ICCameraDevice, didAdd items: [ICCameraItem]) {
        if command == "download" && !downloadCompleted {
            if let targetName = targetFileName,
               let file = (camera.mediaFiles ?? []).first(where: { ($0 as? ICCameraFile)?.name == targetName }) as? ICCameraFile {
                executeDownload(camera: camera, file: file)
            }
        } else if command == "worker" {
            for item in items {
                if let file = item as? ICCameraFile, let name = file.name {
                    mediaFilesByName[name] = file
                }
            }
        }
    }

    func cameraDevice(_ camera: ICCameraDevice, didRemove items: [ICCameraItem]) {}
    func cameraDevice(_ camera: ICCameraDevice, didRenameItems items: [ICCameraItem]) {}
    func cameraDeviceDidChangeCapability(_ camera: ICCameraDevice) {}
    func cameraDevice(_ camera: ICCameraDevice, didReceiveThumbnail thumbnail: CGImage?, for item: ICCameraItem, error: Error?) {}
    func cameraDevice(_ camera: ICCameraDevice, didReceiveMetadata metadata: [AnyHashable : Any]?, for item: ICCameraItem, error: Error?) {}
    func cameraDevice(_ camera: ICCameraDevice, didReceivePTPEvent eventData: Data) {}

    // MARK: - Catalog Export
    func exportCatalog(camera: ICCameraDevice) {
        let isoFormatter = ISO8601DateFormatter()
        let calendar = Calendar.current

        var fileOutputs: [MediaFileOutput] = []
        for item in camera.mediaFiles ?? [] {
            guard let file = item as? ICCameraFile, let name = file.name else { continue }
            let creationDate = file.creationDate ?? Date()
            let year = calendar.component(.year, from: creationDate)
            let monthVal = calendar.component(.month, from: creationDate)
            let month = String(format: "%02d", monthVal)

            let isMovie = (file.duration > 0 || (file.uti?.contains("movie") ?? false) || (file.uti?.contains("video") ?? false) || (name.lowercased().hasSuffix(".mov")) || (name.lowercased().hasSuffix(".mp4")))

            fileOutputs.append(MediaFileOutput(
                name: name,
                sizeBytes: file.fileSize,
                creationDate: isoFormatter.string(from: creationDate),
                year: year,
                month: month,
                uti: file.uti,
                isMovie: isMovie,
                width: file.width,
                height: file.height,
                durationSeconds: file.duration > 0 ? file.duration : nil
            ))
        }

        let output = DeviceCatalogOutput(
            connected: true,
            deviceName: camera.name ?? "iPhone",
            totalCount: fileOutputs.count,
            files: fileOutputs,
            error: nil
        )
        printJSON(output)
    }

    // MARK: - Legacy Single File Download Execution
    func startDownload(camera: ICCameraDevice) {
        guard let targetName = targetFileName else {
            printJSON(DownloadResultOutput(success: false, name: "", path: nil, sizeBytes: nil, error: "Missing --name argument"))
            finish()
            exit(1)
        }

        if let file = (camera.mediaFiles ?? []).first(where: { ($0 as? ICCameraFile)?.name == targetName }) as? ICCameraFile {
            executeDownload(camera: camera, file: file)
        } else {
            printJSON(DownloadResultOutput(success: false, name: targetName, path: nil, sizeBytes: nil, error: "File '\(targetName)' not found on iPhone"))
            finish()
            exit(1)
        }
    }

    func executeDownload(camera: ICCameraDevice, file: ICCameraFile) {
        guard let destPath = targetDestPath else {
            printJSON(DownloadResultOutput(success: false, name: file.name ?? "", path: nil, sizeBytes: nil, error: "Missing --dest argument"))
            finish()
            exit(1)
        }

        let destURL = URL(fileURLWithPath: destPath)
        let dirURL = destURL.deletingLastPathComponent()
        let filename = destURL.lastPathComponent

        try? FileManager.default.createDirectory(at: dirURL, withIntermediateDirectories: true, attributes: nil)

        let options: [ICDownloadOption: Any] = [
            .downloadsDirectoryURL: dirURL,
            .saveAsFilename: filename,
            .overwrite: true
        ]

        camera.requestDownloadFile(
            file,
            options: options,
            downloadDelegate: self,
            didDownloadSelector: #selector(didDownloadFile(_:error:options:contextInfo:)),
            contextInfo: nil
        )
    }

    @objc func didDownloadFile(_ file: ICCameraFile, error: Error?, options: [String: Any], contextInfo: UnsafeMutableRawPointer?) {
        downloadCompleted = true
        if let err = error {
            printJSON(DownloadResultOutput(
                success: false,
                name: file.name ?? "",
                path: nil,
                sizeBytes: nil,
                error: err.localizedDescription
            ))
            finish()
            exit(1)
        } else {
            let actualPath = targetDestPath ?? ""
            let size = (try? FileManager.default.attributesOfItem(atPath: actualPath)[.size] as? Int64) ?? file.fileSize
            printJSON(DownloadResultOutput(
                success: true,
                name: file.name ?? "",
                path: actualPath,
                sizeBytes: size,
                error: nil
            ))
            finish()
            exit(0)
        }
    }

    // MARK: - High-Performance Persistent Worker Mode
    func startWorker(camera: ICCameraDevice) {
        mediaFilesByName.removeAll()
        for item in camera.mediaFiles ?? [] {
            if let file = item as? ICCameraFile, let name = file.name {
                mediaFilesByName[name] = file
            }
        }

        let readyPayload: [String: Any] = [
            "event": "ready",
            "deviceName": camera.name ?? "iPhone",
            "totalFiles": mediaFilesByName.count
        ]
        if let data = try? JSONSerialization.data(withJSONObject: readyPayload),
           let str = String(data: data, encoding: .utf8) {
            print(str)
            fflush(stdout)
        }

        startStdinListener()
    }

    func startStdinListener() {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            while let line = readLine() {
                guard let self = self, !self.isDone else { break }
                let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
                if trimmed.isEmpty { continue }

                if trimmed == "exit" || trimmed == "quit" {
                    DispatchQueue.main.async {
                        self.finish()
                        exit(0)
                    }
                    break
                }

                if let data = trimmed.data(using: .utf8),
                   let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                   let cmd = json["cmd"] as? String {
                    if cmd == "download", let name = json["name"] as? String {
                        let dest = (json["dest"] as? String) ?? (self.defaultDestDir != nil ? "\(self.defaultDestDir!)/\(name)" : name)
                        DispatchQueue.main.async {
                            self.enqueueDownload(name: name, destPath: dest)
                        }
                    } else if cmd == "cancel" {
                        DispatchQueue.main.async {
                            self.downloadQueue.removeAll()
                            self.finish()
                            exit(0)
                        }
                        break
                    }
                }
            }
        }
    }

    func enqueueDownload(name: String, destPath: String) {
        downloadQueue.append(QueuedDownload(name: name, destPath: destPath))
        processNextDownload()
    }

    func processNextDownload() {
        guard !isDownloading, !downloadQueue.isEmpty, let cam = camera else { return }
        let req = downloadQueue.removeFirst()

        guard let file = mediaFilesByName[req.name] else {
            let errPayload: [String: Any] = [
                "event": "download_completed",
                "success": false,
                "name": req.name,
                "path": req.destPath,
                "sizeBytes": 0,
                "error": "File '\(req.name)' not found in iPhone media catalog"
            ]
            if let d = try? JSONSerialization.data(withJSONObject: errPayload),
               let s = String(data: d, encoding: .utf8) {
                print(s)
                fflush(stdout)
            }
            processNextDownload()
            return
        }

        isDownloading = true
        currentDownload = req

        let destURL = URL(fileURLWithPath: req.destPath)
        let dirURL = destURL.deletingLastPathComponent()
        let filename = destURL.lastPathComponent

        try? FileManager.default.createDirectory(at: dirURL, withIntermediateDirectories: true, attributes: nil)

        let options: [ICDownloadOption: Any] = [
            .downloadsDirectoryURL: dirURL,
            .saveAsFilename: filename,
            .overwrite: true
        ]

        cam.requestDownloadFile(
            file,
            options: options,
            downloadDelegate: self,
            didDownloadSelector: #selector(didDownloadFileInWorker(_:error:options:contextInfo:)),
            contextInfo: nil
        )
    }

    @objc func didDownloadFileInWorker(_ file: ICCameraFile, error: Error?, options: [String: Any], contextInfo: UnsafeMutableRawPointer?) {
        isDownloading = false
        let req = currentDownload
        currentDownload = nil

        let targetPath = req?.destPath ?? targetDestPath ?? ""
        let name = req?.name ?? file.name ?? ""

        if let err = error {
            let errPayload: [String: Any] = [
                "event": "download_completed",
                "success": false,
                "name": name,
                "path": targetPath,
                "sizeBytes": 0,
                "error": err.localizedDescription
            ]
            if let d = try? JSONSerialization.data(withJSONObject: errPayload),
               let s = String(data: d, encoding: .utf8) {
                print(s)
                fflush(stdout)
            }
        } else {
            let actualSize = (try? FileManager.default.attributesOfItem(atPath: targetPath)[.size] as? Int64) ?? file.fileSize
            let successPayload: [String: Any] = [
                "event": "download_completed",
                "success": true,
                "name": name,
                "path": targetPath,
                "sizeBytes": actualSize,
                "error": NSNull()
            ]
            if let d = try? JSONSerialization.data(withJSONObject: successPayload),
               let s = String(data: d, encoding: .utf8) {
                print(s)
                fflush(stdout)
            }
        }

        processNextDownload()
    }
}

// MARK: - CLI Entry Point
let args = CommandLine.arguments

guard args.count >= 2 else {
    print("Usage: sacred-space-device-bridge <status|catalog|download|worker> [--name <filename>] [--dest <destPath>] [--dest-dir <destDir>]")
    exit(1)
}

let command = args[1]
var nameArg: String?
var destArg: String?
var destDirArg: String?

var idx = 2
while idx < args.count {
    if args[idx] == "--name" && idx + 1 < args.count {
        nameArg = args[idx + 1]
        idx += 2
    } else if args[idx] == "--dest" && idx + 1 < args.count {
        destArg = args[idx + 1]
        idx += 2
    } else if args[idx] == "--dest-dir" && idx + 1 < args.count {
        destDirArg = args[idx + 1]
        idx += 2
    } else {
        idx += 1
    }
}

let bridge = SacredSpaceDeviceBridge(
    command: command,
    targetFileName: nameArg,
    targetDestPath: destArg,
    defaultDestDir: destDirArg
)
bridge.run()
