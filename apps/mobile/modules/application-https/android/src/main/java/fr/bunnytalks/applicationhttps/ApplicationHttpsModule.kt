package fr.bunnytalks.applicationhttps

import android.content.pm.PackageManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ApplicationHttpsModule : Module() {
  private val calls by lazy {
    val origin = appContext.reactContext?.let {
      it.packageManager.getApplicationInfo(it.packageName, PackageManager.GET_META_DATA)
        .metaData?.getString("BunnyApplicationHttpsOrigin")
    }
    HttpsCalls(approvedOrigin = origin)
  }

  override fun definition() = ModuleDefinition {
    Name("ApplicationHttps")
    if (BuildConfig.STANDARD_JSON_QUALIFICATION) {
      Function("qualificationProfile") { "standard-json-known-length-okhttp" }
    }
    OnDestroy { calls.close() }
    // Reserve synchronously so cancellation can find the slot before Expo dispatches execute.
    Function("reserve") { timeoutMs: Int -> calls.reserve(timeoutMs) }
    Function("reservePasswordRange") { calls.reserve(2_000, passwordRange = true) }
    Function("cancel") { id: String -> calls.stop(id, "network") }
    AsyncFunction("execute") {
        id: String, url: String, method: String, headers: Map<String, String>, body: String?,
        limit: Int, promise: Promise ->
      calls.execute(id, url, method, headers, body, limit) { promise.resolve(it) }
    }
    AsyncFunction("executePasswordRange") { id: String, prefix: String, promise: Promise ->
      calls.execute(id, prefix, "GET", emptyMap(), null, 131_072, passwordRange = true) {
        promise.resolve(it)
      }
    }
  }
}
