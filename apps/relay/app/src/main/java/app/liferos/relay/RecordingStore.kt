package app.liferos.relay

import org.json.JSONArray
import org.json.JSONObject

/**
 * What the phone keeps for runs, walks and rides (Recording.kt): the one being recorded (at every change, so the app
 * closing loses nothing), this phone's own choices (auto-pause, spoken splits, the sport last recorded), the Bluetooth
 * sensors paired with it, and the last activities' pages as LiferOS gave them, to look at with no signal.
 */

var Store.recording: Recording?
    get() = prefs.getString("recording", null)?.let { runCatching { Recording.of(JSONObject(it)) }.getOrNull() }
    set(value) = prefs.edit().apply { if (value == null) remove("recording") else putString("recording", value.json().toString()) }.apply()

/** Auto-pause when standing still (on by default). */
var Store.autoPause: Boolean
    get() = prefs.getBoolean("moveAutoPause", true)
    set(value) = prefs.edit().putBoolean("moveAutoPause", value).apply()

/** A spoken split at each km or mile (off by default: headphones, or not). */
var Store.spokenSplits: Boolean
    get() = prefs.getBoolean("moveSpoken", false)
    set(value) = prefs.edit().putBoolean("moveSpoken", value).apply()

/** A buzz at each split (on by default). */
var Store.splitBuzz: Boolean
    get() = prefs.getBoolean("moveBuzz", true)
    set(value) = prefs.edit().putBoolean("moveBuzz", value).apply()

/** Keep the screen on while recording (off by default, for the battery). */
var Store.moveScreenOn: Boolean
    get() = prefs.getBoolean("moveScreenOn", false)
    set(value) = prefs.edit().putBoolean("moveScreenOn", value).apply()

/** The sport chosen last (the record card starts on it). */
var Store.lastSport: String
    get() = prefs.getString("moveSport", "walk") ?: "walk"
    set(value) = prefs.edit().putString("moveSport", value).apply()

/** A Bluetooth sensor paired with this phone: heart rate, footpod, bike speed and cadence, power. */
data class PairedSensor(val address: String, val name: String, val kind: String) {
    fun json(): JSONObject = JSONObject().put("address", address).put("name", name).put("kind", kind)
}

var Store.sensors: List<PairedSensor>
    get() = prefs.getString("moveSensors", null)?.let { text ->
        runCatching { JSONArray(text).let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { PairedSensor(it.optString("address"), it.optString("name"), it.optString("kind")) } } }.getOrNull()
    } ?: emptyList()
    set(value) = prefs.edit().putString("moveSensors", JSONArray(value.map { it.json() }).toString()).apply()

/** An activity's page as LiferOS last gave it (the newest 12 kept). */
fun Store.keepActivityPage(id: String, page: JSONObject) {
    val order = (prefs.getString("movePages", "") ?: "").split('\n').filter { it.isNotBlank() && it != id }
    val keep = (listOf(id) + order).take(12)
    prefs.edit().apply {
        putString("movePage.$id", page.toString())
        for (old in order.drop(11)) remove("movePage.$old")
        putString("movePages", keep.joinToString("\n"))
    }.apply()
}

/** Runs other apps save in Health Connect come to LiferOS too (on unless switched off), and the ones sent already. */
var Store.healthActivities: Boolean
    get() = prefs.getBoolean("moveHealth", true)
    set(value) = prefs.edit().putBoolean("moveHealth", value).apply()

var Store.hcSent: List<String>
    get() = (prefs.getString("moveHcSent", "") ?: "").split('\n').filter { it.isNotBlank() }
    set(value) = prefs.edit().putString("moveHcSent", value.takeLast(400).joinToString("\n")).apply()

var Store.hcCheckedAt: Long
    get() = prefs.getLong("moveHcChecked", 0L)
    set(value) = prefs.edit().putLong("moveHcChecked", value).apply()

fun Store.activityPage(id: String): JSONObject? = prefs.getString("movePage.$id", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
