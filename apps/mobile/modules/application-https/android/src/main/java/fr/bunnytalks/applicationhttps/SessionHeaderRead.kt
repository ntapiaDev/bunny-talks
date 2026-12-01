package fr.bunnytalks.applicationhttps

import okhttp3.Call
import okhttp3.Connection
import okhttp3.EventListener
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import java.io.EOFException
import java.io.IOException
import java.io.InterruptedIOException
import java.net.InetSocketAddress
import java.net.ProtocolException
import java.net.Proxy
import javax.net.ssl.SSLException

/** Call-local evidence from OkHttp's exchange callbacks. */
internal class SessionHeaderRead : EventListener() {
  private enum class Phase { INITIAL, REUSED, WRITTEN, HEADER_EOF, TERMINAL }
  private var phase = Phase.INITIAL

  override fun connectStart(call: Call, inetSocketAddress: InetSocketAddress, proxy: Proxy) {
    phase = Phase.TERMINAL
  }

  override fun connectionAcquired(call: Call, connection: Connection) {
    phase = if (phase == Phase.INITIAL && connection.protocol() == Protocol.HTTP_1_1)
      Phase.REUSED else Phase.TERMINAL
  }

  override fun requestHeadersEnd(call: Call, request: Request) {
    phase = if (phase == Phase.REUSED) Phase.WRITTEN else Phase.TERMINAL
  }

  override fun requestFailed(call: Call, ioe: IOException) {
    phase = Phase.TERMINAL
  }

  override fun responseHeadersStart(call: Call) {
    // OkHttp 4.12.1 calls this after its first successful header read.
    phase = Phase.TERMINAL
  }

  override fun responseHeadersEnd(call: Call, response: Response) {
    phase = Phase.TERMINAL
  }

  override fun responseFailed(call: Call, ioe: IOException) {
    // A read failure before headers were exposed, rather than a failure flushing the request.
    phase = if (phase == Phase.WRITTEN && isEof(ioe)) Phase.HEADER_EOF else Phase.TERMINAL
  }

  fun eligible(error: IOException): Boolean = phase == Phase.HEADER_EOF && isEof(error)

  private fun isEof(error: IOException): Boolean =
    error !is SSLException && error !is InterruptedIOException && error !is ProtocolException &&
      (error is EOFException || error.cause is EOFException)
}
