import AVFoundation
import CallKit
import Foundation
import PushKit
import UIKit

/**
 * A YuhGo or G-YuhGo on an iPhone, also with YuhShi closed and the phone locked (registers/calls.v1.json incoming).
 * Apple wakes YuhShi for a call only if it is shown at once on the iPhone's own call screen, so that is where it rings:
 * with the caller's name if the person chose names, never a number, and never in the iPhone's list of recent calls.
 */
final class CallCenter: NSObject, PKPushRegistryDelegate, CXProviderDelegate {
  static let shared = CallCenter()

  struct Coming {
    let id: String
    let uuid: UUID
    let ticket: String
    let named: Bool
  }

  private(set) var now: Coming?
  /// The call that is on: shown to the iPhone until it ends.
  private var on: (id: String, uuid: UUID)?
  private var answeredId: String?
  private var registry: PKPushRegistry?
  private(set) var address: String?
  private var looks: Timer?
  var tell: ((String, [String: Any]) -> Void)?

  /// Apple doesn't allow its call screen for apps in mainland China: there the ordinary alert rings.
  static var allowed: Bool { Locale.current.region?.identifier != "CN" }

  private lazy var provider: CXProvider = {
    let c = CXProviderConfiguration()
    c.supportsVideo = true
    c.maximumCallGroups = 1
    c.maximumCallsPerCallGroup = 1
    c.supportedHandleTypes = [.generic]
    c.includesCallsInRecents = false
    if let icon = UIImage(named: "YuhCallIcon") { c.iconTemplateImageData = icon.pngData() }
    let p = CXProvider(configuration: c)
    p.setDelegate(self, queue: .main)
    return p
  }()
  private let controller = CXCallController(queue: .main)

  func start() {
    guard CallCenter.allowed, registry == nil else { return }
    let r = PKPushRegistry(queue: .main)
    r.delegate = self
    r.desiredPushTypes = [.voIP]
    registry = r
  }

  // MARK: Apple's address for calls, and a call coming in

  func pushRegistry(_ registry: PKPushRegistry, didUpdate credentials: PKPushCredentials, for type: PKPushType) {
    address = credentials.token.map { String(format: "%02x", $0) }.joined()
    tell?("onAddress", ["address": address ?? ""])
  }

  func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
    address = nil
  }

  func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload, for type: PKPushType, completion: @escaping () -> Void) {
    let call = payload.dictionaryPayload["call"] as? [String: Any] ?? [:]
    let id = call["id"] as? String ?? UUID().uuidString
    let named = call["named"] as? Bool ?? false
    let name = call["name"] as? String ?? ""
    let c = Coming(id: id, uuid: UUID(), ticket: call["ticket"] as? String ?? "", named: named)
    let u = CXCallUpdate()
    u.remoteHandle = CXHandle(type: .generic, value: named && !name.isEmpty ? name : "YuhShi")
    u.localizedCallerName = named && !name.isEmpty ? name : "YuhShi"
    u.hasVideo = true
    u.supportsHolding = false
    u.supportsGrouping = false
    u.supportsUngrouping = false
    u.supportsDTMF = false
    // It must be shown before anything else is asked, or Apple stops waking YuhShi.
    provider.reportNewIncomingCall(with: c.uuid, update: u) { [weak self] error in
      defer { completion() }
      guard let self else { return }
      // Do Not Disturb or a blocked caller: the iPhone keeps it quiet, and nobody is told.
      if error != nil { return }
      let until = (call["until"] as? Double ?? 0) / 1000
      if until <= Date().timeIntervalSince1970 || id == self.on?.id {
        self.provider.reportCall(with: c.uuid, endedAt: nil, reason: .unanswered)
        return
      }
      self.now = c
      self.tell?("onRing", ["id": c.id])
      self.watch(c, until: until)
    }
  }

  /// Every two seconds while it rings: over, or answered on another device.
  private func watch(_ c: Coming, until: Double) {
    looks?.invalidate()
    looks = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] t in
      guard let self, self.now?.id == c.id else { return t.invalidate() }
      if Date().timeIntervalSince1970 > until { return self.over(c.id, answeredElsewhere: false) }
      Server.ask("state", c.ticket) { answer in
        guard self.now?.id == c.id, let answer, answer["ringing"] as? Bool == false else { return }
        self.over(c.id, answeredElsewhere: answer["answered"] as? Bool == true)
      }
    }
  }

  private func over(_ id: String, answeredElsewhere: Bool) {
    guard let c = now, c.id == id else { return }
    now = nil
    looks?.invalidate()
    provider.reportCall(with: c.uuid, endedAt: nil, reason: answeredElsewhere ? .answeredElsewhere : .remoteEnded)
    tell?("onOver", ["id": id])
  }

  // MARK: What the app says

  /// Answered, declined or over in YuhShi itself.
  func stop(_ id: String?) {
    guard let c = now, id == nil || id == c.id else { return }
    now = nil
    looks?.invalidate()
    provider.reportCall(with: c.uuid, endedAt: nil, reason: .answeredElsewhere)
  }

  /// The call that is on ended, or was left.
  func ended() {
    guard let o = on else { return }
    on = nil
    controller.request(CXTransaction(action: CXEndCallAction(call: o.uuid))) { [weak self] error in
      if error != nil { self?.provider.reportCall(with: o.uuid, endedAt: nil, reason: .remoteEnded) }
    }
  }

  func takeAnswered() -> String? {
    defer { answeredId = nil }
    return answeredId
  }

  var isOn: Bool { on != nil }

  // MARK: What the person does on the iPhone's call screen

  func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
    guard let c = now, c.uuid == action.callUUID else { return action.fail() }
    now = nil
    looks?.invalidate()
    on = (c.id, c.uuid)
    answeredId = c.id
    tell?("onAnswer", ["id": c.id])
    action.fulfill()
  }

  func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    if let c = now, c.uuid == action.callUUID {
      now = nil
      looks?.invalidate()
      tell?("onDeclined", ["id": c.id])
      Server.ask("decline", c.ticket) { _ in }
    } else if let o = on, o.uuid == action.callUUID {
      on = nil
      tell?("onEnd", ["id": o.id])
    }
    action.fulfill()
  }

  func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
    tell?("onMute", ["muted": action.isMuted])
    action.fulfill()
  }

  /// The iPhone hands the sound over only now: before, the call would stay silent.
  func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
    tell?("onSound", ["on": true])
  }

  func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
    tell?("onSound", ["on": false])
  }

  func providerDidReset(_ provider: CXProvider) {
    now = nil
    if let o = on { tell?("onEnd", ["id": o.id]) }
    on = nil
  }
}

/// YuhShi's server, asked with the ring's own ticket: nothing of the account is needed or kept here.
enum Server {
  static func ask(_ what: String, _ ticket: String, tries: Int = 3, done: @escaping ([String: Any]?) -> Void) {
    guard let base = Bundle.main.object(forInfoDictionaryKey: "YuhShiServer") as? String, let url = URL(string: "\(base)/v1/ring/\(what)") else { return done(nil) }
    var r = URLRequest(url: url, timeoutInterval: 5)
    r.httpMethod = "POST"
    r.setValue("application/json", forHTTPHeaderField: "content-type")
    r.httpBody = try? JSONSerialization.data(withJSONObject: ["ticket": ticket])
    URLSession.shared.dataTask(with: r) { data, response, _ in
      let code = (response as? HTTPURLResponse)?.statusCode ?? 0
      let body = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
      DispatchQueue.main.async {
        if what == "decline", code == 0 || code >= 500, tries > 1 {
          DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { ask(what, ticket, tries: tries - 1, done: done) }
        } else {
          done(code == 200 ? body : nil)
        }
      }
    }.resume()
  }
}
