package app.liferos.relay.ui

import android.graphics.ImageDecoder
import android.graphics.drawable.AnimatedImageDrawable
import android.provider.Settings
import android.widget.ImageView
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.delay

/**
 * The bosses' moving pictures (scripts/games-enemies.mjs packs them in beside their stills): an animated WebP played by Android's own AnimatedImageDrawable, drawn whole. The still is always drawn
 * underneath, so nothing shows blank while the moving one starts, and the still is all there is with "Remove
 * animations", where Android can't play it (the screenshot tests), or for a picture that doesn't move.
 */

/** How long an enemy keeps moving after it shows, a moment lands or the person touches the Games tab. */
private const val AWAKE_MS = 30_000L

/** How long a replayed moment with a hit or a strike stays, so the pose plays whole (the longest are about 1.5 s). */
internal const val POSE_MS = 1_600L

/** Nothing in a game's replay lands sooner than this after the game opens (Replay.tsx' ENTER_MS). */
internal const val ENTER_MS = 1_000L

/**
 * How many times the person has touched the Games tab: the phone's "pointer over it". Any touch there (a scroll, a
 * button, the picture) keeps the enemies moving, as the pointer passing over them does on the computer.
 */
internal val LocalGamesTouches = compositionLocalOf { 0 }

/** Counts every touch inside it into `onTouch`, taking nothing from the buttons and scrolling underneath. */
internal fun Modifier.countTouches(onTouch: () -> Unit): Modifier = pointerInput(Unit) {
    awaitPointerEventScope {
        while (true) {
            val event = awaitPointerEvent(PointerEventPass.Initial)
            if (event.type == PointerEventType.Press) onTouch()
        }
    }
}

@Composable
private fun stillScreen(): Boolean {
    val context = LocalContext.current
    return remember { runCatching { Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }.getOrDefault(false) }
}

/** A moving picture packed into the app, started fresh for each `restart`; null when it isn't there or can't move here. */
@Composable
private fun movingDrawable(name: String?, once: Boolean, restart: Any?): AnimatedImageDrawable? {
    val context = LocalContext.current
    val drawable = remember(name, restart) {
        if (name.isNullOrBlank()) null
        else runCatching {
            (ImageDecoder.decodeDrawable(ImageDecoder.createSource(context.assets, "$name.webp")) as? AnimatedImageDrawable)?.apply {
                repeatCount = if (once) 0 else AnimatedImageDrawable.REPEAT_INFINITE
            }
        }.getOrNull()
    }
    DisposableEffect(drawable) {
        drawable?.start()
        onDispose { drawable?.stop() }
    }
    return drawable
}

/**
 * A games picture, whole: `still` (packed into the app), with `moving` over it. A loop (an enemy standing) keeps going
 * without starting over while it's awake: for half a minute after it shows, `play` changes or the Games tab is touched.
 * `once` (a hit or a strike landing) plays from its first frame for each `play` and holds its last. Where it can't move,
 * `stillOnly` stands in (a pose's strongest frame). A `still` of null draws nothing under the moving picture, for a pose
 * laid over an enemy that is already there.
 */
@Composable
internal fun MovingGamePicture(still: String?, moving: String?, once: Boolean, play: Any?, modifier: Modifier, stillOnly: String? = still) {
    val off = stillScreen()
    val touches = LocalGamesTouches.current
    var awake by remember(moving) { mutableStateOf(true) }
    if (!once) {
        // Each wake starts the half minute again; the loop itself carries on where it is.
        LaunchedEffect(moving, play, touches) {
            awake = true
            delay(AWAKE_MS)
            awake = false
        }
    }
    val drawable = if (off || moving == null || !(once || awake)) null else movingDrawable(moving, once, if (once) play else null)
    val bitmap = gamePicture(if (drawable != null) still else stillOnly)
    Box(modifier) {
        if (bitmap != null) Image(bitmap, null, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
        if (drawable != null) {
            AndroidView(
                factory = { ImageView(it).apply { scaleType = ImageView.ScaleType.FIT_CENTER } },
                update = { if (it.drawable !== drawable) it.setImageDrawable(drawable) },
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}
