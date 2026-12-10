import ExpoModulesCore
import Foundation
#if BUNNY_IOS_PASSWORD_RANGE_FIXTURE && targetEnvironment(simulator) && !DEBUG
import Security
#endif

public final class ApplicationHttpsModule: Module {
  private let transport = UrlSessionHttpsTransport()

  public func definition() -> ModuleDefinition {
    Name("ApplicationHttps")
    OnDestroy { transport.close() }

    Function("initializationOrigin") { UrlSessionHttpsTransport.initializationOrigin }

    #if BUNNY_HTTPS_URLSESSION_QUALIFICATION
    Function("qualificationProfile") { "standard-json-known-length-urlsession" }
    #endif

    Function("reserve") { (timeoutMs: Int) in
      self.transport.reserve(timeoutMs: timeoutMs)
    }
    Function("reservePasswordRange") { self.transport.reserve(timeoutMs: 2000, passwordRange: true) }
    Function("cancel") { (id: String) in
      self.transport.cancel(id: id)
    }
    AsyncFunction("execute") {
      (id: String, url: String, method: String, headers: [String: String], body: String?,
       limit: Int, promise: Promise) in
      self.transport.execute(id: id, url: url, method: method, headers: headers, body: body,
                             limit: limit, promise: promise)
    }
    AsyncFunction("executePasswordRange") { (id: String, prefix: String, promise: Promise) in
      self.transport.execute(id: id, url: prefix, method: "GET", headers: [:], body: nil,
                             limit: 131_072, passwordRange: true, promise: promise)
    }
    #if BUNNY_IOS_PASSWORD_RANGE_FIXTURE && targetEnvironment(simulator) && !DEBUG
    AsyncFunction("executeFixturePasswordRange") { (id: String, prefix: String, promise: Promise) in
      self.transport.execute(id: id, url: prefix, method: "GET", headers: [:], body: nil,
                             limit: 131_072, passwordRange: true, fixture: true, promise: promise)
    }
    Function("qualificationStoreAccessGroup") { (key: String) in
      self.qualificationStoreAccessGroup(key)
    }
    #endif
  }

  #if BUNNY_IOS_PASSWORD_RANGE_FIXTURE && targetEnvironment(simulator) && !DEBUG
  private func qualificationStoreAccessGroup(_ key: String) -> String? {
    guard Bundle.main.bundleIdentifier == "fr.bunnytalks.mobile.cryptoqualification",
          key.range(of: #"^signal_protocol_sqlite_key\.bunny-local-crypto-[a-f0-9]{64}\.db$"#,
                    options: .regularExpression) != nil else { return nil }
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "app:no-auth",
      kSecAttrAccount as String: Data(key.utf8),
      kSecAttrGeneric as String: Data(key.utf8),
      kSecReturnAttributes as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var attributes: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &attributes) == errSecSuccess,
          let item = attributes as? [String: Any],
          let group = item[kSecAttrAccessGroup as String] as? String,
          group.range(of: #"^([A-Z0-9]{10}\.)?fr\.bunnytalks\.mobile\.cryptoqualification$"#,
                      options: .regularExpression) != nil else { return nil }
    let forbiddenItem: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "bunny-qualification-isolation",
      kSecAttrAccount as String: key,
      kSecAttrAccessGroup as String: String(group.dropLast(".cryptoqualification".count)),
      kSecValueData as String: Data([0]),
    ]
    guard SecItemAdd(forbiddenItem as CFDictionary, nil) == errSecMissingEntitlement else { return nil }
    return group
  }
  #endif
}
