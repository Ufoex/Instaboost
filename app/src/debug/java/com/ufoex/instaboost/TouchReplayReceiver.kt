package com.ufoex.instaboost

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import com.ufoex.instaboost.utils.DebugHooks

/**
 * Debug builds only. Replays recorded finger samples on the WebView with the original timing, as real touch events:
 *   adb shell am broadcast -n com.ufoex.instaboost.test/com.ufoex.instaboost.TouchReplayReceiver --es p "t:A:x:y;t:A:x:y"
 * t = ms from the first sample, A = D(own)/M(ove)/U(p), x and y = CSS px of the page (the page is drawn at 3 px per CSS px).
 */
class TouchReplayReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val view = DebugHooks.webView?.get() ?: return
        val scale = intent.getFloatExtra("scale", context.resources.displayMetrics.density)
        val handler = Handler(Looper.getMainLooper())
        val start = SystemClock.uptimeMillis() + 200
        var down = start
        for (s in (intent.getStringExtra("p") ?: return).split(';')) {
            val f = s.split(':')
            if (f.size < 4) continue
            val at = start + f[0].toLong()
            val action = when (f[1]) { "D" -> MotionEvent.ACTION_DOWN; "U" -> MotionEvent.ACTION_UP; else -> MotionEvent.ACTION_MOVE }
            val x = f[2].toFloat() * scale
            val y = f[3].toFloat() * scale
            if (action == MotionEvent.ACTION_DOWN) down = at
            val d = down
            handler.postAtTime({
                val e = MotionEvent.obtain(d, at, action, x, y, 0)
                e.source = InputDevice.SOURCE_TOUCHSCREEN
                view.dispatchTouchEvent(e)
                e.recycle()
            }, at)
        }
    }
}
