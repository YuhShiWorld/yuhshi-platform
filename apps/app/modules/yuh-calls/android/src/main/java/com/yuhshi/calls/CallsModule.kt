package com.yuhshi.calls

import android.app.Activity
import android.app.KeyguardManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Whether YuhShi's screen may show over a locked phone: only for a call, and never a moment longer. */
object OverLock {
  @Volatile var on = false
    private set
  @Volatile private var answeredAt = 0L

  /** Left with nothing ringing and no call: never again over the lock, whatever the app was doing. */
  fun left(a: Activity) {
    if (on && Ring.now == null && !OnCallService.on && System.currentTimeMillis() - answeredAt > 60_000) set(a, false)
  }

  fun set(a: Activity, show: Boolean) {
    on = show
    if (Build.VERSION.SDK_INT >= 27) {
      a.setShowWhenLocked(show)
      a.setTurnScreenOn(show)
    } else {
      @Suppress("DEPRECATION")
      val f = android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
      if (show) a.window.addFlags(f) else a.window.clearFlags(f)
    }
  }
  fun locked(c: Context) = c.getSystemService(KeyguardManager::class.java).isKeyguardLocked

  /** YuhShi was opened by the ring, or by Answer on it. */
  fun read(a: Activity, i: Intent?) {
    val c = Coming.of(i?.getStringExtra(Ring.EXTRA)) ?: return
    i?.removeExtra(Ring.EXTRA)
    if (Ring.now?.id != c.id) return
    set(a, true)
    if (i?.getBooleanExtra(Ring.ANSWER, false) == true) {
      Ring.answered = c.id
      answeredAt = System.currentTimeMillis()
      Ring.stop(a, c.id)
      Ring.tell?.invoke("onAnswer", c.id)
    } else Ring.tell?.invoke("onRing", c.id)
  }
}

class CallsModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext)

  override fun definition() = ModuleDefinition {
    Name("YuhCalls")
    Events("onRing", "onAnswer", "onDeclined", "onQuiet", "onOver", "onEnd", "onMute", "onSound", "onAddress")

    OnCreate {
      screen = { appContext.currentActivity }
      Ring.tell = { event, id -> sendEvent(event, mapOf("id" to id)) }
    }
    OnDestroy {
      Ring.tell = null
      screen = null
    }

    /** The words this phone needs while YuhShi is closed. */
    Function("words") { all: Map<String, String> -> Kept.words(context, all) }

    /** What rings here now, whether its name may show, and what was answered on the notice before the app was ready. */
    Function("now") {
      val c = Ring.now
      mapOf("ringing" to c?.id, "named" to (c?.named ?: true), "answered" to Ring.answered.also { Ring.answered = null }, "locked" to (OverLock.on && OverLock.locked(context)))
    }
    Function("stop") { id: String? -> Ring.stop(context, id) }
    Function("quiet") { Ring.quiet(context) }

    /** A call is on, or over: the line that lets it go on, and the lock screen back at once when it ends. */
    Function("onCall") { on: Boolean -> OnCallService.set(context, on) }
    AsyncFunction("overLock") { show: Boolean ->
      appContext.currentActivity?.let { a ->
        a.runOnUiThread {
          val back = !show && OverLock.on && OverLock.locked(a)
          OverLock.set(a, show)
          if (back) a.moveTaskToBack(true)
        }
      }
    }
    AsyncFunction("unlock") {
      appContext.currentActivity?.let { a -> a.runOnUiThread { a.getSystemService(KeyguardManager::class.java).requestDismissKeyguard(a, null) } }
    }

    /** Since Android 14 a person can switch the whole screen for calls off or on in the phone's settings. */
    Function("mayFill") { !Ring.isNewAndroid || context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent() }
    Function("openFill") {
      if (Ring.isNewAndroid) context.startActivity(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
    /** Only an iPhone has an address of its own for calls. */
    AsyncFunction("address") { null as String? }
  }

  companion object {
    var screen: (() -> Activity?)? = null
  }
}
