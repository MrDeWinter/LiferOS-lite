package app.liferos.relay

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.time.LocalDate
import java.util.UUID
import kotlin.math.max
import kotlin.math.roundToInt

/** A meal being checked or changed before it's saved. */
data class MealDraft(
    val id: String?,
    val day: String,
    val at: Long,
    val slot: String,
    val title: String,
    val items: List<FoodItemV>,
    val source: String,
    val planId: String? = null,
    val planMeal: String? = null,
    val by: String? = null,
    /** How sure the Food reader was, and what it said. */
    val sure: String? = null,
    val note: String? = null,
    /** The reading it came from (its photos become the meal's small copy). */
    val readId: String? = null,
    /** The copy it changes (a change from an older copy is refused, not written over it). */
    val base: String? = null,
    val saving: Boolean = false,
    val problem: String? = null,
    /** Each row's numbers as read (or last typed): a new amount scales from these, so rounding never builds up. */
    val bases: List<FoodItemV> = items,
)

data class FoodUi(
    val data: FoodData? = null,
    val loading: Boolean = false,
    val trouble: Trouble? = null,
    /** Photos and words waiting to be read, being read, or read and waiting to be checked. */
    val pending: List<PendingRead> = emptyList(),
    val draft: MealDraft? = null,
    val busy: Boolean = false,
    val problem: String? = null,
    val healthWrite: Boolean = false,
)

interface FoodActions {
    fun refreshFood()
    /** Photos of a meal (taken, or picked), to be read through The Business on the computer. */
    fun photos(uris: List<Uri>)
    fun describe(text: String)
    fun barcode(code: String)
    fun typeIn()
    fun again(mealId: String)
    fun logPlanned(planMealId: String)
    fun editMeal(id: String)
    fun openRead(id: String)
    fun retryRead(id: String)
    fun forgetRead(id: String)
    fun closeDraft()
    fun draftItem(index: Int, item: FoodItemV)
    /** A new amount for a row (g or ml): its numbers scaled from what was read. */
    fun draftAmount(index: Int, grams: Double)
    fun draftAdd()
    fun draftRemove(index: Int)
    fun draftSlot(slot: String)
    /** The day it goes on (today or one of the six before), at the same time of day. */
    fun draftDay(day: String)
    fun draftTitle(title: String)
    fun saveDraft()
    fun deleteMeal(id: String)
    fun acceptPlan(id: String)
    fun dismissPlan(id: String)
    fun undoPlan(id: String)
    fun setGoal(goal: String?, paceKg: Double?, activity: String?)
    fun startFast(goalHours: Int)
    fun endFast(discard: Boolean)
    fun problem(text: String?)
}

/**
 * The food log on this phone: the day from LiferOS, kept for away from it; photos and
 * words read through The Business on the computer (with the computer off they wait here, and are read once it's back);
 * barcodes from Open Food Facts asked from here; every meal checked before it's saved, then saved to LiferOS (waiting
 * in the outbox when it can't be reached) and to Health Connect. A small copy of a meal's photo stays here, never online.
 */
class FoodModel(
    private val context: Context,
    private val store: Store,
    private val scope: CoroutineScope,
    private val forgotten: (Forgotten) -> Unit,
) : FoodActions {
    var ui by mutableStateOf(FoodUi(data = store.food, pending = store.foodReads))
        private set

    private val readsDir get() = File(context.filesDir, "food/reads").apply { mkdirs() }
    private val thumbsDir get() = File(context.filesDir, "food/thumbs").apply { mkdirs() }
    private fun now() = System.currentTimeMillis()

    /** A meal's small photo on this phone, if it has one. */
    fun thumbOf(mealId: String): File? = File(thumbsDir, "$mealId.jpg").takeIf { it.exists() }
    fun readPhoto(path: String): File? = File(path).takeIf { it.exists() }

    private fun keepPending(list: List<PendingRead>) {
        store.foodReads = list
        ui = ui.copy(pending = list)
    }

    private fun updateRead(id: String, change: (PendingRead) -> PendingRead) = keepPending(store.foodReads.map { if (it.id == id) change(it) else it })

    private fun took(json: JSONObject?) {
        json?.optJSONObject("food")?.let { f ->
            store.keepFood(f, now())
            val data = foodOf(f, now())
            ui = ui.copy(data = data)
            FastAlarm.schedule(context, data.fast)
        }
    }

    override fun refreshFood() {
        if (!store.linked || ui.loading) return
        ui = ui.copy(loading = true)
        scope.launch(Dispatchers.IO) {
            val healthWrite = runCatching { Health.canWriteMeals(Health.granted(context)) }.getOrDefault(false)
            val result = runCatching {
                runCatching { Outbox.flush(store) }.onFailure { if (it is Forgotten) throw it }
                Link.ask(store, "temple", "food")
            }
            withContext(Dispatchers.Main) {
                result.fold(
                    { took(it); ui = ui.copy(loading = false, trouble = null, healthWrite = healthWrite) },
                    { e ->
                        if (e is Forgotten) forgotten(e)
                        ui = ui.copy(loading = false, trouble = troubleOf(store, e), healthWrite = healthWrite)
                    },
                )
            }
            // Photos that waited for the computer go now.
            for (r in store.foodReads.filter { it.state == "waiting" }) read(r.id)
        }
    }

    // ---- Reading through The Business -----------------------------------------------------------------------------

    /** A photo made small for reading: at most 1,568 px (the most a vision model reads without shrinking it), JPEG, turned the way it was taken. */
    private fun small(uri: Uri, side: Int, quality: Int): ByteArray {
        val bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { decoder, info, _ ->
            val longest = max(info.size.width, info.size.height)
            if (longest > side) {
                val scale = side.toFloat() / longest
                decoder.setTargetSize((info.size.width * scale).roundToInt().coerceAtLeast(1), (info.size.height * scale).roundToInt().coerceAtLeast(1))
            }
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        }
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)
        bitmap.recycle()
        return out.toByteArray()
    }

    override fun photos(uris: List<Uri>) {
        if (uris.isEmpty()) return
        scope.launch(Dispatchers.IO) {
            val id = UUID.randomUUID().toString().replace("-", "").take(20)
            val files = runCatching {
                uris.take(4).mapIndexed { i, uri -> File(readsDir, "$id-$i.jpg").apply { writeBytes(small(uri, 1568, 82)) }.path }
            }.getOrElse { e ->
                withContext(Dispatchers.Main) { ui = ui.copy(problem = "That photo couldn’t be opened on this phone.") }
                return@launch
            }
            val read = PendingRead(id, files, "", slotAt(now()), now())
            withContext(Dispatchers.Main) { keepPending(store.foodReads + read) }
            read(id)
        }
    }

    override fun describe(text: String) {
        if (text.isBlank()) return
        val read = PendingRead(UUID.randomUUID().toString().replace("-", "").take(20), emptyList(), text.trim().take(600), slotAt(now()), now())
        keepPending(store.foodReads + read)
        scope.launch(Dispatchers.IO) { read(read.id) }
    }

    override fun retryRead(id: String) {
        updateRead(id) { it.copy(state = "waiting", problem = null) }
        scope.launch(Dispatchers.IO) { read(id) }
    }

    override fun forgetRead(id: String) {
        val r = store.foodReads.firstOrNull { it.id == id } ?: return
        r.photos.forEach { File(it).delete() }
        keepPending(store.foodReads.filter { it.id != id })
    }

    /** Asks LiferOS to read it, then asks again every 2 seconds until it's read (5½ minutes at most: The Business may be starting first). */
    private suspend fun read(id: String) {
        val r = store.foodReads.firstOrNull { it.id == id } ?: return
        if (r.state == "reading" || r.state == "read") return
        withContext(Dispatchers.Main) { updateRead(id) { it.copy(state = "reading", problem = null) } }
        val photos = JSONArray(r.photos.mapNotNull { p -> File(p).takeIf { it.exists() }?.let { "data:image/jpeg;base64," + Base64.encodeToString(it.readBytes(), Base64.NO_WRAP) } })
        val args = JSONObject().put("readId", r.id).put("photos", photos).put("text", r.text).put("slot", r.slot)
        try {
            var answer = Link.ask(store, "temple", "food-read", args)?.optJSONObject("read")
            val started = now()
            while (answer?.optString("state") == "reading" && now() - started < 330_000) {
                delay(2000)
                answer = Link.ask(store, "temple", "food-reading", JSONObject().put("readId", r.id))?.optJSONObject("read")
                // While The Business starts on the computer (after an update it can take a few minutes), it says so.
                val starting = answer?.optString("stage") == "starting"
                withContext(Dispatchers.Main) { updateRead(id) { it.copy(problem = if (starting) "Starting The Business on your computer first. This can take a minute or two." else null) } }
                // The window that was reading it went (it reloaded): asked afresh.
                if (answer?.optString("state") == "unknown") answer = Link.ask(store, "temple", "food-read", args)?.optJSONObject("read")
            }
            withContext(Dispatchers.Main) {
                when (answer?.optString("state")) {
                    "read" -> {
                        val reading = answer.optJSONObject("reading") ?: JSONObject()
                        updateRead(id) { it.copy(state = "read", problem = null) }
                        store.keepReading(id, reading)
                        if (ui.draft == null) openRead(id)
                    }
                    "failed" -> updateRead(id) { it.copy(state = "failed", problem = answer.optString("error", "It couldn’t be read.")) }
                    else -> updateRead(id) { it.copy(state = "failed", problem = "It took too long to read. Try again.") }
                }
            }
        } catch (e: Exception) {
            if (e is Forgotten) withContext(Dispatchers.Main) { forgotten(e) }
            val waits = e is Unreachable || (e is Refused && e.code == "closed")
            withContext(Dispatchers.Main) { updateRead(id) { it.copy(state = if (waits) "waiting" else "failed", problem = if (waits) "It’s read when your computer is back (The Business reads it)." else e.message ?: "It couldn’t be read.") } }
        }
    }

    override fun openRead(id: String) {
        val r = store.foodReads.firstOrNull { it.id == id } ?: return
        val reading = store.reading(id) ?: return
        val items = reading.optJSONArray("items")?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it)?.let(FoodItemV::of) } } ?: emptyList()
        // The day it was taken or said, and the meal the person's words (or the reader) named, else the clock's.
        val day = Instant.ofEpochMilli(r.at).atZone(java.time.ZoneId.systemDefault()).toLocalDate().toString()
        val slot = reading.optString("slot").takeIf { it in listOf("breakfast", "lunch", "dinner", "snack") } ?: r.slot
        ui = ui.copy(draft = MealDraft(null, day, r.at, slot, reading.optString("title"), items, if (r.photos.isEmpty()) "text" else "photo", by = reading.optString("by").ifBlank { null }, sure = reading.optString("sure").ifBlank { null }, note = reading.optString("note").ifBlank { null }, readId = id))
    }

    // ---- Other ways in -----------------------------------------------------------------------------------------------

    private fun fresh(source: String, items: List<FoodItemV>, title: String = ""): MealDraft = MealDraft(null, LocalDate.now().toString(), now(), slotAt(now()), title, items, source)

    override fun typeIn() {
        ui = ui.copy(draft = fresh("typed", listOf(FoodItemV("", kcal = 0, protein = 0.0, carbs = 0.0, fat = 0.0))))
    }

    override fun again(mealId: String) {
        val m = ui.data?.again?.firstOrNull { it.id == mealId } ?: ui.data?.meals?.firstOrNull { it.id == mealId } ?: return
        ui = ui.copy(draft = fresh("again", m.items, m.title).copy(slot = m.slot))
    }

    override fun logPlanned(planMealId: String) {
        val plan = ui.data?.plan ?: return
        val p = plan.meals.firstOrNull { it.id == planMealId } ?: return
        ui = ui.copy(draft = fresh("plan", listOf(FoodItemV(p.title, kcal = p.kcal, protein = p.protein, carbs = p.carbs, fat = p.fat)), p.title).copy(slot = p.slot, planId = plan.id, planMeal = p.id))
    }

    override fun editMeal(id: String) {
        val m = ui.data?.meals?.firstOrNull { it.id == id } ?: return
        ui = ui.copy(draft = MealDraft(m.id, m.day, m.at, m.slot, m.title, m.items, m.source, m.planId, m.planMeal, m.by, base = m.updatedAt))
    }

    /** Open Food Facts, asked from this phone (only the barcode is sent). */
    override fun barcode(code: String) {
        val digits = code.filter { it.isDigit() }
        if (digits.length < 6) return
        ui = ui.copy(busy = true, problem = null)
        scope.launch(Dispatchers.IO) {
            val item = runCatching {
                val connection = URL("https://world.openfoodfacts.org/api/v2/product/$digits.json?fields=product_name,generic_name,brands,nutriments,serving_size,serving_quantity,categories_tags").openConnection() as HttpURLConnection
                connection.setRequestProperty("User-Agent", "LiferCompanion (LiferOS)")
                connection.connectTimeout = 10_000
                connection.readTimeout = 15_000
                if (connection.responseCode == 404) return@runCatching null
                val json = JSONObject(connection.inputStream.bufferedReader().readText())
                productItem(digits, json)
            }
            withContext(Dispatchers.Main) {
                item.fold(
                    { found -> ui = if (found == null) ui.copy(busy = false, problem = "Open Food Facts doesn’t have that barcode. Type it in instead.") else ui.copy(busy = false, draft = fresh("barcode", listOf(found), found.name)) },
                    { ui = ui.copy(busy = false, problem = "Open Food Facts couldn’t be reached. Type it in instead.") },
                )
            }
        }
    }

    /** A product from Open Food Facts, at its pack's serving (or 100 g). */
    private fun productItem(code: String, json: JSONObject): FoodItemV? {
        val p = json.optJSONObject("product") ?: return null
        val n = p.optJSONObject("nutriments") ?: return null
        val kcal100 = n.optDouble("energy-kcal_100g").takeIf { !it.isNaN() } ?: n.optDouble("energy_100g").takeIf { !it.isNaN() }?.div(4.184) ?: return null
        val grams = p.optDouble("serving_quantity").takeIf { !it.isNaN() && it > 0 && it < 5000 } ?: 100.0
        val k = grams / 100
        fun g(key: String) = n.optDouble(key).takeIf { !it.isNaN() }?.let { Math.round(it * k * 10) / 10.0 }
        val name = p.optString("product_name").ifBlank { p.optString("generic_name") }.ifBlank { "A packaged food" }
        val brand = p.optString("brands").split(',').firstOrNull()?.trim()?.ifBlank { null }
        // A drink that counts as water: filed under beverages, and not alcoholic ones.
        val tags = p.optJSONArray("categories_tags")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: emptyList()
        val drink = "en:beverages" in tags && tags.none { it.startsWith("en:alcoholic") }
        return FoodItemV(if (brand != null) "$name ($brand)" else name, grams, p.optString("serving_size").ifBlank { null }?.take(40), (kcal100 * k).roundToInt(), g("proteins_100g") ?: 0.0, g("carbohydrates_100g") ?: 0.0, g("fat_100g") ?: 0.0, g("fiber_100g"), g("sugars_100g"), code, drink)
    }

    // ---- Checking and saving -------------------------------------------------------------------------------------------

    private fun draft(change: (MealDraft) -> MealDraft) {
        ui.draft?.let { ui = ui.copy(draft = change(it).copy(problem = null)) }
    }

    override fun closeDraft() {
        ui = ui.copy(draft = null)
    }

    override fun draftItem(index: Int, item: FoodItemV) = draft { d -> d.copy(items = d.items.mapIndexed { i, x -> if (i == index) item else x }, bases = d.items.mapIndexed { i, x -> if (i == index) item else d.bases.getOrNull(i) ?: x }) }
    override fun draftAmount(index: Int, grams: Double) = draft { d ->
        val base = d.bases.getOrNull(index) ?: d.items[index]
        val next = if (base.grams != null) base.scaledTo(grams) else d.items[index].copy(grams = grams)
        d.copy(items = d.items.mapIndexed { i, x -> if (i == index) next else x })
    }
    override fun draftAdd() = draft { d -> val blank = FoodItemV("", kcal = 0, protein = 0.0, carbs = 0.0, fat = 0.0); d.copy(items = d.items + blank, bases = d.bases + blank) }
    override fun draftRemove(index: Int) = draft { d -> d.copy(items = d.items.filterIndexed { i, _ -> i != index }, bases = d.bases.filterIndexed { i, _ -> i != index }) }
    override fun draftSlot(slot: String) = draft { it.copy(slot = slot) }
    override fun draftDay(day: String) = draft { d ->
        val zone = java.time.ZoneId.systemDefault()
        val date = runCatching { LocalDate.parse(day) }.getOrNull()?.takeIf { !it.isAfter(LocalDate.now()) } ?: return@draft d
        val time = Instant.ofEpochMilli(d.at).atZone(zone).toLocalTime()
        d.copy(day = day, at = date.atTime(time).atZone(zone).toInstant().toEpochMilli())
    }
    override fun draftTitle(title: String) = draft { it.copy(title = title.take(120)) }

    override fun saveDraft() {
        val d = ui.draft ?: return
        val items = d.items.filter { it.name.isNotBlank() }
        if (items.isEmpty()) return run { ui = ui.copy(draft = d.copy(problem = "Add at least one thing, with its name and calories.")) }
        val meal = MealView(d.id ?: "meal-phone-${UUID.randomUUID().toString().replace("-", "").take(16)}", Instant.ofEpochMilli(d.at).atZone(java.time.ZoneId.systemDefault()).toLocalDate().toString(), d.at, d.slot, d.title.trim().ifBlank { items.joinToString(", ") { it.name }.take(120) }, items, d.source, d.planId, d.planMeal, d.by)
        ui = ui.copy(draft = d.copy(saving = true, problem = null))
        scope.launch(Dispatchers.IO) {
            // Its photo's small copy stays on this phone, under the meal's id.
            d.readId?.let { rid -> store.foodReads.firstOrNull { it.id == rid }?.photos?.firstOrNull()?.let { p -> runCatching { File(p).copyTo(File(thumbsDir, "${meal.id}.jpg"), overwrite = true) } } }
            val sent = runCatching { Outbox.send(store, "temple", "meal-save", JSONObject().put("meal", meal.json()).apply { d.base?.let { put("baseUpdatedAt", it) } }) }
            Health.writeMeal(context, meal)
            withContext(Dispatchers.Main) {
                sent.fold(
                    { answer ->
                        // Shown at once; LiferOS's answer brings the day as it is now (null: it waits on this phone).
                        ui = ui.copy(data = ui.data?.let { data -> data.copy(meals = listOf(meal) + data.meals.filter { it.id != meal.id }) })
                        took(answer)
                        d.readId?.let { forgetRead(it) }
                        ui = ui.copy(draft = null, trouble = if (answer == null) Trouble("Your meal waits on this phone and goes to LiferOS as soon as it can be reached.", Trouble.Kind.Unreachable) else null)
                        trimThumbs()
                    },
                    { e ->
                        if (e is Forgotten) forgotten(e)
                        ui = ui.copy(draft = d.copy(saving = false, problem = e.message ?: "That meal couldn’t be saved."))
                    },
                )
            }
        }
    }

    /** The newest 300 meals' photos stay. */
    private fun trimThumbs() {
        val files = thumbsDir.listFiles()?.sortedByDescending { it.lastModified() } ?: return
        files.drop(300).forEach { it.delete() }
    }

    override fun deleteMeal(id: String) {
        ui = ui.copy(data = ui.data?.let { d -> d.copy(meals = d.meals.filter { it.id != id }) }, draft = null)
        scope.launch(Dispatchers.IO) {
            Health.deleteMeal(context, id)
            File(thumbsDir, "$id.jpg").delete()
            plan("meal-delete", JSONObject().put("id", id))
        }
    }

    // ---- Plans, targets and fasting ------------------------------------------------------------------------------------

    private suspend fun plan(op: String, args: JSONObject) {
        val sent = runCatching { Outbox.send(store, "temple", op, args) }
        withContext(Dispatchers.Main) {
            sent.fold(
                { answer -> took(answer); ui = ui.copy(trouble = if (answer == null) Trouble("Your change waits on this phone and goes to LiferOS as soon as it can be reached.", Trouble.Kind.Unreachable) else null) },
                { e -> if (e is Forgotten) forgotten(e); ui = ui.copy(problem = e.message ?: "That didn’t go through.") },
            )
        }
    }

    private fun later(op: String, args: JSONObject, local: (FoodData) -> FoodData) {
        ui = ui.copy(data = ui.data?.let(local))
        scope.launch(Dispatchers.IO) { plan(op, args) }
    }

    override fun acceptPlan(id: String) = later("plan-accept", JSONObject().put("id", id)) { d -> d.copy(suggestions = d.suggestions.filter { it.id != id }) }
    override fun dismissPlan(id: String) = later("plan-dismiss", JSONObject().put("id", id)) { d -> d.copy(suggestions = d.suggestions.filter { it.id != id }) }
    override fun undoPlan(id: String) = later("plan-undo", JSONObject().put("id", id)) { d -> d.copy(plans = d.plans.map { if (it.id == id) it.copy(changedBy = null) else it }) }

    override fun setGoal(goal: String?, paceKg: Double?, activity: String?) = later(
        "food-set",
        JSONObject().apply {
            goal?.let { put("goal", it) }
            paceKg?.let { put("paceKg", it) }
            activity?.let { put("activity", it) }
        },
    ) { d -> d.copy(goal = goal ?: d.goal, paceKg = paceKg ?: d.paceKg, activity = activity ?: d.activity) }

    override fun startFast(goalHours: Int) {
        val at = now()
        later("fast-start", JSONObject().put("goalHours", goalHours).put("at", Instant.ofEpochMilli(at).toString())) { d -> d.copy(fast = d.fast?.copy(goalHours = goalHours) ?: FastV(at, goalHours)) }
        FastAlarm.schedule(context, ui.data?.fast ?: FastV(at, goalHours))
    }

    override fun endFast(discard: Boolean) {
        val at = now()
        later("fast-end", JSONObject().put("discard", discard).put("at", Instant.ofEpochMilli(at).toString())) { d -> d.copy(fast = null, fasts = if (discard || d.fast == null) d.fasts else listOf(d.fast.copy(endedAt = at)) + d.fasts) }
        FastAlarm.schedule(context, null)
    }

    override fun problem(text: String?) {
        ui = ui.copy(problem = text)
    }
}
