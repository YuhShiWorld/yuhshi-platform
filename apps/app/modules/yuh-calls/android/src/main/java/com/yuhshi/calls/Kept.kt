package com.yuhshi.calls

import android.content.Context
import android.content.pm.PackageManager
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/** The few words this phone needs while YuhShi is closed, and YuhShi's own address. */
object Kept {
  private const val FILE = "yuhshi-calls"
  fun words(context: Context, all: Map<String, String>) {
    val e = context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit()
    all.forEach { (k, v) -> e.putString(k, v) }
    e.apply()
  }
  fun word(context: Context, key: String): String? = context.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString(key, null)

  fun server(context: Context): String? = context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA).metaData?.getString("com.yuhshi.server")

  /** Declines with the ring's own ticket, so a closed YuhShi needn't open and nothing of the account is needed. */
  fun decline(context: Context, ticket: String, done: () -> Unit) {
    val base = server(context) ?: return done()
    thread {
      repeat(3) { n ->
        try {
          val c = URL("$base/v1/ring/decline").openConnection() as HttpURLConnection
          c.requestMethod = "POST"
          c.connectTimeout = 5000
          c.readTimeout = 5000
          c.doOutput = true
          c.setRequestProperty("content-type", "application/json")
          c.outputStream.use { it.write(JSONObject().put("ticket", ticket).toString().toByteArray()) }
          val code = c.responseCode
          c.disconnect()
          if (code < 500) {
            done()
            return@thread
          }
        } catch (e: java.io.IOException) {
          // No connection for a moment.
        }
        if (n < 2) Thread.sleep(700)
      }
      done()
    }
  }
}
