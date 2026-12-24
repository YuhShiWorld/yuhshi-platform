package com.yuhshi.noscreenshots

import android.content.Context
import android.view.View
import android.view.WindowManager
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView
import java.util.WeakHashMap

/**
 * While this view is on screen, Android refuses screenshots and recordings of the window it is in, a sheet's own window
 * included (registers/market.v1.json previews.screenshots). It draws nothing, needs no permission and never learns
 * whether anyone tried. YuhShi's own, because the usual library watches for screenshots everywhere in the app and only
 * covers sheets opened after it is asked.
 */
class NoScreenshotsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("YuhNoScreenshots")
    View(NoScreenshotsView::class) {}
  }
}

class NoScreenshotsView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private var window: View? = null

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    val root = rootView
    if (root.layoutParams !is WindowManager.LayoutParams) return
    window = root
    Covered.add(root)
  }

  override fun onDetachedFromWindow() {
    window?.let { Covered.remove(it) }
    window = null
    super.onDetachedFromWindow()
  }
}

/** How many of these views each window has: the last one to leave lets screenshots be taken again. */
private object Covered {
  private val counts = WeakHashMap<View, Int>()

  fun add(root: View) {
    val n = counts[root] ?: 0
    // A window something else already protects stays as it is.
    if (n == 0 && isSecure(root)) return
    counts[root] = n + 1
    if (n == 0) set(root, true)
  }

  fun remove(root: View) {
    val n = counts[root] ?: return
    if (n > 1) {
      counts[root] = n - 1
      return
    }
    counts.remove(root)
    set(root, false)
  }

  private fun isSecure(root: View) =
    ((root.layoutParams as WindowManager.LayoutParams).flags and WindowManager.LayoutParams.FLAG_SECURE) != 0

  private fun set(root: View, on: Boolean) {
    val params = root.layoutParams as? WindowManager.LayoutParams ?: return
    val flag = WindowManager.LayoutParams.FLAG_SECURE
    params.flags = if (on) params.flags or flag else params.flags and flag.inv()
    // Applied after the window has finished this round of laying out; a window that has closed needs nothing.
    root.post {
      if (root.isAttachedToWindow) {
        (root.context.getSystemService(Context.WINDOW_SERVICE) as WindowManager).updateViewLayout(root, params)
      }
    }
  }
}
