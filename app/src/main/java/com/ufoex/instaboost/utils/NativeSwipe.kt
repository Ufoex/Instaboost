package com.ufoex.instaboost.utils

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View

/** Whether a real finger is on the screen (see [trackRealTouches]); the app's own swipes are not counted. */
object RealTouch {
    @Volatile var down = false
    @Volatile var synthetic = false
}

/** Keeps [RealTouch.down] up to date for [view]. The listener never consumes an event. */
fun trackRealTouches(view: View) {
    view.setOnTouchListener { _, e ->
        if (!RealTouch.synthetic) {
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> RealTouch.down = true
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> RealTouch.down = false
            }
        }
        false
    }
}

/**
 * Makes a quick vertical swipe on [view] with real touch events: Instagram's reels viewer only accepts a change of reel from
 * its own pointer handling (it keeps its own idea of which reel is current), so a page script asks the app for the gesture
 * instead of moving the list itself. [forward] swipes up (next reel), otherwise down (previous). [fast] makes it in about 40 ms
 * (the native reel scrolling uses it to tell Instagram which reel is on screen). [xFraction] is where across the view it goes.
 * The fast swipe is made in one go on the main thread, with the time of each event in the last 40 ms, so a real touch can
 * never get in between its events (two touch sequences at once leave the browser's gesture handling out of step and it
 * stops panning); it is not made at all while a real finger is down.
 */
fun swipeView(view: View, forward: Boolean, fast: Boolean = false, xFraction: Float = 0.45f) {
    val w = view.width.toFloat()
    val h = view.height.toFloat()
    if (w <= 0f || h <= 0f) return
    val x = w * xFraction
    val from = h * (if (forward) 0.72f else 0.28f)
    val to = h * (if (forward) 0.22f else 0.78f)
    val handler = Handler(Looper.getMainLooper())
    if (fast) {
        if (RealTouch.down) return
        val end = SystemClock.uptimeMillis()
        val start = end - 40
        val steps = 3
        RealTouch.synthetic = true
        try {
            fun send(action: Int, y: Float, at: Long) {
                val e = MotionEvent.obtain(start, at, action, x, y, 0)
                e.source = InputDevice.SOURCE_TOUCHSCREEN
                view.dispatchTouchEvent(e)
                e.recycle()
            }
            send(MotionEvent.ACTION_DOWN, from, start)
            for (i in 1..steps) send(MotionEvent.ACTION_MOVE, from + (to - from) * i / steps, start + 40L * i / (steps + 1))
            send(MotionEvent.ACTION_UP, to, end)
        } finally {
            RealTouch.synthetic = false
        }
        return
    }
    val start = SystemClock.uptimeMillis()
    val steps = 8
    val span = 150L
    fun send(action: Int, y: Float, at: Long) {
        val e = MotionEvent.obtain(start, at, action, x, y, 0)
        e.source = InputDevice.SOURCE_TOUCHSCREEN
        view.dispatchTouchEvent(e)
        e.recycle()
    }
    send(MotionEvent.ACTION_DOWN, from, start)
    for (i in 1..steps) {
        val at = start + span * i / steps
        val y = from + (to - from) * i / steps
        handler.postAtTime({ send(MotionEvent.ACTION_MOVE, y, at) }, at)
    }
    val end = start + span + 16
    handler.postAtTime({ send(MotionEvent.ACTION_UP, to, end) }, end)
}
