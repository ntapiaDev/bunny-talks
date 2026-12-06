package fr.bunnytalks.qualification

import android.app.Application
import android.os.Process
import android.os.SystemClock
import android.os.Trace
import android.util.Base64
import android.util.Log
import androidx.test.platform.app.InstrumentationRegistry
import com.facebook.react.PackageList
import com.facebook.react.bridge.JSBundleLoader
import com.facebook.react.bridge.JavaOnlyArray
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReactContext
import com.facebook.react.common.annotations.FrameworkAPI
import com.facebook.react.common.annotations.UnstableReactNativeAPI
import com.facebook.react.defaults.DefaultComponentsRegistry
import com.facebook.react.defaults.DefaultReactHostDelegate
import com.facebook.react.defaults.DefaultTurboModuleManagerDelegate
import com.facebook.react.fabric.ComponentFactory
import com.facebook.react.interfaces.TaskInterface
import com.facebook.react.runtime.ReactHostImpl
import expo.modules.adapters.react.NativeModulesProxy
import expo.modules.kotlin.KotlinInteropModuleRegistry
import expo.modules.kotlin.Promise
import kotlinx.coroutines.launch
import org.json.JSONObject
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit.MILLISECONDS
import java.util.concurrent.TimeUnit.NANOSECONDS
import java.util.concurrent.TimeUnit.SECONDS

@OptIn(UnstableReactNativeAPI::class, FrameworkAPI::class)
class Argon2ContextsTest {
  private val instrumentation = InstrumentationRegistry.getInstrumentation()
  private val target = instrumentation.targetContext.applicationContext as Application
  private val options = InstrumentationRegistry.getArguments()
  private val vector = instrumentation.context.assets.open("password-derivation-v1.json")
    .bufferedReader(Charsets.UTF_8).use { JSONObject(it.readText()) }
  private val root = encode(vector.getString("root").chunked(2).map { it.toInt(16).toByte() }.toByteArray())
  private val password = encode(vector.getString("password").toByteArray(Charsets.UTF_8))
  private val salt = encode(Base64.decode(vector.getString("salt"), Base64.URL_SAFE))

  @Test
  fun calibrate() {
    checkTarget()
    Host("A").use { host ->
      val owner = host.start()
      derive(owner, "calibration").await().requireConforming()
      host.destroy(owner)
    }
  }

  @Test
  fun admissionAcrossContexts() = observeContexts(replacement = false)

  @Test
  fun replacementDuringDerivation() = observeContexts(replacement = true)

  private fun observeContexts(replacement: Boolean) {
    checkTarget()
    val delayText = options.getString("probeDelayMs")
    val delayMs = if (delayText == null) 0L else requireNotNull(delayText.toLongOrNull())
    require(delayMs in 0L..250L)
    val skipFirstProbe = options.getString("skipFirstProbe") == "true"
    Host("A").use { ownerHost ->
      Host(if (replacement) "C" else "B").use { contenderHost ->
        val owner = ownerHost.start()
        val prepared = if (replacement) null else contenderHost.start().also { owner.checkDistinct(it) }
        if (prepared != null && skipFirstProbe) mark("B/preDestroyProbeOmitted")
        derive(owner, "owner").use { active ->
          val probeAt = active.submitted.await() + MILLISECONDS.toNanos(delayMs)
          val remaining = probeAt - SystemClock.elapsedRealtimeNanos()
          if (remaining > 0) NANOSECONDS.sleep(remaining)
          if (prepared != null && !skipFirstProbe) {
            val before = derive(prepared, "beforeDestroy").await()
            if (!before.isBusy()) active.await().requireConforming()
            assumeTrue("INCONCLUSIVE: pre-destruction probe missed the admission window", before.isBusy())
          }
          ownerHost.destroy(owner)
          val contender = prepared ?: contenderHost.start().also { owner.checkDistinct(it) }
          val after = derive(contender, "afterDestroy").await()
          val finished = active.await().also { it.requireConforming() }
          assumeTrue(
            "INCONCLUSIVE: no refusal before the owner's native callback after destruction",
            after.isBusy() && after.time < finished.time,
          )
          if (!replacement) derive(contender, "readmission").await().requireConforming()
          mark("${contender.id}/awaitingTraceReview")
        }
      }
    }
  }

  private fun checkTarget() {
    check(target.packageName == "fr.bunnytalks.mobile.cryptoinitialization")
    check(Application.getProcessName() == target.packageName)
    check(Trace.isEnabled()) { "Start the app-scoped Perfetto capture before instrumentation" }
    mark("run")
  }

  private fun derive(context: Endpoint, request: String): Pending {
    val label = "${context.id}/$request"
    val args = JavaOnlyArray.of(JavaOnlyMap.of(
      "passwordBase64", password, "saltBase64", salt, "type", 2.0, "version", 19.0,
      "memory", 65536.0, "iterations", 3.0, "parallelism", 4.0, "hashLength", 32.0,
    ))
    val pending = Pending()
    val job = context.registry.appContext.modulesQueue.launch {
      mark("$label/call")
      context.registry.callMethod("ExpoArgon2", "hashRaw", args, object : Promise {
        override fun resolve(value: Any?) = settle(if (value == root) "conforming" else "mismatch")

        override fun reject(code: String?, message: String?, cause: Throwable?) =
          settle(if (code == "ERR_ARGON2_BUSY") "busy" else "otherRejection")

        private fun settle(status: String) {
          check(pending.response.complete(Response(status, mark("$label/$status"))))
        }
      })
      pending.submitted.complete(mark("$label/dispatched"))
    }
    job.invokeOnCompletion { error ->
      if (error != null) {
        pending.submitted.completeExceptionally(error)
        pending.response.completeExceptionally(error)
      }
    }
    return pending
  }

  private inner class Host(private val id: String) : AutoCloseable {
    private val executor = Executors.newSingleThreadExecutor()
    private val components = ComponentFactory().also { DefaultComponentsRegistry.register(it) }
    private val host = ReactHostImpl(
      target,
      DefaultReactHostDelegate(
        jsMainModulePath = "index",
        jsBundleLoader = JSBundleLoader.createAssetLoader(target, "assets://index.android.bundle", true),
        reactPackages = PackageList(target).packages,
        turboModuleManagerDelegateBuilder = DefaultTurboModuleManagerDelegate.Builder(),
      ),
      components,
      bgExecutor = executor,
      allowPackagerServerAccess = false,
      useDevSupport = false,
    )
    private var destruction: TaskInterface<Void>? = null

    fun start(): Endpoint {
      mark("$id/start")
      host.start().awaitSuccess()
      val react = checkNotNull(host.currentReactContext)
      val ready = CompletableFuture<Endpoint>()
      check(react.runOnJSQueueThread {
        try {
          val proxy = react.getNativeModule("NativeUnimoduleProxy") as NativeModulesProxy
          checkNotNull(proxy.constants)
          val registry = proxy.kotlinInteropModuleRegistry
          val module = checkNotNull(registry.appContext.registry.getModule("ExpoArgon2"))
          check(module.javaClass.name == "expo.modules.argon2.ExpoArgon2Module")
          val runtime = checkNotNull(react.javaScriptContextHolder).get()
          check(runtime != 0L)
          mark("$id/ready")
          ready.complete(Endpoint(id, react, runtime, registry, module))
        } catch (error: Exception) {
          ready.completeExceptionally(error)
        }
      })
      return ready.await()
    }

    fun destroy(endpoint: Endpoint) {
      mark("$id/destroyRequested")
      destroyHost()
      check(host.currentReactContext == null)
      check(!endpoint.registry.hasModule("ExpoArgon2")) { "Expo AppContext was not invalidated" }
      mark("$id/destroyed")
    }

    private fun destroyHost() {
      val task = destruction ?: host.destroy("J1-E qualification", null).also { destruction = it }
      task.awaitSuccess()
    }

    override fun close() {
      try {
        destroyHost()
      } finally {
        executor.shutdown()
      }
    }
  }

  private data class Endpoint(
    val id: String,
    val react: ReactContext,
    val runtime: Long,
    val registry: KotlinInteropModuleRegistry,
    val module: Any,
  ) {
    fun checkDistinct(other: Endpoint) {
      check(react !== other.react && registry.appContext !== other.registry.appContext)
      check(module !== other.module && module.javaClass === other.module.javaClass)
      check(module.javaClass.classLoader === other.module.javaClass.classLoader)
      // The allocator can reuse the address after A's runtime is destroyed.
      if (other.id == "B") check(runtime != other.runtime)
    }
  }

  private class Pending : AutoCloseable {
    val submitted = CompletableFuture<Long>()
    val response = CompletableFuture<Response>()
    fun await() = response.await()
    // Keep draining the native callback when the scenario exits before its last step.
    override fun close() = await().requireConforming()
  }

  private data class Response(val status: String, val time: Long) {
    fun requireConforming() = check(status == "conforming") { "Native vector result: $status" }
    fun isBusy(): Boolean {
      check(status == "busy" || status == "conforming") { "Unexpected contender result: $status" }
      return status == "busy"
    }
  }

  private companion object {
    fun <T> CompletableFuture<T>.await(): T = get(15, SECONDS)

    fun TaskInterface<Void>.awaitSuccess() {
      check(waitForCompletion(15, SECONDS) && !isCancelled() && !isFaulted()) {
        "ReactHost task did not succeed: ${getError()?.javaClass?.simpleName}"
      }
    }

    fun encode(bytes: ByteArray): String = Base64.encodeToString(bytes, Base64.NO_WRAP)

    fun mark(event: String): Long {
      val time = SystemClock.elapsedRealtimeNanos()
      Trace.beginSection("J1E/$event")
      Trace.endSection()
      Log.i("BunnyArgon2Contexts", "pid=${Process.myPid()} bootNs=$time event=$event")
      return time
    }
  }
}
