package com.yuhshi.calls

import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService
import org.json.JSONObject

/** YuhShi's alerts as they reach this phone. A call rings like a call; every other alert goes on as before. */
class AlertsService : ExpoFirebaseMessagingService() {
  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    val body = try {
      JSONObject(remoteMessage.data["body"] ?: "{}")
    } catch (e: org.json.JSONException) {
      JSONObject()
    }
    val ring = body.optJSONObject("call")
    when {
      body.optString("ring") == "on" && ring != null -> {
        val c = Coming.of(ring.put("title", remoteMessage.data["title"] ?: "").toString())
        if (c != null) return Ring.start(this, c)
      }
      body.optString("ring") == "off" -> {
        // Answered or declined right here: nothing more to say on this phone.
        val id = body.optString("id").removePrefix("ring:")
        val here = Ring.now?.id != id
        Ring.stop(this, id)
        if (here) return
      }
    }
    super.onMessageReceived(remoteMessage)
  }
}
