package app.liferos.relay

import org.json.JSONObject

/**
 * What the phone keeps for Training (Training.kt): what LiferOS last said (the plan, last time's sets, the labels),
 * for the gym with no signal, and the workout being done, so closing the app or the phone stopping it loses nothing.
 */

fun Store.keepTraining(answer: JSONObject, at: Long) {
    prefs.edit().putString("training", answer.toString()).putLong("trainingAt", at).apply()
}

val Store.training: TrainingData?
    get() {
        val text = prefs.getString("training", null) ?: return null
        return runCatching { trainingOf(JSONObject(text), prefs.getLong("trainingAt", 0)) }.getOrNull()
    }

/** The workout being done on this phone (null when there's none). */
var Store.session: Session?
    get() = prefs.getString("trainingSession", null)?.let { runCatching { Session.of(JSONObject(it)) }.getOrNull() }
    set(value) = prefs.edit().apply { if (value == null) remove("trainingSession") else putString("trainingSession", value.json().toString()) }.apply()

/** The workout finished last (kept a while, so one finished by mistake can carry on: TrainingModel.keepGoing). */
var Store.lastFinished: Session?
    get() = prefs.getString("trainingLastFinished", null)?.let { runCatching { Session.of(JSONObject(it)) }.getOrNull() }
    set(value) = prefs.edit().apply { if (value == null) remove("trainingLastFinished") else putString("trainingLastFinished", value.json().toString()) }.apply()

/** Keep the screen on while a workout's screen shows (the person's choice; off by default, for the battery). */
var Store.trainingScreenOn: Boolean
    get() = prefs.getBoolean("trainingScreenOn", false)
    set(value) = prefs.edit().putBoolean("trainingScreenOn", value).apply()

/** A ring at the end of rest (on by default). */
var Store.restSound: Boolean
    get() = prefs.getBoolean("restSound", true)
    set(value) = prefs.edit().putBoolean("restSound", value).apply()
