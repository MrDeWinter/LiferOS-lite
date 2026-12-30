package app.liferos.relay

import android.content.Context
import android.media.MediaRecorder
import android.os.Build
import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

/** Where in Worlds the person is. */
sealed interface WorldPlace {
    data class World(val id: String) : WorldPlace
    data class Card(val id: String) : WorldPlace
    data class Map(val id: String) : WorldPlace
    data class Chapter(val id: String) : WorldPlace
}

/** Catching an idea: a new card in a world, or words added to a card. */
data class WorldCapture(
    val worldId: String,
    /** Set: words added to this card. Null: a new card. */
    val cardId: String? = null,
    val cardName: String = "",
    val name: String = "",
    val typeId: String = "",
    val text: String = "",
    val sending: Boolean = false,
    val trouble: Trouble? = null,
)

/** A voice memo being recorded for a card. */
data class MemoUi(val cardId: String, val cardName: String, val startedAt: Long = 0L, val sending: Boolean = false, val trouble: Trouble? = null)

data class WorldsUi(
    val home: List<WorldLine>? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    val stack: List<WorldPlace> = emptyList(),
    val world: WorldView? = null,
    val card: WorldCardView? = null,
    val map: WorldMapView? = null,
    val chapter: WorldChapterView? = null,
    /** A world's cards of one type (null: all). */
    val typeFilter: String? = null,
    val query: String = "",
    val placeLoading: Boolean = false,
    val placeTrouble: Trouble? = null,
    val capture: WorldCapture? = null,
    val memo: MemoUi? = null,
    val note: String? = null,
) {
    val place: WorldPlace? get() = stack.lastOrNull()
}

interface WorldsActions {
    fun refreshWorlds()
    fun openWorld(id: String)
    fun openCard(id: String)
    fun openMap(id: String)
    fun openChapter(id: String)
    fun worldsBack()
    fun typeFilter(id: String?)
    fun worldsQuery(text: String)
    fun capture(capture: WorldCapture?)
    fun sendCapture()
    /** The microphone is allowed: recording starts. */
    fun startMemo(cardId: String, cardName: String)
    fun stopMemo(send: Boolean)
    fun worldsNoteSeen()
}

/**
 * Worlds on the phone (Workspace → Worlds), asking LiferOS's window (worlds.ts): read a world's cards, maps and
 * chapters, and catch ideas: a new card, words added to a card, or a voice memo on a card (recorded here as AAC, up to
 * five minutes; Whisper on the computer writes down its words). A capture or memo made while LiferOS can't be reached
 * waits on the phone (Outbox) and goes when it answers again, once.
 */
class WorldsModel(
    private val app: Context,
    private val store: Store,
    private val scope: CoroutineScope,
    private val forgotten: (Forgotten) -> Unit,
) : WorldsActions {
    var ui by mutableStateOf(WorldsUi())
        private set

    private var askedAt = 0L
    private var recorder: MediaRecorder? = null
    private var memoFile: File? = null

    private fun ask(work: () -> JSONObject?, done: (JSONObject?) -> Unit, failed: (Throwable) -> Unit) {
        scope.launch(Dispatchers.IO) {
            val result = runCatching(work)
            withContext(Dispatchers.Main) { result.fold(done) { e -> if (e is Forgotten) forgotten(e) else failed(e) } }
        }
    }

    private fun opId() = UUID.randomUUID().toString().replace("-", "").take(16)

    fun appeared() {
        if (ui.home == null || System.currentTimeMillis() - askedAt > 30_000) refreshWorlds()
    }

    val canGoBack: Boolean get() = ui.capture != null || ui.memo != null || ui.stack.isNotEmpty()

    override fun refreshWorlds() {
        if (!store.linked || ui.loading) return
        askedAt = System.currentTimeMillis()
        ui = ui.copy(loading = true)
        ask({ Link.ask(store, "workspace", "worlds") }, { answer ->
            ui = ui.copy(home = answer?.let(::worldLinesOf) ?: ui.home, loading = false, trouble = null)
        }) { e -> ui = ui.copy(loading = false, trouble = troubleOf(store, e)) }
        ui.place?.let(::load)
    }

    private fun load(place: WorldPlace) {
        val (op, id) = when (place) {
            is WorldPlace.World -> "world" to place.id
            is WorldPlace.Card -> "world-card" to place.id
            is WorldPlace.Map -> "world-map" to place.id
            is WorldPlace.Chapter -> "world-chapter" to place.id
        }
        ui = ui.copy(placeLoading = true, placeTrouble = null)
        ask({ Link.ask(store, "workspace", op, JSONObject().put("id", id)) }, { answer ->
            if (ui.place != place || answer == null) {
                ui = ui.copy(placeLoading = false)
                return@ask
            }
            ui = when (place) {
                is WorldPlace.World -> ui.copy(world = worldViewOf(answer) ?: ui.world)
                is WorldPlace.Card -> ui.copy(card = worldCardOf(answer) ?: ui.card)
                is WorldPlace.Map -> ui.copy(map = worldMapOf(answer) ?: ui.map)
                is WorldPlace.Chapter -> ui.copy(chapter = worldChapterOf(answer) ?: ui.chapter)
            }.copy(placeLoading = false, placeTrouble = null)
        }) { e -> ui = ui.copy(placeLoading = false, placeTrouble = troubleOf(store, e)) }
    }

    private fun go(place: WorldPlace) {
        ui = ui.copy(stack = ui.stack + place)
        load(place)
    }

    override fun openWorld(id: String) {
        ui = ui.copy(world = if (ui.world?.id == id) ui.world else null, typeFilter = null, query = "")
        go(WorldPlace.World(id))
    }

    override fun openCard(id: String) {
        ui = ui.copy(card = if (ui.card?.id == id) ui.card else null)
        go(WorldPlace.Card(id))
    }

    override fun openMap(id: String) {
        ui = ui.copy(map = if (ui.map?.id == id) ui.map else null)
        go(WorldPlace.Map(id))
    }

    override fun openChapter(id: String) {
        ui = ui.copy(chapter = if (ui.chapter?.id == id) ui.chapter else null)
        go(WorldPlace.Chapter(id))
    }

    override fun worldsBack() {
        when {
            ui.memo != null -> stopMemo(false)
            ui.capture != null -> ui = ui.copy(capture = null)
            else -> {
                val stack = ui.stack.dropLast(1)
                ui = ui.copy(stack = stack, placeTrouble = null)
                stack.lastOrNull()?.let(::load) ?: refreshWorlds()
            }
        }
    }

    override fun typeFilter(id: String?) {
        ui = ui.copy(typeFilter = id)
    }

    override fun worldsQuery(text: String) {
        ui = ui.copy(query = text)
    }

    override fun capture(capture: WorldCapture?) {
        ui = ui.copy(capture = capture)
    }

    override fun sendCapture() {
        val c = ui.capture ?: return
        if (c.cardId == null && c.name.isBlank()) {
            ui = ui.copy(capture = c.copy(trouble = Trouble("A card needs a name.", Trouble.Kind.Other)))
            return
        }
        if (c.cardId != null && c.text.isBlank()) return
        ui = ui.copy(capture = c.copy(sending = true, trouble = null))
        val args = JSONObject().put("opId", opId()).put("worldId", c.worldId).put("markdown", c.text.trim())
        if (c.cardId != null) args.put("cardId", c.cardId) else args.put("name", c.name.trim()).put("typeId", c.typeId)
        ask({ Outbox.send(store, "workspace", "world-capture", args) }, { answer ->
            if (answer == null) {
                ui = ui.copy(capture = null, note = "Kept on this phone: it goes to your world as soon as LiferOS can be reached.")
                return@ask
            }
            val card = worldCardOf(answer)
            ui = ui.copy(capture = null, note = if (c.cardId != null) "Added to ${card?.name ?: c.cardName}." else "${card?.name ?: c.name} is in your world.")
            when (val p = ui.place) {
                is WorldPlace.Card -> if (card != null && p.id == card.id) ui = ui.copy(card = card)
                is WorldPlace.World -> load(p)
                else -> Unit
            }
        }) { e -> ui = ui.copy(capture = ui.capture?.copy(sending = false, trouble = troubleOf(store, e))) }
    }

    // ---- Voice memos -----------------------------------------------------------------------------

    override fun startMemo(cardId: String, cardName: String) {
        if (recorder != null) return
        val file = File(app.cacheDir, "memo-${System.currentTimeMillis()}.m4a")
        val r = (if (Build.VERSION.SDK_INT >= 31) MediaRecorder(app) else @Suppress("DEPRECATION") MediaRecorder())
        try {
            r.setAudioSource(MediaRecorder.AudioSource.MIC)
            r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            r.setAudioSamplingRate(32_000)
            r.setAudioEncodingBitRate(48_000)
            r.setMaxDuration(MAX_MEMO_MS)
            r.setOutputFile(file.absolutePath)
            r.setOnInfoListener { _, what, _ -> if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED) scope.launch(Dispatchers.Main) { stopMemo(true) } }
            r.prepare()
            r.start()
        } catch (e: Exception) {
            r.release()
            ui = ui.copy(memo = MemoUi(cardId, cardName, trouble = Trouble("The microphone couldn’t be opened: ${e.message ?: "it’s busy"}.", Trouble.Kind.Other)))
            return
        }
        recorder = r
        memoFile = file
        ui = ui.copy(memo = MemoUi(cardId, cardName, startedAt = System.currentTimeMillis()))
    }

    override fun stopMemo(send: Boolean) {
        val m = ui.memo ?: return
        val r = recorder
        val file = memoFile
        recorder = null
        memoFile = null
        if (r != null) runCatching { r.stop() }
        r?.release()
        if (!send || file == null || !file.exists() || file.length() == 0L) {
            file?.delete()
            ui = ui.copy(memo = null)
            return
        }
        val seconds = ((System.currentTimeMillis() - m.startedAt) / 1000).toInt()
        ui = ui.copy(memo = m.copy(sending = true))
        val worldId = ui.world?.id ?: ""
        ask({
            val data = Base64.encodeToString(file.readBytes(), Base64.NO_WRAP)
            file.delete()
            val files = JSONArray().put(JSONObject().put("name", "memo.m4a").put("type", "audio/mp4").put("data", data))
            Outbox.send(store, "workspace", "world-memo", JSONObject().put("opId", opId()).put("worldId", worldId).put("cardId", m.cardId).put("seconds", seconds).put("files", files))
        }, { answer ->
            if (answer == null) {
                ui = ui.copy(memo = null, note = "Your memo is kept on this phone: it goes to ${m.cardName} as soon as LiferOS can be reached.")
                return@ask
            }
            val card = worldCardOf(answer)
            ui = ui.copy(memo = null, note = "Your memo is on ${m.cardName}. LiferOS on your computer writes down its words.")
            if (card != null && (ui.place as? WorldPlace.Card)?.id == card.id) ui = ui.copy(card = card)
        }) { e -> ui = ui.copy(memo = ui.memo?.copy(sending = false, trouble = troubleOf(store, e))) }
    }

    override fun worldsNoteSeen() {
        ui = ui.copy(note = null)
    }

    companion object {
        const val MAX_MEMO_MS = 5 * 60_000
    }
}
