package com.yuhshi.calls

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * While a call is on: Android lets it go on being heard with the screen off or another app open only with a line that says
 * so. It says YuhGo and nothing about who it is with.
 */
class OnCallService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val open = packageManager.getLaunchIntentForPackage(packageName)!!.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
    getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, Kept.word(this, "on-call") ?: getString(R.string.yuh_calls_channel), NotificationManager.IMPORTANCE_LOW))
    val icon = resources.getIdentifier("notification_icon", "drawable", packageName).takeIf { it != 0 } ?: applicationInfo.icon
    val n = NotificationCompat.Builder(this, CHANNEL).setSmallIcon(icon).setColor(0xFF5141D7.toInt())
      .setContentTitle(Kept.word(this, "on-call") ?: getString(R.string.yuh_calls_channel))
      .setCategory(NotificationCompat.CATEGORY_CALL).setOngoing(true)
      .setContentIntent(PendingIntent.getActivity(this, 4, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
      .build()
    fun may(p: String) = ContextCompat.checkSelfPermission(this, p) == PackageManager.PERMISSION_GRANTED
    var type = 0
    if (may(Manifest.permission.RECORD_AUDIO)) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
    if (may(Manifest.permission.CAMERA)) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
    try {
      if (type == 0) stopSelf() else ServiceCompat.startForeground(this, NOTICE, n, type)
    } catch (e: Exception) {
      // Not allowed at this moment (YuhShi was just left): the call stays as long as the phone lets it.
      stopSelf()
    }
    return START_NOT_STICKY
  }

  companion object {
    private const val CHANNEL = "yuhshi-on-call"
    private const val NOTICE = 7302
    @Volatile var on = false
      private set
    fun set(context: Context, on: Boolean) {
      this.on = on
      val i = Intent(context, OnCallService::class.java)
      if (on) context.startService(i) else context.stopService(i)
    }
  }
}
