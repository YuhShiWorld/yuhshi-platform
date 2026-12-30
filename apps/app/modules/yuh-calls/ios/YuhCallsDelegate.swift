import ExpoModulesCore
import UIKit

/// Apple may start YuhShi only for a call: the door for calls has to stand before anything is drawn.
public class YuhCallsDelegate: ExpoAppDelegateSubscriber {
  public func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    CallCenter.shared.start()
    return true
  }
}
