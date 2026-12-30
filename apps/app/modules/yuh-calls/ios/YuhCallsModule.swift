import ExpoModulesCore

public class YuhCallsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("YuhCalls")
    Events("onRing", "onAnswer", "onDeclined", "onQuiet", "onOver", "onEnd", "onMute", "onSound", "onAddress")

    OnCreate {
      CallCenter.shared.tell = { [weak self] event, body in self?.sendEvent(event, body) }
    }
    OnDestroy {
      CallCenter.shared.tell = nil
    }

    Function("words") { (_: [String: String]) in }
    Function("now") { () -> [String: Any?] in
      let c = CallCenter.shared.now
      return ["ringing": c?.id, "named": c?.named ?? true, "answered": CallCenter.shared.takeAnswered(), "locked": false]
    }
    Function("stop") { (id: String?) in
      DispatchQueue.main.async { CallCenter.shared.stop(id) }
    }
    Function("quiet") {}
    Function("onCall") { (on: Bool) in
      if !on { DispatchQueue.main.async { CallCenter.shared.ended() } }
    }
    AsyncFunction("overLock") { (_: Bool) in }
    AsyncFunction("unlock") {}
    Function("mayFill") { true }
    Function("openFill") {}
    AsyncFunction("address") { () -> String? in CallCenter.shared.address }
    .runOnQueue(.main)
  }
}
