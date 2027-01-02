import Foundation
import UIKit
import SwiftUI
import Capacitor
#if canImport(Translation)
import Translation
#endif

extension Notification.Name {
    static let polarisShortcutTriggered = Notification.Name("PolarisShortcutTriggered")
}

final class PolarisShortcutCenter {
    static let shared = PolarisShortcutCenter()

    static let searchType = "app.polaris.ios.shortcut.search"
    static let updatesType = "app.polaris.ios.shortcut.updates"
    static let addSourceType = "app.polaris.ios.shortcut.add-source"
    private static let localeDefaultsKey = "polaris.quickActionsLocale"

    private let lock = NSLock()
    private var pendingAction: String?

    private init() {}

    static func mapShortcutTypeToAction(_ rawType: String) -> String? {
        switch rawType {
        case searchType, "search":
            return "search"
        case updatesType, "updates":
            return "updates"
        case addSourceType, "add-source":
            return "add-source"
        default:
            return nil
        }
    }

    func applyDynamicShortcuts(locale: String?) {
        let trimmed = locale?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let trimmed = trimmed, !trimmed.isEmpty {
            UserDefaults.standard.set(trimmed, forKey: Self.localeDefaultsKey)
        }
        let saved = UserDefaults.standard.string(forKey: Self.localeDefaultsKey) ?? ""
        let effectiveLocale: String
        if saved == "en" || saved == "zh-CN" {
            effectiveLocale = saved
        } else {
            let sys = Locale.preferredLanguages.first?.lowercased() ?? ""
            effectiveLocale = sys.hasPrefix("zh") ? "zh-CN" : "en"
        }
        let isEn = (effectiveLocale == "en")

        let items: [UIApplicationShortcutItem] = [
            UIApplicationShortcutItem(
                type: Self.searchType,
                localizedTitle: isEn ? "Search" : "全站搜索",
                localizedSubtitle: nil,
                icon: UIApplicationShortcutIcon(systemImageName: "magnifyingglass"),
                userInfo: nil
            ),
            UIApplicationShortcutItem(
                type: Self.updatesType,
                localizedTitle: isEn ? "Updates" : "收藏更新",
                localizedSubtitle: nil,
                icon: UIApplicationShortcutIcon(systemImageName: "arrow.down.circle"),
                userInfo: nil
            ),
            UIApplicationShortcutItem(
                type: Self.addSourceType,
                localizedTitle: isEn ? "Add Source" : "添加软件源",
                localizedSubtitle: nil,
                icon: UIApplicationShortcutIcon(systemImageName: "plus.circle"),
                userInfo: nil
            )
        ]

        if Thread.isMainThread {
            UIApplication.shared.shortcutItems = items
        } else {
            DispatchQueue.main.async {
                UIApplication.shared.shortcutItems = items
            }
        }
    }

    @discardableResult
    func handle(shortcutItem: UIApplicationShortcutItem) -> Bool {
        guard let action = Self.mapShortcutTypeToAction(shortcutItem.type) else {
            return false
        }
        lock.lock()
        pendingAction = action
        lock.unlock()

        let postBlock = {
            NotificationCenter.default.post(
                name: .polarisShortcutTriggered,
                object: nil,
                userInfo: ["action": action]
            )
        }
        if Thread.isMainThread {
            postBlock()
        } else {
            DispatchQueue.main.async(execute: postBlock)
        }
        return true
    }

    func consumePendingAction() -> String? {
        lock.lock()
        defer { lock.unlock() }
        let current = pendingAction
        pendingAction = nil
        return current
    }
}

private final class PolarisOnceGate: @unchecked Sendable {
    private let lock = NSLock()
    private var completed = false

    func tryAcquire() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if completed { return false }
        completed = true
        return true
    }
}

private final class PolarisTranslationContext: @unchecked Sendable {
    private let gate = PolarisOnceGate()
    weak var plugin: PolarisNativePlugin?
    let call: CAPPluginCall
    let hostId: UUID

    init(plugin: PolarisNativePlugin, call: CAPPluginCall, hostId: UUID) {
        self.plugin = plugin
        self.call = call
        self.hostId = hostId
    }

    func completeSession(_ result: Result<String, Error>) {
        guard gate.tryAcquire() else { return }
        DispatchQueue.main.async { [weak plugin, call, hostId] in
            plugin?.unmountTemporaryHost(hostId)
            switch result {
            case .success(let translatedText):
                call.resolve([
                    "supported": true,
                    "mode": "session",
                    "translatedText": translatedText
                ])
            case .failure(let error):
                let nsErr = error as NSError
                let isCancelled =
                    (nsErr.domain == NSCocoaErrorDomain && nsErr.code == NSUserCancelledError)
                call.resolve([
                    "supported": false,
                    "mode": "fallback",
                    "cancelled": isCancelled,
                    "error": error.localizedDescription
                ])
            }
        }
    }

    func completePresentation(_ replacedText: String?) {
        guard gate.tryAcquire() else { return }
        DispatchQueue.main.async { [weak plugin, call, hostId] in
            plugin?.unmountTemporaryHost(hostId)
            if let replacedText = replacedText, !replacedText.isEmpty {
                call.resolve([
                    "supported": true,
                    "mode": "presentation",
                    "translatedText": replacedText
                ])
            } else {
                call.resolve([
                    "supported": true,
                    "mode": "presentation",
                    "dismissed": true
                ])
            }
        }
    }
}

private enum PolarisMarkdownSplitter {
    struct LineSegment {
        let prefix: String
        let body: String
        let translatable: Bool
    }

    private static let prefixRegex: NSRegularExpression? = {
        let pattern = #"^(\s*(?:#{1,6}\s+|>\s*(?:\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*)?|(?:[-*+•]|·)\s+|\d+[.)]\s+))(.*)$"#
        return try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive])
    }()

    static func split(_ rawText: String) -> [LineSegment] {
        let normalized = rawText.replacingOccurrences(of: "\r\n", with: "\n")
        let lines = normalized.components(separatedBy: "\n")
        return lines.map { line in
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty {
                return LineSegment(prefix: line, body: "", translatable: false)
            }
            if trimmed.range(of: #"^[-*_]{3,}$"#, options: .regularExpression) != nil {
                return LineSegment(prefix: line, body: "", translatable: false)
            }
            if let regex = prefixRegex {
                let nsRange = NSRange(line.startIndex..<line.endIndex, in: line)
                if let match = regex.firstMatch(in: line, options: [], range: nsRange),
                   let r1 = Range(match.range(at: 1), in: line),
                   let r2 = Range(match.range(at: 2), in: line) {
                    let prefix = String(line[r1])
                    let body = String(line[r2]).trimmingCharacters(in: .whitespaces)
                    if body.isEmpty {
                        return LineSegment(prefix: line, body: "", translatable: false)
                    }
                    return LineSegment(prefix: prefix, body: body, translatable: true)
                }
            }
            return LineSegment(prefix: "", body: line, translatable: true)
        }
    }
}

#if canImport(Translation)
@available(iOS 18.0, *)
private struct PolarisTranslationSessionHostView: View {
    let sourceText: String
    let targetIdentifier: String
    let onFinish: @Sendable (Result<String, Error>) -> Void

    @State private var configuration: TranslationSession.Configuration?
    @State private var didTrigger = false

    var body: some View {
        Color.clear
            .frame(width: 1, height: 1)
            .onAppear {
                guard !didTrigger else { return }
                didTrigger = true
                let target = Locale.Language(identifier: targetIdentifier)
                configuration = TranslationSession.Configuration(source: nil, target: target)
            }
            .translationTask(configuration) { session in
                do {
                    let translated = try await Self.translatePreservingMarkdown(
                        sourceText,
                        using: session
                    )
                    onFinish(.success(translated))
                } catch {
                    onFinish(.failure(error))
                }
            }
    }

    private static func translatePreservingMarkdown(
        _ text: String,
        using session: TranslationSession
    ) async throws -> String {
        let segments = PolarisMarkdownSplitter.split(text)
        var requests: [TranslationSession.Request] = []
        var requestIndices: [Int] = []

        for (index, seg) in segments.enumerated() where seg.translatable {
            requests.append(
                TranslationSession.Request(
                    sourceText: seg.body,
                    clientIdentifier: String(index)
                )
            )
            requestIndices.append(index)
        }

        if requests.isEmpty {
            return text
        }

        let responses = try await session.translations(from: requests)
        var translatedByLine: [Int: String] = [:]
        for (offset, response) in responses.enumerated() {
            if let idStr = response.clientIdentifier, let lineIdx = Int(idStr) {
                translatedByLine[lineIdx] = response.targetText
            } else if offset < requestIndices.count {
                translatedByLine[requestIndices[offset]] = response.targetText
            }
        }

        var outputLines: [String] = []
        outputLines.reserveCapacity(segments.count)
        for (index, seg) in segments.enumerated() {
            if seg.translatable, let translatedBody = translatedByLine[index] {
                outputLines.append(seg.prefix + translatedBody)
            } else {
                outputLines.append(seg.prefix + seg.body)
            }
        }
        return outputLines.joined(separator: "\n")
    }
}

@available(iOS 17.4, *)
private struct PolarisTranslationPresentationHostView: View {
    let sourceText: String
    let onFinish: @Sendable (String?) -> Void

    @State private var isPresented = false
    @State private var didStart = false

    var body: some View {
        Color.clear
            .frame(width: 1, height: 1)
            .onAppear {
                guard !didStart else { return }
                didStart = true
                DispatchQueue.main.async {
                    isPresented = true
                }
            }
            .translationPresentation(
                isPresented: $isPresented,
                text: sourceText,
                replacementAction: { replacedText in
                    onFinish(replacedText)
                }
            )
            .onChange(of: isPresented) { _, presented in
                if didStart && !presented {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                        onFinish(nil)
                    }
                }
            }
    }
}
#endif

@objc(PolarisNativePlugin)
public class PolarisNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PolarisNativePlugin"
    public let jsName = "PolarisNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getTranslationAvailability", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "translateText", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "detectInstalledSigners", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareContent", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "syncQuickActions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "consumePendingShortcut", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "downloadIPA", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelDownload", returnType: CAPPluginReturnPromise)
    ]

    // Intentionally exclude "trollstore" ("apple-magnifier://"): Apple's stock Magnifier app
    // registers the same scheme on standard iOS devices, causing false-positive "Installed" badges.
    private static let signerSchemes: [(id: String, schemeUrl: String)] = [
        ("lcsign", "loadcontroller://"),
        ("feather", "feather://"),
        ("sidestore", "sidestore://"),
        ("altstore", "altstore://"),
        ("livecontainer", "livecontainer://")
    ]

    private var shortcutObserver: NSObjectProtocol?
    private var activeHostControllers: [UUID: UIViewController] = [:]

    override public func load() {
        super.load()
        shortcutObserver = NotificationCenter.default.addObserver(
            forName: .polarisShortcutTriggered,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard let action = notification.userInfo?["action"] as? String else { return }
            self?.notifyListeners("shortcutAction", data: ["action": action])
        }
        DispatchQueue.global(qos: .utility).async {
            let fm = FileManager.default
            guard let entries = try? fm.contentsOfDirectory(
                at: fm.temporaryDirectory,
                includingPropertiesForKeys: nil,
                options: [.skipsHiddenFiles]
            ) else {
                return
            }
            for url in entries where url.lastPathComponent.hasPrefix("polaris-ipa-") {
                try? fm.removeItem(at: url)
            }
        }
    }

    deinit {
        if let observer = shortcutObserver {
            NotificationCenter.default.removeObserver(observer)
        }
    }

    private func topPresenter() -> UIViewController? {
        guard var current = bridge?.viewController else { return nil }
        while let presented = current.presentedViewController, !presented.isBeingDismissed {
            current = presented
        }
        return current
    }

    fileprivate func mountTemporaryHost(
        _ hostVC: UIViewController,
        id hostId: UUID,
        on parent: UIViewController
    ) {
        hostVC.view.backgroundColor = .clear
        hostVC.view.isUserInteractionEnabled = false
        hostVC.view.frame = CGRect(
            x: parent.view.bounds.midX,
            y: parent.view.bounds.midY,
            width: 1,
            height: 1
        )
        parent.addChild(hostVC)
        parent.view.addSubview(hostVC.view)
        hostVC.didMove(toParent: parent)
        activeHostControllers[hostId] = hostVC
    }

    fileprivate func unmountTemporaryHost(_ hostId: UUID) {
        guard let hostVC = activeHostControllers.removeValue(forKey: hostId) else { return }
        hostVC.willMove(toParent: nil)
        hostVC.view.removeFromSuperview()
        hostVC.removeFromParent()
    }

    @objc func getTranslationAvailability(_ call: CAPPluginCall) {
        #if canImport(Translation)
        if #available(iOS 18.0, *) {
            call.resolve(["supported": true, "mode": "session"])
        } else if #available(iOS 17.4, *) {
            call.resolve(["supported": true, "mode": "presentation"])
        } else {
            call.resolve(["supported": false, "mode": "unsupported"])
        }
        #else
        call.resolve(["supported": false, "mode": "unsupported"])
        #endif
    }

    @objc func translateText(_ call: CAPPluginCall) {
        let rawText = call.getString("text") ?? ""
        let trimmed = rawText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            call.reject("Missing text to translate")
            return
        }
        let targetLang = (call.getString("targetLang") ?? "zh-Hans")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let resolvedTarget = targetLang.isEmpty ? "zh-Hans" : targetLang

        #if canImport(Translation)
        if #available(iOS 18.0, *) {
            DispatchQueue.main.async { [weak self] in
                guard let self = self, let presenter = self.topPresenter() else {
                    call.resolve(["supported": false, "mode": "unsupported"])
                    return
                }
                let hostId = UUID()
                let ctx = PolarisTranslationContext(plugin: self, call: call, hostId: hostId)
                let rootView = PolarisTranslationSessionHostView(
                    sourceText: rawText,
                    targetIdentifier: resolvedTarget
                ) { result in
                    ctx.completeSession(result)
                }
                let hostVC = UIHostingController(rootView: rootView)
                self.mountTemporaryHost(hostVC, id: hostId, on: presenter)
            }
            return
        }

        if #available(iOS 17.4, *) {
            DispatchQueue.main.async { [weak self] in
                guard let self = self, let presenter = self.topPresenter() else {
                    call.resolve(["supported": false, "mode": "unsupported"])
                    return
                }
                let hostId = UUID()
                let ctx = PolarisTranslationContext(plugin: self, call: call, hostId: hostId)
                let rootView = PolarisTranslationPresentationHostView(
                    sourceText: rawText
                ) { replacedText in
                    ctx.completePresentation(replacedText)
                }
                let hostVC = UIHostingController(rootView: rootView)
                self.mountTemporaryHost(hostVC, id: hostId, on: presenter)
            }
            return
        }
        #endif

        call.resolve(["supported": false, "mode": "unsupported"])
    }

    @objc func detectInstalledSigners(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            var signers: [String: Bool] = [:]
            for entry in Self.signerSchemes {
                if let url = URL(string: entry.schemeUrl) {
                    signers[entry.id] = UIApplication.shared.canOpenURL(url)
                } else {
                    signers[entry.id] = false
                }
            }
            call.resolve(["signers": signers])
        }
    }

    @objc func shareContent(_ call: CAPPluginCall) {
        let title = call.getString("title")?.trimmingCharacters(in: .whitespacesAndNewlines)
        let text = call.getString("text")?.trimmingCharacters(in: .whitespacesAndNewlines)
        let urlString = call.getString("url")?.trimmingCharacters(in: .whitespacesAndNewlines)
        let rawFileName = call.getString("fileName")?.trimmingCharacters(in: .whitespacesAndNewlines)
        let fileContent = call.getString("fileContent")

        DispatchQueue.main.async { [weak self] in
            guard let self = self, let presenter = self.topPresenter() else {
                call.reject("Unable to access view controller for share sheet")
                return
            }

            var activityItems: [Any] = []
            var tempFileUrl: URL?

            if let fileContent = fileContent, !fileContent.isEmpty {
                let baseName = URL(fileURLWithPath: rawFileName ?? "polaris-backup.json").lastPathComponent
                let safeName = (baseName.isEmpty || baseName == "." || baseName == "..")
                    ? "polaris-backup.json"
                    : baseName
                let targetUrl = FileManager.default.temporaryDirectory.appendingPathComponent(safeName)
                do {
                    try fileContent.write(to: targetUrl, atomically: true, encoding: .utf8)
                    tempFileUrl = targetUrl
                    activityItems.append(targetUrl)
                } catch {
                    call.reject("Failed to write temporary share file: \(error.localizedDescription)")
                    return
                }
            } else {
                if let text = text, !text.isEmpty {
                    activityItems.append(text)
                } else if let title = title, !title.isEmpty, (urlString == nil || urlString?.isEmpty == true) {
                    activityItems.append(title)
                }
                if let urlString = urlString, !urlString.isEmpty, let parsedUrl = URL(string: urlString) {
                    activityItems.append(parsedUrl)
                }
            }

            guard !activityItems.isEmpty else {
                call.reject("Nothing to share")
                return
            }

            let activityVC = UIActivityViewController(
                activityItems: activityItems,
                applicationActivities: nil
            )
            if let popover = activityVC.popoverPresentationController {
                popover.sourceView = presenter.view
                popover.sourceRect = CGRect(
                    x: presenter.view.bounds.midX,
                    y: presenter.view.bounds.midY,
                    width: 1,
                    height: 1
                )
                popover.permittedArrowDirections = []
            }

            activityVC.completionWithItemsHandler = { activityType, completed, _, _ in
                if let cleanupUrl = tempFileUrl {
                    try? FileManager.default.removeItem(at: cleanupUrl)
                }
                call.resolve([
                    "completed": completed,
                    "dismissed": !completed,
                    "activityType": activityType?.rawValue ?? ""
                ])
            }

            presenter.present(activityVC, animated: true)
        }
    }

    private let ipaDownloader = PolarisIPADownloader()

    @objc func downloadIPA(_ call: CAPPluginCall) {
        guard let urlString = call.getString("url"),
              let url = URL(string: urlString),
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https" else {
            call.reject("Invalid download url")
            return
        }
        let fileName = call.getString("fileName") ?? ""
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            let started = self.ipaDownloader.start(
                url: url,
                fileName: fileName,
                onProgress: { [weak self] percent in
                    self?.notifyListeners("downloadProgress", data: ["percent": percent])
                },
                onFinish: { [weak self] result in
                    guard let self = self else { return }
                    switch result {
                    case .cancelled:
                        call.resolve(["status": "cancelled"])
                    case .failed(let message):
                        call.reject(message)
                    case .completed(let fileUrl):
                        self.presentIPAShare(fileUrl: fileUrl, call: call)
                    }
                }
            )
            if !started {
                call.reject("A download is already in progress")
            }
        }
    }

    @objc func cancelDownload(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            self?.ipaDownloader.cancel()
            call.resolve()
        }
    }

    private func presentIPAShare(fileUrl: URL, call: CAPPluginCall) {
        let cleanup = {
            try? FileManager.default.removeItem(at: fileUrl.deletingLastPathComponent())
        }
        guard let presenter = topPresenter() else {
            cleanup()
            call.reject("Unable to access view controller for share sheet")
            return
        }
        let activityVC = UIActivityViewController(activityItems: [fileUrl], applicationActivities: nil)
        if let popover = activityVC.popoverPresentationController {
            popover.sourceView = presenter.view
            popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
            popover.permittedArrowDirections = []
        }
        activityVC.completionWithItemsHandler = { _, completed, _, _ in
            cleanup()
            call.resolve(["status": completed ? "shared" : "dismissed"])
        }
        presenter.present(activityVC, animated: true)
    }

    @objc func syncQuickActions(_ call: CAPPluginCall) {
        let locale = call.getString("locale")
        PolarisShortcutCenter.shared.applyDynamicShortcuts(locale: locale)
        call.resolve(["ok": true])
    }

    @objc func consumePendingShortcut(_ call: CAPPluginCall) {
        if let action = PolarisShortcutCenter.shared.consumePendingAction() {
            call.resolve(["action": action])
        } else {
            call.resolve([:])
        }
    }
}

enum PolarisIPADownloadResult {
    case completed(URL)
    case cancelled
    case failed(String)
}

/// Lightweight single-flight .ipa downloader. Follows redirects natively, stores in tmp/.
final class PolarisIPADownloader: NSObject, URLSessionDownloadDelegate {
    private var session: URLSession?
    private var task: URLSessionDownloadTask?
    private var fileName = "app.ipa"
    private var onProgress: ((Int) -> Void)?
    private var onFinish: ((PolarisIPADownloadResult) -> Void)?
    private var movedFile: URL?
    private var moveError: String?
    private var lastPercent = -2
    private var checkedInitialResponse = false
    private var rejectedResponseError: String?
    private var userCancelled = false
    private var didAttemptResume = false
    private var backgroundTaskId: UIBackgroundTaskIdentifier = .invalid

    deinit {
        endBackgroundKeepAlive()
    }

    private func startBackgroundKeepAlive() {
        endBackgroundKeepAlive()
        backgroundTaskId = UIApplication.shared.beginBackgroundTask(withName: "PolarisIPADownload") { [weak self] in
            self?.endBackgroundKeepAlive()
        }
    }

    private func endBackgroundKeepAlive() {
        guard backgroundTaskId != .invalid else { return }
        let id = backgroundTaskId
        backgroundTaskId = .invalid
        UIApplication.shared.endBackgroundTask(id)
    }

    private func invalidResponseMessage(for response: URLResponse?) -> String? {
        guard let http = response as? HTTPURLResponse else { return nil }
        if !(200...299).contains(http.statusCode) {
            return "HTTP \(http.statusCode)"
        }
        let contentType = (http.value(forHTTPHeaderField: "Content-Type") ?? http.mimeType ?? "").lowercased()
        if contentType.contains("text/html") {
            return "Unexpected text/html response"
        }
        return nil
    }

    /// Returns false when a download is already running.
    func start(
        url: URL,
        fileName rawName: String,
        onProgress: @escaping (Int) -> Void,
        onFinish: @escaping (PolarisIPADownloadResult) -> Void
    ) -> Bool {
        guard task == nil else { return false }
        var base = URL(fileURLWithPath: rawName).lastPathComponent
        if base.isEmpty || base == "." || base == ".." { base = url.lastPathComponent }
        if base.isEmpty || base == "/" { base = "app.ipa" }
        let lower = base.lowercased()
        if !(lower.hasSuffix(".ipa") || lower.hasSuffix(".tipa")) { base += ".ipa" }
        fileName = base
        self.onProgress = onProgress
        self.onFinish = onFinish
        movedFile = nil
        moveError = nil
        lastPercent = -2
        checkedInitialResponse = false
        rejectedResponseError = nil
        userCancelled = false
        didAttemptResume = false
        startBackgroundKeepAlive()

        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 25
        config.waitsForConnectivity = false
        let session = URLSession(configuration: config, delegate: self, delegateQueue: .main)
        self.session = session
        let task = session.downloadTask(with: url)
        self.task = task
        task.resume()
        return true
    }

    func cancel() {
        userCancelled = true
        task?.cancel()
    }

    private func finish(_ result: PolarisIPADownloadResult) {
        let callback = onFinish
        task = nil
        onProgress = nil
        onFinish = nil
        session?.finishTasksAndInvalidate()
        session = nil
        endBackgroundKeepAlive()
        callback?(result)
    }

    func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didWriteData bytesWritten: Int64,
        totalBytesWritten: Int64,
        totalBytesExpectedToWrite: Int64
    ) {
        if !checkedInitialResponse {
            checkedInitialResponse = true
            if let reason = invalidResponseMessage(for: downloadTask.response) {
                rejectedResponseError = reason
                downloadTask.cancel()
                return
            }
        }
        let percent = totalBytesExpectedToWrite > 0
            ? min(100, Int(totalBytesWritten * 100 / totalBytesExpectedToWrite))
            : -1
        guard percent != lastPercent else { return }
        lastPercent = percent
        onProgress?(percent)
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        if let reason = invalidResponseMessage(for: downloadTask.response) {
            moveError = reason
            return
        }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("polaris-ipa-\(UUID().uuidString)", isDirectory: true)
        let target = dir.appendingPathComponent(fileName)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try FileManager.default.moveItem(at: location, to: target)
            movedFile = target
        } catch {
            moveError = error.localizedDescription
            try? FileManager.default.removeItem(at: dir)
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if let rejected = rejectedResponseError {
            finish(.failed(rejected))
            return
        }
        if let error = error as NSError? {
            if userCancelled || error.code == NSURLErrorCancelled {
                finish(.cancelled)
                return
            }
            if !didAttemptResume,
               let resumeData = error.userInfo[NSURLSessionDownloadTaskResumeData] as? Data,
               !resumeData.isEmpty,
               let activeSession = self.session {
                didAttemptResume = true
                checkedInitialResponse = false
                rejectedResponseError = nil
                let resumedTask = activeSession.downloadTask(withResumeData: resumeData)
                self.task = resumedTask
                resumedTask.resume()
                return
            }
            finish(.failed(error.localizedDescription))
            return
        }
        if let file = movedFile {
            finish(.completed(file))
        } else {
            finish(.failed(moveError ?? "Download failed"))
        }
    }
}
