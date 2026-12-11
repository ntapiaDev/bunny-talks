import ExpoModulesCore
import Foundation

public final class ApplicationHttpsModule: Module {
  private let transport = UrlSessionHttpsTransport()

  public func definition() -> ModuleDefinition {
    Name("ApplicationHttps")
    OnDestroy { transport.close() }

    Function("initializationOrigin") { UrlSessionHttpsTransport.initializationOrigin }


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
    #endif
  }
}
