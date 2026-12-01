package fr.bunnytalks.applicationhttps

import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ApplicationHttpsModule : Module() {
  private val calls = HttpsCalls()

  override fun definition() = ModuleDefinition {
    Name("ApplicationHttps")
    if (BuildConfig.STANDARD_JSON_QUALIFICATION) {
      Function("qualificationProfile") { "standard-json-known-length-okhttp" }
    }
    OnDestroy { calls.close() }
    // Reserve synchronously so cancellation can find the slot before Expo dispatches execute.
    Function("reserve") { timeoutMs: Int -> calls.reserve(timeoutMs) }
    Function("cancel") { id: String -> calls.stop(id, "network") }
    AsyncFunction("execute") {
        id: String, url: String, method: String, headers: Map<String, String>, body: String?,
        limit: Int, promise: Promise ->
      calls.execute(id, url, method, headers, body, limit) { promise.resolve(it) }
    }
  }
}
