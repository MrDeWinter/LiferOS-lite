package app.liferos.relay

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.MimeTypeMap
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.math.max
import kotlin.math.roundToInt

/** A picture or file going to LiferOS: its name, type and contents (base64), as the window takes them. */
data class SentFile(val name: String, val type: String, val data: String, val size: Int) {
    val picture: Boolean get() = type in PICTURE_TYPES

    fun json(): JSONObject = JSONObject().put("name", name).put("type", type).put("data", data)

    companion object {
        val PICTURE_TYPES = setOf("image/jpeg", "image/png", "image/webp", "image/gif")
    }
}

fun List<SentFile>.json(): JSONArray = JSONArray().also { list -> forEach { list.put(it.json()) } }

/** A picture or file sent back by LiferOS (a page's picture, a card's file, an email's file). */
data class GotFile(val name: String, val type: String, val bytes: ByteArray)

fun gotFileOf(json: JSONObject?): GotFile? {
    val f = json?.optJSONObject("file") ?: return null
    val data = f.optString("data")
    if (data.isEmpty()) return null
    return GotFile(f.optString("name", "file"), f.optString("type", "application/octet-stream"), Base64.decode(data, Base64.DEFAULT))
}

/** Said in plain words when a picture or file can't go. */
class FileProblem(message: String) : Exception(message)

/**
 * Pictures and files on the phone: read from the share sheet or a picker (photos made smaller first, at most 1600
 * pixels on their longest side, as LiferOS shrinks a dropped picture, so they travel quickly), drawn when LiferOS
 * sends one back, and opened in the phone's own apps.
 */
object Files {
    private const val MAX_SIDE = 1600
    /** All of one send, so it fits in one sealed request. */
    const val MAX_TOTAL = 4 * 1024 * 1024
    /** What a card keeps (LiferOS's own limit on a card's files). */
    const val CARD_FILE = 1024 * 1024
    /** A file on its own (a CRM record's, an email's): what one send can carry. */
    const val ANY_FILE = 4 * 1024 * 1024

    fun nameOf(context: Context, uri: Uri): String {
        runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0)?.takeIf { it.isNotBlank() }?.let { return it }
            }
        }
        return uri.lastPathSegment?.substringAfterLast('/')?.takeIf { it.isNotBlank() } ?: "file"
    }

    private fun typeOf(context: Context, uri: Uri, name: String): String =
        context.contentResolver.getType(uri)
            ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
            ?: "application/octet-stream"

    private fun base64(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP)

    /**
     * One picture or file, ready to send. A photo (or any picture but a GIF) is made smaller and sent as JPEG, turned
     * the way it was taken; anything else goes as it is, up to `maxFile`.
     */
    fun read(context: Context, uri: Uri, maxFile: Int): SentFile {
        val name = nameOf(context, uri)
        val type = typeOf(context, uri, name)
        if (type.startsWith("image/") && type != "image/gif" && type != "image/svg+xml") {
            val bitmap = runCatching {
                ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { decoder, info, _ ->
                    val longest = max(info.size.width, info.size.height)
                    if (longest > MAX_SIDE) {
                        val scale = MAX_SIDE.toFloat() / longest
                        decoder.setTargetSize((info.size.width * scale).roundToInt().coerceAtLeast(1), (info.size.height * scale).roundToInt().coerceAtLeast(1))
                    }
                    decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                }
            }.getOrNull() ?: throw FileProblem("“$name” couldn’t be opened as a picture on this phone.")
            val out = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.JPEG, 85, out)
            bitmap.recycle()
            val jpeg = out.toByteArray()
            val jpegName = if (name.contains('.')) name.substringBeforeLast('.') + ".jpg" else "$name.jpg"
            return SentFile(jpegName, "image/jpeg", base64(jpeg), jpeg.size)
        }
        val bytes = context.contentResolver.openInputStream(uri)?.use { input ->
            val buffer = ByteArrayOutputStream()
            val chunk = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(chunk)
                if (n < 0) break
                buffer.write(chunk, 0, n)
                if (buffer.size() > maxFile) throw FileProblem("“$name” is ${sizeWords(buffer.size().toLong())} or more: ${limitWords(maxFile)}")
            }
            buffer.toByteArray()
        } ?: throw FileProblem("“$name” couldn’t be read on this phone.")
        return SentFile(name, type, base64(bytes), bytes.size)
    }

    /** Several, checked together against what one send carries. */
    fun readAll(context: Context, uris: List<Uri>, maxFile: Int): List<SentFile> {
        val files = uris.take(10).map { read(context, it, maxFile) }
        if (files.sumOf { it.size } > MAX_TOTAL) throw FileProblem("That’s more than can go at once (${sizeWords(MAX_TOTAL.toLong())}). Send fewer at a time.")
        return files
    }

    private fun limitWords(max: Int) = if (max == CARD_FILE) "a card keeps files up to 1 MB. For bigger ones, add a link to where it’s kept." else "too big to send from the phone (${sizeWords(max.toLong())} at most)."

    fun sizeWords(bytes: Long): String = when {
        bytes >= 1024 * 1024 -> String.format(java.util.Locale.getDefault(), "%.1f MB", bytes / 1024.0 / 1024.0)
        else -> "${max(1L, (bytes / 1024.0).roundToInt().toLong())} KB"
    }

    /** A picture LiferOS sent, to draw (null: it isn't one this phone can draw). */
    fun bitmapOf(bytes: ByteArray): ImageBitmap? = runCatching { BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap() }.getOrNull()

    /** Opens a file LiferOS sent in one of the phone's own apps. Answers a sentence when none can. */
    fun open(context: Context, file: GotFile): String? {
        val dir = File(context.cacheDir, "shared").apply { mkdirs() }
        // Only the newest few stay: what's opened is read from here by the other app.
        dir.listFiles()?.sortedByDescending { it.lastModified() }?.drop(12)?.forEach { it.delete() }
        val safe = file.name.replace(Regex("""[\\/:*?"<>|\u0000-\u001f]"""), "_").take(120).ifBlank { "file" }
        val target = File(dir, safe)
        target.writeBytes(file.bytes)
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", target)
        val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri, file.type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(Intent.createChooser(intent, file.name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            null
        } catch (_: ActivityNotFoundException) {
            "No app on this phone opens “${file.name}”."
        }
    }
}
