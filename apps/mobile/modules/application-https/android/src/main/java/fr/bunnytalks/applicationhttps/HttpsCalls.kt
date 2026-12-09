package fr.bunnytalks.applicationhttps

import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import java.net.ProtocolException
import java.util.UUID
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit

private const val MAX_ACTIVE = 2

internal class HttpsCalls(
  private val client: OkHttpClient = HttpsClient.create(),
  private val now: () -> Long = System::nanoTime,
  private val newCall: (Request, ((Call) -> Boolean)?) -> Call = { request, authorizeRetry ->
    HttpsClient.newCall(client, request, authorizeRetry)
  },
  private val approvedOrigin: String? = null,
) {
  private class Slot(val deadline: Long, private val now: () -> Long, val passwordRange: Boolean) {
    var timer: ScheduledFuture<*>? = null
    var claimed = false
    var call: Call? = null
    var stopped: String? = null
    var retried = false
    fun remainingNanos(): Long = deadline - now()
  }

  private val lock = Any()
  private val active = mutableMapOf<String, Slot>()
  private val deadlines = ScheduledThreadPoolExecutor(1).apply { removeOnCancelPolicy = true }

  fun reserve(timeoutMs: Int, passwordRange: Boolean = false): String? {
    if (timeoutMs !in 1..120_000) return null
    val slot = Slot(now() + TimeUnit.MILLISECONDS.toNanos(timeoutMs.toLong()), now, passwordRange)
    return synchronized(lock) {
      if (active.size >= MAX_ACTIVE || deadlines.isShutdown) return null
      val id = UUID.randomUUID().toString()
      val remaining = slot.remainingNanos()
      if (remaining <= 0) return null
      slot.timer = deadlines.schedule({ stop(id, "timeout") }, remaining, TimeUnit.NANOSECONDS)
      active[id] = slot
      id
    }
  }

  fun stop(id: String, kind: String) {
    val call = synchronized(lock) {
      val slot = active[id] ?: return
      if (slot.stopped != null) return
      slot.stopped = kind
      slot.timer?.cancel(false)
      if (!slot.claimed) active.remove(id)
      slot.call
    }
    call?.cancel()
  }

  fun close() {
    val calls = synchronized(lock) {
      val calls = active.values.mapNotNull { it.call }
      active.clear()
      deadlines.shutdownNow()
      calls
    }
    calls.forEach { it.cancel() }
    client.connectionPool.evictAll()
  }

  fun execute(
    id: String, url: String, method: String, headers: Map<String, String>,
    body: String?, limit: Int, passwordRange: Boolean = false, resolve: (Map<String, Any?>) -> Unit
  ) {
    val slot = synchronized(lock) {
      if (deadlines.isShutdown) return
      val slot = active[id]
      if (slot == null || slot.claimed || slot.passwordRange != passwordRange) {
        resolve(failure("network"))
        return
      }
      if (slot.remainingNanos() <= 0) {
        finish(id, slot, resolve, failure("timeout"))
        return
      }
      slot.claimed = true
      slot
    }
    val request = try {
      require(limit in 1..MAX_RESPONSE_BYTES)
      if (passwordRange) HttpsClient.passwordRange(url)
      else HttpsClient.request(url, method, headers, body, approvedOrigin)
    } catch (_: Exception) {
      finish(id, slot, resolve, failure("network"))
      return
    }
    synchronized(lock) {
      if (active[id] !== slot) return
      if (slot.stopped != null || slot.remainingNanos() <= 0) {
        finish(id, slot, resolve, failure("timeout"))
        return
      }

      val callback = object : Callback {
        override fun onFailure(call: Call, e: IOException) {
          synchronized(lock) {
            if (active[id] !== slot || slot.call !== call) return
            val read = request.tag(SessionHeaderRead::class.java)
            if (!slot.retried && slot.stopped == null && slot.remainingNanos() > 0 &&
              !call.isCanceled() && read?.eligible(e) == true
            ) {
              enqueue(id, slot, resolve, this, request, fresh = true)
              return
            }
            finish(id, slot, resolve, failure(if (e is ProtocolException) "response" else "network"))
          }
        }

        override fun onResponse(call: Call, response: Response) {
          val current = synchronized(lock) { active[id] === slot && slot.call === call }
          if (!current) {
            try {
              response.close()
            } catch (_: Exception) {
              call.cancel()
            }
            return
          }
          val result = try {
            HttpsClient.read(call, response, limit)
          } catch (_: Exception) {
            call.cancel()
            failure("response")
          }
          synchronized(lock) {
            if (slot.call === call) finish(id, slot, resolve, result)
          }
        }
      }
      enqueue(id, slot, resolve, callback, request, fresh = false)
    }
  }

  // The slot lock covers the handoff so stop/close always see the current Call.
  private fun enqueue(
    id: String, slot: Slot, resolve: (Map<String, Any?>) -> Unit,
    callback: Callback, request: Request, fresh: Boolean,
  ) {
    try {
      val authorizeRetry: ((Call) -> Boolean)? = if (fresh) { call ->
        // Linearize emission permission with stop, close and Call replacement.
        // The interceptor only proceeds to network I/O after releasing this lock.
        synchronized(lock) {
          active[id] === slot && slot.call === call && slot.stopped == null &&
            slot.remainingNanos() > 0 && !call.isCanceled()
        }
      } else null
      val call = newCall(request, authorizeRetry)
      if (slot.remainingNanos() <= 0) {
        finish(id, slot, resolve, failure("timeout"))
        return
      }
      call.timeout().deadlineNanoTime(slot.deadline)
      slot.call = call
      slot.retried = fresh
      call.enqueue(callback)
    } catch (_: Exception) {
      val call = slot.call
      try {
        finish(id, slot, resolve, failure("network"))
      } finally {
        call?.cancel()
      }
    }
  }

  private fun finish(
    id: String, slot: Slot, resolve: (Map<String, Any?>) -> Unit, result: Map<String, Any?>,
  ) {
    synchronized(lock) {
      if (active[id] !== slot) return
      active.remove(id)
      slot.timer?.cancel(false)
      val stopped = slot.stopped
      val finalResult = if (stopped != null) failure(stopped)
        else if (slot.remainingNanos() <= 0) failure("timeout")
        else result
      // Expo enqueues delivery on the JS invoker. Commit it before close can clear the slot.
      resolve(if (BuildConfig.STANDARD_JSON_RETRY_QUALIFICATION && slot.retried)
        finalResult + ("qualificationRetried" to true)
      else finalResult)
    }
  }
}
