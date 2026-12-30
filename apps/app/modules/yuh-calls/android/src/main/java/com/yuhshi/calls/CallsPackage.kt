package com.yuhshi.calls

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

/** Found by its file's name. Reads the ring that opened YuhShi before anything is drawn, so a locked phone shows it. */
class CallsPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context?): List<ReactActivityLifecycleListener> = listOf(object : ReactActivityLifecycleListener {
    override fun onCreate(activity: Activity, savedInstanceState: Bundle?) = OverLock.read(activity, activity.intent)
    override fun onNewIntent(intent: Intent?): Boolean {
      val a = CallsModule.screen?.invoke() ?: return false
      OverLock.read(a, intent)
      return false
    }
    override fun onResume(activity: Activity) {
      // Looking at YuhShi itself, not at a call over the lock.
      Ring.looking = !OverLock.locked(activity)
    }
    override fun onPause(activity: Activity) {
      Ring.looking = false
      OverLock.left(activity)
    }
  })
}
