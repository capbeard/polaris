import UIKit

// SwiftUI owns the window; never implement scene(_:openURLContexts:) here or it would
// take URL delivery away from App.swift's .onOpenURL.
// We only handle Home Screen Quick Actions (UIApplicationShortcutItem) for cold & warm starts.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        if let shortcutItem = connectionOptions.shortcutItem {
            _ = PolarisShortcutCenter.shared.handle(shortcutItem: shortcutItem)
        }
    }

    func windowScene(
        _ windowScene: UIWindowScene,
        performActionFor shortcutItem: UIApplicationShortcutItem,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let handled = PolarisShortcutCenter.shared.handle(shortcutItem: shortcutItem)
        completionHandler(handled)
    }
}
