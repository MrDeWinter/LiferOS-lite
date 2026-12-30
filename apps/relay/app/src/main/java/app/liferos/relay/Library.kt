package app.liferos.relay

import android.content.Context
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.zip.ZipInputStream

/**
 * This phone's own copy of RepDB's exercise library: the release LiferOS names (Training's
 * `repdb`), downloaded once, its SHA-256 checked against the one LiferOS pins before anything of it is used, and kept
 * in the app's own files: the English data and the exercises' pictures, so the gym with no signal has them. RepDB's
 * licence: used inside the app with its credit, never passed on, its pictures never given to an AI. Only this release
 * is kept; a newer one replaces it.
 */

data class LibExercise(
    val ref: String,
    val id: String,
    val name: String,
    val description: String,
    val instructions: List<String>,
    val tips: List<String>,
    val category: String,
    val force: String?,
    val level: String?,
    val part: String?,
    val primary: List<String>,
    val secondary: List<String>,
    val equipment: String?,
    val alternatives: List<String>,
    val extra: List<String>,
    val unilateral: Boolean,
    val poses: List<String>,
    val synonyms: List<String>,
    val group: String?,
    /** Its MET (the 2024 Compendium's measure of effort), for LiferOS's calorie estimate. */
    val met: Double? = null,
) {
    /** What a set of it is counted in (the same rule as the computer's library). */
    val measure: String get() = if (category == "cardio" || category == "stretching" || force == "static") "time" else "reps"
    val needsNothing: Boolean get() = equipment == null && extra.isEmpty()
}

object Library {
    sealed interface State {
        data object Missing : State
        data class Downloading(val share: Float) : State
        data class Ready(val release: String, val exercises: List<LibExercise>) : State
        data class Failed(val reason: String) : State
    }

    private val _state = MutableStateFlow<State>(State.Missing)
    val state: StateFlow<State> = _state

    private fun root(context: Context) = File(context.filesDir, "repdb")
    private fun dirOf(context: Context, release: String) = File(root(context), release.replace(Regex("[^A-Za-z0-9._-]"), "_"))

    /** The release on this phone, if a whole one is (its data read once, then kept in memory). */
    fun open(context: Context): State {
        (state.value as? State.Ready)?.let { return it }
        val ready = root(context).listFiles()?.firstOrNull { File(it, "ready.json").isFile } ?: return state.value
        val read = runCatching { State.Ready(JSONObject(File(ready, "ready.json").readText()).optString("release"), parse(File(ready, "free.en.json"))) }.getOrNull()
        if (read != null && read.exercises.isNotEmpty()) _state.value = read
        return state.value
    }

    fun has(context: Context, release: String) = File(dirOf(context, release), "ready.json").isFile

    /**
     * Downloads the release (about 30 MB), checks its SHA-256, and unpacks what the phone needs. Off the main thread.
     * A file that isn't the one LiferOS pinned is thrown away, and nothing of it is kept.
     */
    fun download(context: Context, release: RepdbRelease) {
        if (state.value is State.Downloading) return
        _state.value = State.Downloading(0f)
        val dir = dirOf(context, release.release)
        val zip = File(context.cacheDir, "repdb-${release.release}.zip")
        try {
            val digest = MessageDigest.getInstance("SHA-256")
            var connection = URL(release.url).openConnection() as HttpURLConnection
            // GitHub sends release files on from another address: followed (https to https only).
            for (hop in 0 until 5) {
                connection.instanceFollowRedirects = false
                connection.connectTimeout = 15_000
                connection.readTimeout = 30_000
                val code = connection.responseCode
                if (code in 300..399) {
                    val to = connection.getHeaderField("Location") ?: break
                    connection.disconnect()
                    if (!to.startsWith("https://")) throw IllegalStateException("The download went somewhere it shouldn’t.")
                    connection = URL(to).openConnection() as HttpURLConnection
                    continue
                }
                if (code != 200) throw IllegalStateException("RepDB’s download answered $code.")
                break
            }
            val total = connection.contentLengthLong.takeIf { it > 0 } ?: release.bytes
            connection.inputStream.use { input ->
                zip.outputStream().use { out ->
                    val buffer = ByteArray(64 * 1024)
                    var got = 0L
                    var shown = 0f
                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        out.write(buffer, 0, n)
                        digest.update(buffer, 0, n)
                        got += n
                        val share = (got.toFloat() / total).coerceIn(0f, 1f)
                        if (share - shown >= 0.01f) {
                            shown = share
                            _state.value = State.Downloading(share)
                        }
                    }
                }
            }
            connection.disconnect()
            val fingerprint = digest.digest().joinToString("") { "%02x".format(it) }
            if (fingerprint != release.sha256) throw IllegalStateException("The download isn’t the library LiferOS expects (its fingerprint differs), so it isn’t used.")
            // Unpacked beside the old one, then swapped in.
            val fresh = File(root(context), "unpacking").apply { deleteRecursively(); mkdirs() }
            ZipInputStream(zip.inputStream().buffered()).use { z ->
                while (true) {
                    val entry = z.nextEntry ?: break
                    val name = entry.name.replace('\\', '/')
                    val wanted = name == "free.en.json" || (name.startsWith("images/flat/") && name.endsWith(".webp") && !name.contains(".."))
                    if (!entry.isDirectory && wanted) {
                        val target = File(fresh, name.substringAfterLast('/').let { if (name.startsWith("images/")) "images/$it" else it })
                        target.parentFile?.mkdirs()
                        target.outputStream().use { z.copyTo(it) }
                    }
                    z.closeEntry()
                }
            }
            val exercises = parse(File(fresh, "free.en.json"))
            if (exercises.isEmpty()) throw IllegalStateException("RepDB’s download had no exercises in it.")
            File(fresh, "ready.json").writeText(JSONObject().put("release", release.release).put("sha256", release.sha256).toString())
            root(context).listFiles()?.filter { it.name != "unpacking" }?.forEach { it.deleteRecursively() }
            if (!fresh.renameTo(dir)) throw IllegalStateException("The library couldn’t be put in place.")
            pictures.evictAll()
            _state.value = State.Ready(release.release, exercises)
        } catch (e: Exception) {
            File(root(context), "unpacking").deleteRecursively()
            _state.value = State.Failed(
                when (e) {
                    is java.net.UnknownHostException, is java.net.SocketTimeoutException, is java.net.ConnectException -> "The library couldn’t be downloaded: no connection. Try again on Wi‑Fi."
                    else -> e.message ?: "The library couldn’t be downloaded."
                },
            )
        } finally {
            zip.delete()
        }
    }

    private fun parse(file: File): List<LibExercise> {
        val json = JSONObject(file.readText())
        val list = json.optJSONArray("exercises") ?: return emptyList()
        fun strings(o: JSONObject, key: String): List<String> = o.optJSONArray(key)?.let { a -> (0 until a.length()).mapNotNull { a.optString(it).takeIf(String::isNotBlank) } } ?: emptyList()
        fun keys(o: JSONObject, key: String): List<String> = when (val v = o.opt(key)) {
            is String -> listOf(v)
            is org.json.JSONArray -> (0 until v.length()).mapNotNull { v.optString(it).takeIf(String::isNotBlank) }
            null -> emptyList()
            else -> emptyList()
        }
        return (0 until list.length()).mapNotNull { i ->
            val o = list.optJSONObject(i) ?: return@mapNotNull null
            val id = o.optString("id").takeIf { Regex("^[a-z0-9][a-z0-9-]{0,99}$").matches(it) } ?: return@mapNotNull null
            val poses = when (val flat = o.optJSONObject("images")?.opt("flat")) {
                is org.json.JSONArray -> (0 until flat.length()).map { flat.optString(it) }
                is JSONObject -> flat.keys().asSequence().toList()
                else -> emptyList()
            }
            LibExercise(
                ref = "repdb:$id",
                id = id,
                name = o.optString("name").ifBlank { return@mapNotNull null },
                description = o.optString("description"),
                instructions = strings(o, "instructions"),
                tips = strings(o, "tips"),
                category = o.optString("category", "strength"),
                force = o.optString("force_type").ifBlank { null },
                level = o.optString("difficulty").ifBlank { null },
                part = o.optString("body_part").ifBlank { null },
                primary = keys(o, "primary_muscles"),
                secondary = keys(o, "secondary_muscles"),
                equipment = keys(o, "equipment").firstOrNull(),
                alternatives = keys(o, "equipment_alternatives"),
                extra = keys(o, "additional_required_equipment"),
                unilateral = o.optBoolean("is_unilateral"),
                poses = poses,
                synonyms = strings(o, "synonyms"),
                group = o.optString("variation_group").ifBlank { null },
                met = o.optDouble("met").takeIf { !it.isNaN() && it > 0 && it < 30 },
            )
        }
    }

    fun exercises(): List<LibExercise> = (state.value as? State.Ready)?.exercises ?: emptyList()
    fun find(ref: String): LibExercise? = exercises().firstOrNull { it.ref == ref }

    // ---- Pictures ---------------------------------------------------------------------------------------------------

    /** The last pictures drawn (each about 1 MB as a bitmap at 512 px; a gym's worth at most). */
    private val pictures = LruCache<String, ImageBitmap>(24)

    /** A picture of an exercise (a pose: start, peak or main), read at about `px` wide. Off the main thread. */
    fun picture(context: Context, exercise: LibExercise, pose: String, px: Int): ImageBitmap? {
        val ready = state.value as? State.Ready ?: return null
        val key = "${exercise.id}-$pose-$px"
        pictures.get(key)?.let { return it }
        val file = File(dirOf(context, ready.release), "images/${exercise.id}-$pose.webp")
        if (!file.isFile) return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, bounds)
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= px) sample *= 2
        val bitmap = BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
        return bitmap.asImageBitmap().also { pictures.put(key, it) }
    }

    // ---- Finding --------------------------------------------------------------------------------------------------

    private fun fold(text: String) = java.text.Normalizer.normalize(text, java.text.Normalizer.Form.NFKD).replace(Regex("\\p{M}"), "").lowercase()

    /** Exercises matching the words (name first, then other names, muscles and equipment), best first. */
    fun search(text: String, data: TrainingData?, noEquipment: Boolean = false, limit: Int = 60): List<LibExercise> {
        val terms = fold(text).split(Regex("\\s+")).filter { it.isNotBlank() }
        val scored = exercises().mapNotNull { e ->
            if (noEquipment && !e.needsNothing) return@mapNotNull null
            if (terms.isEmpty()) return@mapNotNull e to 1
            val name = fold(e.name)
            val others = e.synonyms.map(::fold)
            val rest = fold((e.primary + e.secondary).joinToString(" ") { data?.muscle(it) ?: words(it) } + " " + (data?.equipmentName(e.equipment) ?: e.equipment.orEmpty()))
            var score = 0
            for (t in terms) {
                score += when {
                    name.startsWith(t) -> 6
                    name.split(Regex("[\\s/-]+")).any { it.startsWith(t) } -> 4
                    name.contains(t) -> 3
                    others.any { it.contains(t) } -> 2
                    rest.contains(t) -> 1
                    else -> return@mapNotNull null
                }
            }
            e to score
        }
        return scored.sortedWith(compareByDescending<Pair<LibExercise, Int>> { it.second }.thenBy { it.first.name }).take(limit).map { it.first }
    }

    /** What to do instead: versions of the same movement first, then the same main muscle. */
    fun swaps(ref: String, limit: Int = 12): List<LibExercise> {
        val e = find(ref) ?: return emptyList()
        val main = e.primary.firstOrNull()
        return exercises().asSequence()
            .filter { it.ref != e.ref && it.category == e.category }
            .map { other ->
                var score = 0.0
                if (e.group != null && other.group == e.group) score += 10
                if (main != null && other.primary.firstOrNull() == main) score += 4 else if (main != null && main in other.primary) score += 2
                if (score > 0 && other.force == e.force) score += 1
                other to score
            }
            .filter { it.second > 0 }
            .sortedWith(compareByDescending<Pair<LibExercise, Double>> { it.second }.thenBy { it.first.name })
            .take(limit).map { it.first }.toList()
    }
}
