package com.ufoex.instaboost.utils

import android.view.View
import java.lang.ref.WeakReference

/** The reels WebView, for the debug build's touch replay receiver (src/debug). Not used by the release build. */
object DebugHooks {
    @Volatile var webView: WeakReference<View>? = null
}
