package app.liferos.relay

import android.content.Context
import android.media.AudioAttributes
import android.media.SoundPool
import kotlin.random.Random

/**
 * The games' sound effects on the phone: the web app's own files (public/games/sounds/<name>.ogg, packed into the app
 * by Gradle), so a sound replaced there is replaced here too with the next build. LiferOS says which sound each
 * moment and button makes (src/lib/games/sounds.ts); this only plays it. They follow the media volume, and only play
 * while the person has them on (Store.gameSounds, the Games tab's speaker). The pool is made when the Games tab opens
 * and let go when it closes.
 */
object GameSounds {
    /** Sounds with several takes, played in turn (sounds.ts' TAKES). */
    private val TAKES = mapOf("hit" to 3)

    private var pool: SoundPool? = null
    private val ids = mutableMapOf<String, Int>()
    private val ready = mutableSetOf<Int>()
    private val turn = mutableMapOf<String, Int>()
    private var users = 0

    /** The Games tab opened: the sounds are loaded (about 350 KB, in the background). */
    fun open(context: Context) {
        users += 1
        if (pool != null) return
        val p = SoundPool.Builder()
            .setMaxStreams(6)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
            .build()
        p.setOnLoadCompleteListener { _, id, status -> if (status == 0) ready += id }
        pool = p
        val names = runCatching { context.assets.list("")?.toList() }.getOrNull().orEmpty().filter { it.endsWith(".ogg") }
        for (file in names) {
            runCatching { context.assets.openFd(file).use { fd -> ids[file.removeSuffix(".ogg")] = p.load(fd, 1) } }
        }
    }

    /** The Games tab closed. */
    fun close() {
        users = (users - 1).coerceAtLeast(0)
        if (users > 0) return
        pool?.release()
        pool = null
        ids.clear()
        ready.clear()
    }

    fun play(name: String?, on: Boolean) {
        if (name.isNullOrEmpty() || !on) return
        val p = pool ?: return
        val takes = TAKES[name] ?: 1
        val file = if (takes == 1) name else {
            val n = ((turn[name] ?: -1) + 1) % takes
            turn[name] = n
            "$name-${n + 1}"
        }
        val id = ids[file] ?: return
        if (id !in ready) return
        val rate = if (takes > 1 || name == "coin") 0.96f + Random.nextFloat() * 0.08f else 1f
        p.play(id, 0.8f, 0.8f, 1, 0, rate)
    }
}
