package fr.bunnytalks.applicationhttps

import okhttp3.Authenticator
import okhttp3.Call
import okhttp3.ConnectionPool
import okhttp3.CookieJar
import okhttp3.EventListener
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import java.io.InterruptedIOException
import java.net.Proxy
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

internal fun failure(kind: String): Map<String, Any?> = mapOf("ok" to false, "kind" to kind)

internal object HttpsClient {
  private val methods = setOf("GET", "POST", "DELETE")
  private val allowedHeaders = setOf("accept", "authorization", "content-type")
  private val bearer = Regex("Bearer [A-Za-z0-9._~-]{1,512}")
  private val servicePath = Regex("/v1/[a-z0-9-]+(?:/[a-z0-9-]+)*")
  private val sha1Prefix = Regex("[A-F0-9]{5}")
  private object PasswordRange
  private class RetriedRead(val authorize: (Call) -> Boolean)
  private const val FIXTURE_ROOT = "/v1/https-qualification/standard-json"
  private val fixtureRetryPaths = if (BuildConfig.STANDARD_JSON_RETRY_QUALIFICATION) setOf(
    "$FIXTURE_ROOT/idle/idle-expired-bearer/get",
    "$FIXTURE_ROOT/retry/loss-get", "$FIXTURE_ROOT/retry/loss-get-always",
    "$FIXTURE_ROOT/retry/loss-get-cancel", "$FIXTURE_ROOT/retry/timeout",
    "$FIXTURE_ROOT/retry/challenge", "$FIXTURE_ROOT/retry/truncated-401",
    "$FIXTURE_ROOT/retry/truncated-body",
    "$FIXTURE_ROOT/retry/redirect", "$FIXTURE_ROOT/retry/tls-untrusted",
    "$FIXTURE_ROOT/retry/tls-wrong-name",
  ) else emptySet()

  fun create(): OkHttpClient = OkHttpClient.Builder()
    .followRedirects(false)
    .followSslRedirects(false)
    .cookieJar(CookieJar.NO_COOKIES)
    .authenticator(Authenticator.NONE)
    .proxyAuthenticator(Authenticator.NONE)
    .proxy(Proxy.NO_PROXY)
    .cache(null)
    .retryOnConnectionFailure(false)
    .connectionPool(ConnectionPool(5, 30, TimeUnit.SECONDS))
    .eventListenerFactory { call -> call.request().tag(SessionHeaderRead::class.java) ?: EventListener.NONE }
    // A single native total deadline owns all phases.
    .connectTimeout(0, TimeUnit.MILLISECONDS)
    .readTimeout(0, TimeUnit.MILLISECONDS)
    .writeTimeout(0, TimeUnit.MILLISECONDS)
    .addNetworkInterceptor { chain ->
      val request = chain.request()
      authorizeEmission(chain.call(), request)
      val response = chain.proceed(request)
      // OkHttp can follow an immediate 503 even with retryOnConnectionFailure(false).
      // Retry-After is outside the transport's response envelope.
      if (response.code == 503) response.newBuilder().removeHeader("Retry-After").build()
      else response
    }
    .build()

  fun request(
    url: String, method: String, headers: Map<String, String>, body: String?, approvedOrigin: String?,
  ): Request {
    require(method in methods && (method == "POST" || body == null))
    val target = url.toHttpUrl()
    require(target.isHttps && target.username.isEmpty() && target.password.isEmpty() &&
            target.fragment == null && target.query == null)
    val builder = Request.Builder().url(target)
    for ((name, value) in headers) {
      require(name.lowercase(Locale.ROOT) in allowedHeaders)
      builder.header(name, value)
    }
    builder.header("Cache-Control", "no-store")
    if (BuildConfig.STANDARD_JSON_QUALIFICATION) {
      require(target.host == "10.0.2.2" && target.port in 29443..29447 &&
              target.encodedPath.startsWith("$FIXTURE_ROOT/"))
    } else {
      val origin = approvedOrigin?.toHttpUrlOrNull()
      require(origin != null && origin.isHttps && origin.encodedPath == "/" &&
              origin.query == null && origin.fragment == null && origin.username.isEmpty() &&
              origin.password.isEmpty() && target.host == origin.host && target.port == origin.port &&
              target.host.trimEnd('.') != "api.pwnedpasswords.com" &&
              (target.encodedPath.matches(servicePath) ||
               (method == "GET" && target.encodedPath == "/health/live" && headers.keys.none { it.equals("Authorization", true) })))
    }
    // An explicit request header disables OkHttp's transparent gzip decoder.
    builder.header("Accept-Encoding", "identity")
    val request = builder
      .tag(AtomicBoolean::class.java, AtomicBoolean())
      .method(method, if (method == "POST") (body ?: "").toByteArray().toRequestBody() else null)
      .build()
    val authorization = request.header("Authorization")
    val session = if (BuildConfig.STANDARD_JSON_QUALIFICATION)
      target.encodedPath in fixtureRetryPaths && authorization == "Bearer fixture-only"
    else target.encodedPath == "/v1/session" && authorization?.matches(bearer) == true
    return if (method == "GET" && session)
      request.newBuilder().tag(SessionHeaderRead::class.java, SessionHeaderRead()).build()
    else request
  }

  fun passwordRange(prefix: String): Request {
    require(prefix.matches(sha1Prefix))
    return Request.Builder().url("https://api.pwnedpasswords.com/range/$prefix")
      .header("Add-Padding", "true").header("Cache-Control", "no-store")
      .header("Accept-Encoding", "identity")
      .tag(AtomicBoolean::class.java, AtomicBoolean())
      .tag(PasswordRange::class.java, PasswordRange)
      .build()
  }

  fun authorizeEmission(call: Call, request: Request) {
    val sent = request.tag(AtomicBoolean::class.java) ?: throw IOException()
    if (!sent.compareAndSet(false, true)) throw IOException()
    if (request.tag(RetriedRead::class.java)?.authorize?.invoke(call) == false)
      throw InterruptedIOException()
  }

  fun newCall(client: OkHttpClient, request: Request, authorizeRetry: ((Call) -> Boolean)?): Call {
    if (authorizeRetry == null) return client.newCall(request)
    val retry = request.newBuilder()
      .tag(AtomicBoolean::class.java, AtomicBoolean())
      .tag(SessionHeaderRead::class.java, null)
      .tag(RetriedRead::class.java, RetriedRead(authorizeRetry))
      .build()
    return client.newBuilder().connectionPool(ConnectionPool(0, 5, TimeUnit.MINUTES))
      .build().newCall(retry)
  }

  fun read(call: Call, response: Response, limit: Int): Map<String, Any?> = response.use {
    try {
      if (it.code in 300..399) {
        call.cancel()
        return failure("redirect")
      }
      if (it.headers("Content-Encoding").isNotEmpty()) throw IOException()
      val body = it.body ?: throw IOException()
      val range = call.request().tag(PasswordRange::class.java) != null
      if (range && it.code != 200) throw IOException()
      val length = knownLength(it, range)
      val bytes = BoundedBodyReader.read(body.byteStream(), limit, length)
      mapOf("ok" to true, "status" to it.code, "contentType" to it.header("Content-Type"), "bytes" to bytes)
    } catch (_: BodyLimitExceeded) {
      call.cancel()
      failure("size")
    } catch (_: IOException) {
      call.cancel()
      failure("response")
    }
  }

  private fun knownLength(response: Response, range: Boolean): Long {
    val headers = (response.networkResponse ?: response).headers
    val values = headers.values("Content-Length")
    val transfer = headers.values("Transfer-Encoding")
    if (range && values.isEmpty() &&
      (transfer.singleOrNull()?.equals("chunked", ignoreCase = true) == true ||
       (transfer.isEmpty() && response.protocol == Protocol.HTTP_2))) return -1
    if (transfer.isNotEmpty()) throw IOException()
    if (response.code == 204) {
      if (values.isNotEmpty()) throw IOException()
      return 0
    }
    val value = values.singleOrNull() ?: throw IOException()
    if (value.isEmpty() || value.any { it !in '0'..'9' }) throw IOException()
    return value.toLongOrNull() ?: throw IOException()
  }
}
