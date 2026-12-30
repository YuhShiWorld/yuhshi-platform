package com.yuhshi.calls

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import org.json.JSONObject

/** A call that rings, as YuhShi's server said it. `ticket` can only ask whether it still rings, and decline it. */
data class Coming(val id: String, val title: String, val name: String, val named: Boolean, val group: Boolean, val ticket: String, val until: Long, val sound: String?) {
  fun json(): String = JSONObject().put("id", id).put("title", title).put("name", name).put("named", named).put("group", group).put("ticket", ticket).put("until", until).put("sound", sound ?: JSONObject.NULL).toString()

  companion object {
    fun of(text: String?): Coming? = try {
      val o = JSONObject(text ?: "")
      Coming(o.getString("id"), o.getString("title"), o.optString("name"), o.optBoolean("named"), o.optBoolean("group"), o.optString("ticket"), o.getLong("until"), if (o.isNull("sound")) null else o.getString("sound"))
    } catch (e: Exception) {
      null
    }
  }
}

/**
 * The ring of a YuhGo or G-YuhGo on this phone, also with YuhShi closed (registers/calls.v1.json incoming): the phone's
 * own call notice with Decline and Answer, the whole screen where it is locked, and silence once it is turned face down.
 */
object Ring : SensorEventListener {
  const val NOTICE = 7301
  const val EXTRA = "yuhshi.ring"
  const val ANSWER = "yuhshi.answer"

  /** The call that rings now. Asked by the app when it opens for it. */
  @Volatile var now: Coming? = null
    private set
  @Volatile var answered: String? = null
  var tell: ((String, String) -> Unit)? = null
  /** Someone is looking at YuhShi: its own banner says it, with its own ring. */
  @Volatile var looking = false
  private val clock = Handler(Looper.getMainLooper())
  private var end: Runnable? = null
  private var held: Context? = null
  private var seenUp = false
  private var downSince = 0L

  fun start(context: Context, c: Coming) {
    val app = context.applicationContext
    if (c.until <= System.currentTimeMillis()) return
    if (looking) return
    now = c
    show(app, c, false)
    end?.let { clock.removeCallbacks(it) }
    end = Runnable { stop(app, c.id) }.also { clock.postDelayed(it, c.until - System.currentTimeMillis()) }
    listen(app)
  }

  /** Answered, declined, over or answered on another device. */
  fun stop(context: Context, id: String?) {
    val c = now ?: return
    if (id != null && id != c.id) return
    now = null
    end?.let { clock.removeCallbacks(it) }
    end = null
    deaf()
    NotificationManagerCompat.from(context.applicationContext).cancel(NOTICE)
    tell?.invoke("onOver", c.id)
  }

  /** It goes on without sound or vibration; the caller hears nothing of it. */
  fun quiet(context: Context) {
    val c = now ?: return
    deaf()
    NotificationManagerCompat.from(context.applicationContext).cancel(NOTICE)
    show(context.applicationContext, c, true)
    tell?.invoke("onQuiet", c.id)
  }

  private fun show(app: Context, c: Coming, quiet: Boolean) {
    val open = app.packageManager.getLaunchIntentForPackage(app.packageName) ?: return
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    fun screen(answer: Boolean) = PendingIntent.getActivity(app, if (answer) 2 else 1, Intent(open).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra(EXTRA, c.json()).putExtra(ANSWER, answer), flags)
    val decline = PendingIntent.getBroadcast(app, 3, Intent(app, RingReceiver::class.java).setAction(RingReceiver.DECLINE).putExtra(EXTRA, c.json()), flags)
    val who = Person.Builder().setName(if (c.named && c.name.isNotEmpty()) c.name else "YuhShi").setImportant(true).build()
    val icon = app.resources.getIdentifier("notification_icon", "drawable", app.packageName).takeIf { it != 0 } ?: app.applicationInfo.icon
    val n = NotificationCompat.Builder(app, channel(app, if (quiet) null else c.sound))
      .setSmallIcon(icon)
      .setColor(0xFF5141D7.toInt())
      .setContentTitle(c.title)
      .setContentText(if (c.group) "G-YuhGo" else "YuhGo")
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      // What a locked phone shows is already what the person chose: a name, or only that someone is calling.
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setAutoCancel(false)
      .setOnlyAlertOnce(quiet)
      .setTimeoutAfter(maxOf(1, c.until - System.currentTimeMillis()))
      .setContentIntent(screen(false))
      .setFullScreenIntent(screen(false), true)
      .setStyle(NotificationCompat.CallStyle.forIncomingCall(who, decline, screen(true)))
      .build()
    // Rings again and again until it is answered, declined or over.
    if (!quiet) n.flags = n.flags or Notification.FLAG_INSISTENT
    try {
      NotificationManagerCompat.from(app).notify(NOTICE, n)
    } catch (e: SecurityException) {
      // Alerts were switched off in the phone's settings.
    }
  }

  /** One channel for each sound, by name in the phone's settings. A channel's sound can't change once it is made. */
  private fun channel(app: Context, sound: String?): String {
    val id = "yuhshi-ring-" + (sound ?: "quiet")
    val m = app.getSystemService(NotificationManager::class.java)
    if (m.getNotificationChannel(id) != null) return id
    val name = Kept.word(app, "ring-" + (sound ?: "quiet")) ?: app.getString(R.string.yuh_calls_channel)
    val c = NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH)
    c.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    val as_ = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
    val raw = sound?.let { app.resources.getIdentifier("yuhshi_" + it.replace('-', '_'), "raw", app.packageName) } ?: 0
    val uri: Uri? = when {
      sound == null || sound == "vibrate" -> null
      raw != 0 -> Uri.parse("android.resource://${app.packageName}/$raw")
      else -> RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
    }
    c.setSound(uri, as_)
    c.enableVibration(sound != null)
    if (sound != null) c.vibrationPattern = longArrayOf(0, 800, 600, 800, 1200)
    m.createNotificationChannel(c)
    return id
  }

  // ---- Face down. No permission is needed, nothing is kept, and it listens only while a call rings. ----
  private fun listen(app: Context) {
    deaf()
    val m = app.getSystemService(SensorManager::class.java) ?: return
    val s = m.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) ?: return
    seenUp = false
    downSince = 0
    held = app
    m.registerListener(this, s, SensorManager.SENSOR_DELAY_UI, clock)
  }

  private fun deaf() {
    held?.getSystemService(SensorManager::class.java)?.unregisterListener(this)
    held = null
  }

  /** Turned over, not lying that way already: a phone that lay face down all the time rings as usual. */
  override fun onSensorChanged(e: SensorEvent) {
    val app = held ?: return
    val z = e.values[2]
    if (z > -4f) {
      seenUp = true
      downSince = 0
    } else if (seenUp && z < -8f) {
      val t = System.currentTimeMillis()
      if (downSince == 0L) downSince = t
      else if (t - downSince > 400) quiet(app)
    } else downSince = 0
  }

  override fun onAccuracyChanged(s: Sensor?, a: Int) = Unit
  val isNewAndroid get() = Build.VERSION.SDK_INT >= 34
}
