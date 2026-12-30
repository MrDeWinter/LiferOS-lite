package app.liferos.relay

import android.content.Context
import android.graphics.BitmapFactory
import android.util.Base64
import android.util.LruCache
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/**
 * People's own photos (Settings → Profile on the computer), kept on the phone by their fingerprint: LiferOS sends a
 * fingerprint with each person it names (pictureId) and the photo itself only when it's asked for one the phone
 * doesn't have (today/picture), so a minute's Today never carries it again. A new photo has a new fingerprint.
 */
object Pictures {
    private var dir: File? = null
    private var store: Store? = null
    private val memory = LruCache<String, ImageBitmap>(24)
    /** Fingerprints LiferOS was asked for in this run (one ask each, even if it failed). */
    private val asked = mutableSetOf<String>()

    fun init(context: Context) {
        val s = Store(context)
        store = s
        dir = s.picturesDir
    }

    private fun fileOf(id: String): File? = dir?.let { File(it, "${id.filter(Char::isLetterOrDigit)}.img") }

    fun has(id: String): Boolean = id.isNotBlank() && (memory.get(id) != null || fileOf(id)?.exists() == true)

    /** A photo already on the phone. */
    fun cached(id: String): ImageBitmap? {
        if (id.isBlank()) return null
        memory.get(id)?.let { return it }
        val file = fileOf(id)?.takeIf { it.exists() } ?: return null
        val bitmap = runCatching { BitmapFactory.decodeFile(file.path)?.asImageBitmap() }.getOrNull() ?: return null
        memory.put(id, bitmap)
        return bitmap
    }

    /** Keeps a photo LiferOS sent (a data URL). */
    fun keep(id: String, dataUrl: String) {
        if (id.isBlank() || !dataUrl.startsWith("data:image/")) return
        val bytes = runCatching { Base64.decode(dataUrl.substringAfter(','), Base64.DEFAULT) }.getOrNull() ?: return
        fileOf(id)?.let { file ->
            runCatching { file.writeBytes(bytes) }
            // The older photos of the same people go after a while: a few dozen at most.
            dir?.listFiles()?.sortedByDescending { it.lastModified() }?.drop(40)?.forEach { it.delete() }
        }
        memory.remove(id)
    }

    /** Asks LiferOS for a person's photo the phone doesn't have yet. */
    suspend fun fetch(personId: String, id: String): ImageBitmap? {
        val s = store ?: return null
        if (id.isBlank() || !s.linked) return null
        cached(id)?.let { return it }
        synchronized(asked) { if (!asked.add(id)) return null }
        val answer = runCatching { Link.ask(s, "today", "picture", org.json.JSONObject().put("person", personId)) }.getOrNull() ?: return null
        val got = answer.optString("pictureId")
        val data = answer.optString("picture")
        if (got.isNotBlank() && data.isNotBlank()) keep(got, data)
        return cached(id)
    }
}

/** A person's photo by its fingerprint: from the phone, or asked for once; null while there's none (the avatar shows). */
@Composable
fun rememberPicture(personId: String?, pictureId: String?): ImageBitmap? {
    val id = pictureId.orEmpty()
    val picture by produceState(initialValue = Pictures.cached(id), id, personId) {
        if (value == null && id.isNotBlank() && personId != null) value = withContext(Dispatchers.IO) { Pictures.fetch(personId, id) }
    }
    return picture
}
