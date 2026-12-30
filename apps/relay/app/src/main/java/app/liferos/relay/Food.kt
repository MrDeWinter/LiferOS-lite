package app.liferos.relay

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

/**
 * The food log on the phone: what LiferOS answers (`temple/food`, the window's
 * src/lib/companion/food.ts), kept for when it can't be reached, and what's sent back. A photo is read through
 * The Business on the computer; a small copy of it stays on this phone only.
 */

data class FoodItemV(
    val name: String,
    val grams: Double? = null,
    val serving: String? = null,
    val kcal: Int,
    val protein: Double,
    val carbs: Double,
    val fat: Double,
    val fibre: Double? = null,
    val sugar: Double? = null,
    val barcode: String? = null,
    /** A drink whose ml count toward the day’s water. */
    val drink: Boolean = false,
) {
    fun json(): JSONObject = JSONObject().put("name", name).put("kcal", kcal).put("protein", protein).put("carbs", carbs).put("fat", fat).apply {
        grams?.let { put("grams", it) }
        serving?.let { put("serving", it) }
        fibre?.let { put("fibre", it) }
        sugar?.let { put("sugar", it) }
        barcode?.let { put("barcode", it) }
        if (drink) put("drink", true)
    }

    /** This item at another amount: every number scaled from its grams. */
    fun scaledTo(newGrams: Double): FoodItemV {
        val g = grams ?: return this
        if (g <= 0 || newGrams <= 0) return this
        val k = newGrams / g
        fun r(v: Double) = Math.round(v * k * 10) / 10.0
        return copy(grams = Math.round(newGrams * 10) / 10.0, serving = null, kcal = Math.round(kcal * k).toInt(), protein = r(protein), carbs = r(carbs), fat = r(fat), fibre = fibre?.let { r(it) }, sugar = sugar?.let { r(it) })
    }

    companion object {
        fun of(o: JSONObject): FoodItemV? {
            val name = o.optString("name").trim()
            if (name.isEmpty() || !o.has("kcal")) return null
            return FoodItemV(name, o.dbl("grams"), o.str("serving"), o.optDouble("kcal", 0.0).toInt(), o.optDouble("protein", 0.0), o.optDouble("carbs", 0.0), o.optDouble("fat", 0.0), o.dbl("fibre"), o.dbl("sugar"), o.str("barcode"), o.optBoolean("drink"))
        }
    }
}

data class FoodTotals(val kcal: Int = 0, val protein: Int = 0, val carbs: Int = 0, val fat: Int = 0, val fibre: Int = 0)

fun totalsOf(items: List<FoodItemV>) = FoodTotals(items.sumOf { it.kcal }, items.sumOf { it.protein }.toInt(), items.sumOf { it.carbs }.toInt(), items.sumOf { it.fat }.toInt(), items.sumOf { it.fibre ?: 0.0 }.toInt())

data class MealView(
    val id: String,
    val day: String,
    val at: Long,
    val slot: String,
    val title: String,
    val items: List<FoodItemV>,
    val source: String,
    val planId: String? = null,
    val planMeal: String? = null,
    val by: String? = null,
    val updatedAt: String = "",
) {
    val totals: FoodTotals get() = totalsOf(items)

    fun json(): JSONObject = JSONObject()
        .put("id", id).put("day", day).put("at", Instant.ofEpochMilli(at).toString()).put("slot", slot).put("title", title).put("source", source)
        .put("items", JSONArray(items.map { it.json() }))
        .apply {
            if (planId != null && planMeal != null) put("plan", JSONObject().put("id", planId).put("meal", planMeal))
            by?.let { put("by", it) }
        }

    companion object {
        fun of(o: JSONObject): MealView? {
            val id = o.optString("id")
            val at = runCatching { Instant.parse(o.optString("at")).toEpochMilli() }.getOrNull() ?: return null
            val items = o.optJSONArray("items").objects { FoodItemV.of(it) }
            if (id.isEmpty() || items.isEmpty()) return null
            val plan = o.optJSONObject("plan")
            return MealView(id, o.optString("day"), at, o.optString("slot", "snack"), o.optString("title"), items, o.optString("source", "typed"), plan?.str("id"), plan?.str("meal"), o.str("by"), o.optString("updatedAt"))
        }
    }
}

data class PlannedMealV(val id: String, val slot: String, val title: String, val kcal: Int, val protein: Double, val carbs: Double, val fat: Double)

data class MealPlanV(
    val id: String,
    val title: String,
    val days: List<Int>,
    val active: Boolean,
    val meals: List<PlannedMealV>,
    val kcal: Int,
    /** Planned meal id → the logged meal that followed it (today's plan only). */
    val followed: Map<String, String> = emptyMap(),
    val suggestedBy: String? = null,
    val why: String? = null,
    val replaces: String? = null,
    val changedBy: String? = null,
    val changedWhy: String? = null,
    val undo: Boolean = false,
)

data class FoodTargetsV(val kcal: Int, val protein: Int, val carbs: Int, val fat: Int, val waterMl: Int, val reasons: List<String>, val missing: String?)

data class FastV(val startedAt: Long, val goalHours: Int, val endedAt: Long? = null)

data class FoodData(
    val day: String,
    val targets: FoodTargetsV,
    val totals: FoodTotals,
    val waterMl: Int?,
    val meals: List<MealView>,
    val again: List<MealView>,
    val plan: MealPlanV?,
    val plans: List<MealPlanV>,
    val suggestions: List<MealPlanV>,
    val goal: String,
    val paceKg: Double,
    val activity: String,
    val fast: FastV?,
    val fasts: List<FastV>,
    /** The Food reader's name, when photo reading is set up on the computer. */
    val reader: String?,
    val slots: Map<String, String>,
    val activities: Map<String, String>,
    val credit: String,
    val fetchedAt: Long,
)

/** Today's food in a line (Today's card), from the summary. */
data class FoodGlance(val kcal: Int, val kcalTarget: Int, val protein: Int, val proteinTarget: Int, val waterMl: Int?, val waterTarget: Int, val meals: Int, val fastSince: Long?, val fastGoal: Int?)

fun foodGlanceOf(o: JSONObject?): FoodGlance? {
    if (o == null) return null
    val fast = o.optJSONObject("fast")
    return FoodGlance(o.optInt("kcal"), o.optInt("kcalTarget", 2000), o.optInt("protein"), o.optInt("proteinTarget"), if (o.has("waterMl")) o.optInt("waterMl") else null, o.optInt("waterTarget", 2000), o.optInt("meals"), fast?.let { runCatching { Instant.parse(it.optString("startedAt")).toEpochMilli() }.getOrNull() }, fast?.optInt("goalHours"))
}

private fun planOf(p: JSONObject): MealPlanV? {
    val id = p.optString("id")
    if (id.isEmpty()) return null
    val s = p.optJSONObject("suggested")
    val c = p.optJSONObject("changedBy")
    val followed = p.optJSONObject("followed")
    return MealPlanV(
        id, p.optString("title", "Meal plan"),
        p.optJSONArray("days")?.let { a -> (0 until a.length()).map { a.optInt(it) } } ?: emptyList(),
        p.optBoolean("active", true),
        p.optJSONArray("meals").objects { m -> PlannedMealV(m.optString("id"), m.optString("slot", "snack"), m.optString("title"), m.optInt("kcal"), m.optDouble("protein", 0.0), m.optDouble("carbs", 0.0), m.optDouble("fat", 0.0)) },
        p.optInt("kcal"),
        followed?.keys()?.asSequence()?.associateWith { followed.optString(it) } ?: emptyMap(),
        s?.str("by"), s?.str("why"), s?.str("replaces"), c?.str("by"), c?.str("why"), c?.optBoolean("undo") ?: false,
    )
}

private fun fastOf(o: JSONObject?): FastV? {
    if (o == null) return null
    val start = runCatching { Instant.parse(o.optString("startedAt")).toEpochMilli() }.getOrNull() ?: return null
    return FastV(start, o.optInt("goalHours", 16), o.str("endedAt")?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() })
}

fun foodOf(a: JSONObject, at: Long): FoodData {
    val t = a.optJSONObject("targets") ?: JSONObject()
    val totals = a.optJSONObject("totals") ?: JSONObject()
    val s = a.optJSONObject("settings") ?: JSONObject()
    val labels = a.optJSONObject("labels") ?: JSONObject()
    fun labelsOf(k: String) = labels.optJSONObject(k)?.let { o -> o.keys().asSequence().associateWith { o.optString(it) } } ?: emptyMap()
    return FoodData(
        day = a.optString("day"),
        targets = FoodTargetsV(t.optInt("kcal", 2000), t.optInt("protein"), t.optInt("carbs"), t.optInt("fat"), t.optInt("waterMl", 2000), t.optJSONArray("reasons")?.let { r -> (0 until r.length()).map { r.optString(it) } } ?: emptyList(), t.str("missing")),
        totals = FoodTotals(totals.optInt("kcal"), totals.optInt("protein"), totals.optInt("carbs"), totals.optInt("fat"), totals.optInt("fibre")),
        waterMl = if (a.has("waterMl")) a.optInt("waterMl") else null,
        meals = a.optJSONArray("meals").objects { MealView.of(it) },
        again = a.optJSONArray("again").objects { MealView.of(it) },
        plan = a.optJSONObject("plan")?.let { planOf(it) },
        plans = a.optJSONArray("plans").objects { planOf(it) },
        suggestions = a.optJSONArray("suggestions").objects { planOf(it) },
        goal = s.optString("goal", "keep"),
        paceKg = s.optDouble("paceKg", 0.5),
        activity = s.optString("activity", "light"),
        fast = fastOf(a.optJSONObject("fast")),
        fasts = a.optJSONArray("fasts").objects { fastOf(it) },
        reader = a.optJSONObject("reader")?.str("name"),
        slots = labelsOf("slots").ifEmpty { mapOf("breakfast" to "Breakfast", "lunch" to "Lunch", "dinner" to "Dinner", "snack" to "Snack") },
        activities = labelsOf("activity"),
        credit = a.optString("credit"),
        fetchedAt = at,
    )
}

/** A photo (or a line of words) waiting to be read, or being read, by The Business on the computer. Kept until it's checked. */
data class PendingRead(
    val id: String,
    /** This phone's files of the photos (the small copies for reading). */
    val photos: List<String>,
    val text: String,
    val slot: String,
    val at: Long,
    val state: String = "waiting",
    val problem: String? = null,
) {
    fun json(): JSONObject = JSONObject().put("id", id).put("photos", JSONArray(photos)).put("text", text).put("slot", slot).put("at", at).put("state", state).apply { problem?.let { put("problem", it) } }

    companion object {
        fun of(o: JSONObject) = PendingRead(o.optString("id"), o.optJSONArray("photos")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: emptyList(), o.optString("text"), o.optString("slot", "snack"), o.optLong("at"), o.optString("state", "waiting"), o.str("problem"))
    }
}

/** The usual meal for a time of day, as the computer guesses it. */
fun slotAt(millis: Long): String {
    val t = java.time.LocalTime.ofInstant(Instant.ofEpochMilli(millis), java.time.ZoneId.systemDefault())
    val m = t.hour * 60 + t.minute
    return when {
        m >= 4 * 60 && m < 11 * 60 -> "breakfast"
        m >= 11 * 60 && m < 15 * 60 -> "lunch"
        m >= 17 * 60 + 30 && m < 22 * 60 -> "dinner"
        else -> "snack"
    }
}

private fun JSONObject.str(key: String): String? = optString(key).takeIf { has(key) && !isNull(key) && it.isNotBlank() }
private fun JSONObject.dbl(key: String): Double? = if (has(key) && !isNull(key)) optDouble(key).takeIf { !it.isNaN() } else null
private inline fun <T> JSONArray?.objects(read: (JSONObject) -> T?): List<T> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it)?.let(read) }
