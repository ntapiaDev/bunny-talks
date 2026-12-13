package fr.bunnytalks.applicationhttps

import okhttp3.Call
import okhttp3.Callback
import okhttp3.Connection
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Timeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.EOFException
import java.io.IOException
import java.io.InterruptedIOException
import java.net.InetSocketAddress
import java.net.Proxy
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.SSLHandshakeException

class HttpsCallsTest {
  private val url = "https://example.invalid/v1/session"
  private val headers = mapOf("Authorization" to "Bearer fixture-only")
  private val eof = IOException(EOFException())
  private val connection = object : Connection {
    override fun protocol() = Protocol.HTTP_1_1
    override fun route() = error("Unused")
    override fun socket() = error("Unused")
    override fun handshake() = null
  }

  private class ManualCall(private val request: Request) : Call {
    lateinit var callback: Callback
    private val timeout = Timeout()
    private var cancelled = false
    var beforeCancel: () -> Unit = {}
    override fun request() = request
    override fun timeout() = timeout
    override fun isCanceled() = cancelled
    override fun cancel() {
      beforeCancel()
      cancelled = true
    }
    override fun isExecuted() = ::callback.isInitialized
    override fun enqueue(responseCallback: Callback) { callback = responseCallback }
    override fun execute(): Response = error("Unused")
    override fun clone(): Call = error("Unused")

    fun response(status: Int) = Response.Builder().request(request)
      .protocol(Protocol.HTTP_1_1).code(status).message("Fixture")
      .header("Content-Length", "2").body("{}".toResponseBody()).build()
  }

  private fun written(call: Call): SessionHeaderRead {
    val read = requireNotNull(call.request().tag(SessionHeaderRead::class.java))
    read.connectionAcquired(call, connection)
    read.requestHeadersEnd(call, call.request())
    return read
  }

  private fun failOnHeaders(call: ManualCall) {
    written(call).responseFailed(call, eof)
    call.callback.onFailure(call, eof)
  }

  @Test fun onlyExplicitSessionGetIsTrackedAndRetryHasItsOwnEmissionGuard() {
    val client = HttpsClient.create()
    fun request(path: String, method: String, headers: Map<String, String>) =
      HttpsClient.request("https://example.invalid$path", method, headers, null, "https://example.invalid")
    val first = request("/v1/session", "GET", headers)
    assertNotNull(first.tag(SessionHeaderRead::class.java))
    assertNull(request("/v1/session", "GET", emptyMap()).tag(SessionHeaderRead::class.java))
    assertNull(request("/v1/session", "GET", mapOf("Authorization" to "Basic fixture")).tag(SessionHeaderRead::class.java))
    assertNull(request("/v1/other", "GET", headers).tag(SessionHeaderRead::class.java))
    assertNull(request("/v1/session", "DELETE", headers).tag(SessionHeaderRead::class.java))
    assertNull(request("/v1/session", "POST", headers).tag(SessionHeaderRead::class.java))
    val retry = HttpsClient.newCall(client, first) { true }.request()
    assertEquals(first.url, retry.url)
    assertEquals(first.headers, retry.headers)
    assertEquals(first.method, retry.method)
    assertNotSame(first.tag(AtomicBoolean::class.java), retry.tag(AtomicBoolean::class.java))
    assertNull(retry.tag(SessionHeaderRead::class.java))
    assertFalse(client.retryOnConnectionFailure)
  }

  @Test fun requiresTypedResponseFailureBeforeAnyCompleteHeadersOnReusedConnection() {
    fun call() = ManualCall(HttpsClient.request(url, "GET", headers, null, "https://example.invalid"))
    val eligible = call()
    val read = written(eligible)
    assertFalse(read.eligible(eof))
    read.responseFailed(eligible, eof)
    assertTrue(read.eligible(eof))
    assertFalse(read.eligible(SSLHandshakeException("fixture").apply { initCause(EOFException()) }))

    val fresh = call()
    fresh.request().tag(SessionHeaderRead::class.java)!!
      .connectStart(fresh, InetSocketAddress.createUnresolved("example.invalid", 443), Proxy.NO_PROXY)
    written(fresh).apply {
      responseFailed(fresh, eof)
      assertFalse(eligible(eof))
    }

    val unauthorized = call()
    written(unauthorized).apply {
      unauthorized.response(401).use { responseHeadersEnd(unauthorized, it) }
      responseFailed(unauthorized, eof)
      assertFalse(eligible(eof))
    }

    val writeFailure = call()
    written(writeFailure).apply {
      requestFailed(writeFailure, eof)
      responseFailed(writeFailure, eof)
      assertFalse(eligible(eof))
    }
  }

  @Test fun replacementUsesOriginalBudgetAndSlotAndIgnoresLateCallbacks() {
    val attempts = mutableListOf<ManualCall>()
    val outcomes = mutableListOf<Map<String, Any?>>()
    val owner = HttpsCalls(approvedOrigin = "https://example.invalid", newCall = { req, authorizeRetry ->
      assertEquals(attempts.isNotEmpty(), authorizeRetry != null)
      ManualCall(req).also(attempts::add)
    })
    try {
      val id = owner.reserve(5000)!!
      owner.execute(id, url, "GET", headers, null, 32, resolve = outcomes::add)
      val first = attempts.single()
      val other = owner.reserve(5000)!!
      assertNull(owner.reserve(5000))
      failOnHeaders(first)
      val second = attempts[1]
      assertEquals(first.timeout().deadlineNanoTime(), second.timeout().deadlineNanoTime())
      assertNull(owner.reserve(5000))
      first.callback.onFailure(first, eof)
      first.callback.onResponse(first, first.response(200))
      assertTrue(outcomes.isEmpty())
      second.callback.onFailure(second, eof)
      second.callback.onFailure(second, eof)
      assertEquals(2, attempts.size)
      assertEquals(listOf(failure("network")), outcomes)
      owner.stop(other, "network")
    } finally {
      owner.close()
    }
  }

  @Test fun cancellationExpiryAndCloseAtHandoffCannotEmitAgain() {
    for (boundary in listOf("cancel-before", "expire-before", "close-before", "expire-during",
      "cancel-after", "expire-after", "close-after")) {
      val attempts = mutableListOf<ManualCall>()
      val outcomes = mutableListOf<Map<String, Any?>>()
      var now = 0L
      fun expire() { now = TimeUnit.SECONDS.toNanos(6) }
      val owner = HttpsCalls(approvedOrigin = "https://example.invalid", now = { now }, newCall = { request, authorizeRetry ->
        if (authorizeRetry != null && boundary == "expire-during") expire()
        ManualCall(request).also(attempts::add)
      })
      try {
        val id = owner.reserve(5000)!!
        owner.execute(id, url, "GET", headers, null, 32, resolve = outcomes::add)
        val first = attempts.single()
        if (boundary == "cancel-before") owner.stop(id, "network")
        if (boundary == "expire-before") expire()
        if (boundary == "close-before") owner.close()
        failOnHeaders(first)
        if (boundary.endsWith("-after")) {
          val second = attempts[1]
          assertEquals(first.timeout().deadlineNanoTime(), second.timeout().deadlineNanoTime())
          when (boundary) {
            "cancel-after" -> owner.stop(id, "network")
            "expire-after" -> { expire(); owner.stop(id, "timeout") }
            "close-after" -> owner.close()
          }
          assertTrue(boundary, second.isCanceled())
          second.callback.onFailure(second, eof)
        } else if (boundary == "expire-during") {
          assertFalse(attempts[1].isExecuted())
        } else {
          assertEquals(boundary, 1, attempts.size)
        }
        when {
          boundary.startsWith("close") -> assertTrue(boundary, outcomes.isEmpty())
          boundary.startsWith("expire") -> assertEquals(boundary, listOf(failure("timeout")), outcomes)
          else -> assertEquals(boundary, listOf(failure("network")), outcomes)
        }
      } finally {
        owner.close()
      }
    }
  }

  @Test fun stopAndCloseContendingWithHandoffCancelTheReplacement() {
    for (close in listOf(false, true)) {
      val workers = Executors.newFixedThreadPool(2)
      val creating = CountDownLatch(1)
      val release = CountDownLatch(1)
      val stopping = CountDownLatch(1)
      val attempts = mutableListOf<ManualCall>()
      val outcomes = mutableListOf<Map<String, Any?>>()
      val owner = HttpsCalls(approvedOrigin = "https://example.invalid", newCall = { request, authorizeRetry ->
        if (authorizeRetry != null) {
          creating.countDown()
          check(release.await(2, TimeUnit.SECONDS))
        }
        ManualCall(request).also(attempts::add)
      })
      try {
        val id = owner.reserve(5000)!!
        owner.execute(id, url, "GET", headers, null, 32, resolve = outcomes::add)
        val first = attempts.single()
        val firstCompletion = workers.submit { failOnHeaders(first) }
        assertTrue(creating.await(2, TimeUnit.SECONDS))
        val stop = workers.submit {
          stopping.countDown()
          if (close) owner.close() else owner.stop(id, "network")
        }
        assertTrue(stopping.await(2, TimeUnit.SECONDS))
        release.countDown()
        firstCompletion.get(2, TimeUnit.SECONDS)
        stop.get(2, TimeUnit.SECONDS)
        val second = attempts[1]
        assertTrue(second.isCanceled())
        second.callback.onFailure(second, eof)
        assertEquals(2, attempts.size)
        assertEquals(if (close) emptyList() else listOf(failure("network")), outcomes)
      } finally {
        release.countDown()
        owner.close()
        workers.shutdownNow()
      }
    }
  }

  @Test fun anAlreadyStoppedSlotDeniesEmissionBeforeOkHttpCancellationIsVisible() {
    val client = HttpsClient.create()
    for (boundary in listOf("stop", "close", "deadline", "live")) {
      var now = 0L
      val attempts = mutableListOf<ManualCall>()
      val results = mutableListOf<Map<String, Any?>>()
      val owner = HttpsCalls(client, approvedOrigin = "https://example.invalid", now = { now }, newCall = { request, authorizeRetry ->
        ManualCall(HttpsClient.newCall(client, request, authorizeRetry).request()).also(attempts::add)
      })
      try {
        val id = owner.reserve(5000)!!
        owner.execute(id, url, "GET", headers, null, 32, resolve = results::add)
        failOnHeaders(attempts.single())
        val retry = attempts[1]
        fun denied() {
          assertFalse(retry.isCanceled())
          assertThrows(InterruptedIOException::class.java) {
            HttpsClient.authorizeEmission(retry, retry.request())
          }
        }
        when (boundary) {
          "stop", "close" -> {
            retry.beforeCancel = ::denied
            if (boundary == "stop") owner.stop(id, "network") else owner.close()
            retry.beforeCancel = {}
            assertTrue(retry.isCanceled())
          }
          "deadline" -> {
            now = TimeUnit.SECONDS.toNanos(5)
            denied()
          }
          else -> {
            HttpsClient.authorizeEmission(retry, retry.request())
            assertThrows(IOException::class.java) {
              HttpsClient.authorizeEmission(retry, retry.request())
            }
          }
        }
        retry.callback.onFailure(retry, IOException())
        assertEquals(2, attempts.size)
        assertEquals(
          when (boundary) {
            "close" -> emptyList()
            "deadline" -> listOf(failure("timeout"))
            else -> listOf(failure("network"))
          },
          results,
        )
      } finally {
        owner.close()
      }
    }
  }
}
