package com.yuhshi.calls

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Decline on the call notice, also with YuhShi closed and the phone locked. */
class RingReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val c = Coming.of(intent.getStringExtra(Ring.EXTRA)) ?: return
    when (intent.action) {
      DECLINE -> {
        Ring.stop(context, c.id)
        Ring.tell?.invoke("onDeclined", c.id)
        val going = goAsync()
        Kept.decline(context, c.ticket) { going.finish() }
      }
      // Only for trying it out: this receiver can't be reached from other apps.
      TRY -> Ring.start(context, c)
    }
  }

  companion object {
    const val DECLINE = "com.yuhshi.calls.DECLINE"
    const val TRY = "com.yuhshi.calls.TRY"
  }
}
