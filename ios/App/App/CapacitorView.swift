import SwiftUI
import UIKit
import WebKit
import Capacitor

final class PolarisBridgeViewController: CAPBridgeViewController {
    private var backgroundObserver: NSObjectProtocol?
    private var foregroundObserver: NSObjectProtocol?
    private var activeObserver: NSObjectProtocol?
    private var lastRecoveryAt: Date = .distantPast
    private var didEnterBackground = false

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(PolarisNativePlugin())
        installForegroundRecoveryObservers()
    }

    deinit {
        if let observer = backgroundObserver {
            NotificationCenter.default.removeObserver(observer)
        }
        if let observer = foregroundObserver {
            NotificationCenter.default.removeObserver(observer)
        }
        if let observer = activeObserver {
            NotificationCenter.default.removeObserver(observer)
        }
    }

    private func installForegroundRecoveryObservers() {
        guard backgroundObserver == nil else { return }

        backgroundObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.didEnterBackgroundNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.didEnterBackground = true
        }

        foregroundObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.willEnterForegroundNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.verifyWebViewAlive()
        }

        activeObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.didBecomeActiveNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            guard let self = self, self.didEnterBackground else { return }
            self.didEnterBackground = false
            self.verifyWebViewAlive()
        }
    }

    private func triggerRecoveryReload(_ webView: WKWebView) {
        let now = Date()
        guard now.timeIntervalSince(lastRecoveryAt) > 2.5 else { return }
        lastRecoveryAt = now
        webView.reload()
    }

    private func nudgeCompositorRepaint(_ webView: WKWebView) {
        webView.setNeedsLayout()
        webView.setNeedsDisplay()
        webView.scrollView.setNeedsLayout()
        webView.scrollView.setNeedsDisplay()
        // Lightweight non-destructive repaint kick for iOS WKWebView blank GPU tiles on resume.
        webView.evaluateJavaScript(
            "try{window.dispatchEvent(new Event('resize'));}catch(e){}",
            completionHandler: nil
        )
    }

    private func verifyWebViewAlive() {
        guard let webView = bridge?.webView else { return }

        // If the WebContent process was terminated while backgrounded, url may be nil.
        if webView.url == nil {
            triggerRecoveryReload(webView)
            return
        }

        nudgeCompositorRepaint(webView)

        var resolved = false
        let watchdog = DispatchWorkItem { [weak self, weak webView] in
            guard !resolved, let self = self, let webView = webView else { return }
            resolved = true
            // Hung WebContent process: force reload to unfreeze touches & compositor.
            self.triggerRecoveryReload(webView)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2, execute: watchdog)

        webView.evaluateJavaScript(
            "(function(){return document.body&&document.body.children.length>0?1:0;})()"
        ) { [weak self, weak webView] result, error in
            watchdog.cancel()
            guard !resolved, let self = self, let webView = webView else { return }
            resolved = true
            if error != nil {
                self.triggerRecoveryReload(webView)
                return
            }
            if let alive = result as? Int, alive == 0 {
                self.triggerRecoveryReload(webView)
            }
        }
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        PolarisBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
