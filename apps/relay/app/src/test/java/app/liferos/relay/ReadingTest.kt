package app.liferos.relay

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Reading on the phone (Reading.kt): the apps in front are worked out from Android's usage events as the session
 * ends, pauses are taken out, and the minutes shown are what LiferOS counts (src/lib/temple/reading.ts, whose test
 * has the same cases).
 */
class ReadingTest {
    private val min = 60_000L
    private val t0 = 1_800_000_000_000L
    private val resumed = 1 // UsageEvents.Event.ACTIVITY_RESUMED
    private val paused = 2 // ACTIVITY_PAUSED
    private val screenOff = 16 // SCREEN_NON_INTERACTIVE

    @Test
    fun appsInFrontFromUsageEvents() {
        val events = listOf(
            Triple(resumed, "app.liferos.relay", t0 - 10 * min), // already in front when it starts
            Triple(paused, "app.liferos.relay", t0 + min),
            Triple(resumed, "com.amazon.kindle", t0 + min),
            Triple(screenOff, "android", t0 + 20 * min), // the screen went off: nothing in front
            Triple(resumed, "com.amazon.kindle", t0 + 25 * min),
            Triple(resumed, "com.whatsapp", t0 + 30 * min),
            Triple(paused, "com.amazon.kindle", t0 + 30 * min + 100), // the old app's pause after the new one's resume
        )
        val fronts = ReadingRules.fronts(events, t0, t0 + 40 * min)
        assertEquals(
            listOf(
                Front("app.liferos.relay", t0, t0 + min),
                Front("com.amazon.kindle", t0 + min, t0 + 20 * min),
                Front("com.amazon.kindle", t0 + 25 * min, t0 + 30 * min),
                Front("com.whatsapp", t0 + 30 * min, t0 + 40 * min),
            ),
            fronts,
        )
    }

    @Test
    fun pausesAreTakenOut() {
        val fronts = ReadingRules.withoutPauses(listOf(Front("k", t0, t0 + 30 * min)), listOf((t0 + 10 * min) to (t0 + 15 * min)))
        assertEquals(listOf(Front("k", t0, t0 + 10 * min), Front("k", t0 + 15 * min, t0 + 30 * min)), fronts)
    }

    @Test
    fun countsWhatLiferOSCounts() {
        val r = RunningReading("r", "", "phone", startedAt = t0, finishedAt = t0 + 60 * min)
        // A quick look at a message joins two stretches; a long one ends it; each counts from 5 minutes.
        assertEquals(6, ReadingRules.minutes(r.copy(fronts = listOf(Front("com.amazon.kindle", t0, t0 + 3 * min), Front("com.whatsapp", t0 + 3 * min, t0 + 4 * min), Front("com.amazon.kindle", t0 + 4 * min, t0 + 7 * min))), emptyMap()))
        assertEquals(0, ReadingRules.minutes(r.copy(fronts = listOf(Front("com.amazon.kindle", t0, t0 + 3 * min), Front("com.amazon.kindle", t0 + 10 * min, t0 + 13 * min))), emptyMap()))
        // The person's own word beats the guess.
        val chrome = listOf(Front("com.android.chrome", t0, t0 + 20 * min))
        assertEquals(20, ReadingRules.minutes(r.copy(fronts = chrome), emptyMap()))
        assertEquals(0, ReadingRules.minutes(r.copy(fronts = chrome), mapOf("com.android.chrome" to false)))
        assertEquals(0, ReadingRules.minutes(r.copy(fronts = listOf(Front("com.whatsapp", t0, t0 + 20 * min))), emptyMap()))
        assertEquals(20, ReadingRules.minutes(r.copy(fronts = listOf(Front("com.whatsapp", t0, t0 + 20 * min))), mapOf("com.whatsapp" to true)))
        // Another device: the timer, pauses left out.
        assertEquals(45, ReadingRules.minutes(r.copy(where = "other", pauses = listOf((t0 + 10 * min) to (t0 + 25 * min))), emptyMap()))
        assertEquals(22, ReadingRules.xp(45))
    }

    @Test
    fun liferOSGetsTimesNeverNames() {
        val r = RunningReading("r", "Dune", "phone", startedAt = t0, finishedAt = t0 + 30 * min, fronts = listOf(Front("com.amazon.kindle", t0, t0 + 20 * min), Front("com.whatsapp", t0 + 20 * min, t0 + 30 * min)))
        val sent = r.record(emptyMap())
        assertEquals("[[${t0},${t0 + 20 * min}]]", sent.getJSONArray("spans").toString())
        assertEquals(false, sent.toString().contains("whatsapp") || sent.toString().contains("kindle"))
        // Kept on the phone and read back whole.
        assertEquals(r, RunningReading.of(org.json.JSONObject(r.json().toString())))
    }

    @Test
    fun byHand() {
        val zone = java.time.ZoneId.of("Europe/Copenhagen")
        val now = java.time.ZonedDateTime.of(2026, 12, 8, 21, 7, 0, 0, zone).toInstant().toEpochMilli()
        // Today it starts so it ends about now; earlier days at 20:00.
        assertEquals(20 * 60 + 35, ReadingByHand.defaultStart(0, 30, zone, now))
        assertEquals(20 * 60, ReadingByHand.defaultStart(3, 30, zone, now))
        assertEquals(java.time.ZonedDateTime.of(2026, 12, 6, 20, 0, 0, 0, zone).toInstant().toEpochMilli(), ReadingByHand.startOf(2, 20 * 60, zone, now))
        assertEquals("Yesterday", ReadingByHand.dayWords(1, zone, now))
        // What can't be added says why; what can says nothing.
        assertEquals(null, ReadingByHand.problem(0, 20 * 60 + 35, 30, zone, now))
        assertEquals(true, ReadingByHand.problem(0, 21 * 60, 30, zone, now)!!.contains("end after now"))
        assertEquals(true, ReadingByHand.problem(0, 22 * 60, 30, zone, now)!!.contains("hasn’t happened"))
        assertEquals(true, ReadingByHand.problem(7, 20 * 60, 30, zone, now)!!.contains("last 7 days"))
        assertEquals(true, ReadingByHand.problem(1, 20 * 60, 4, zone, now)!!.contains("Under 5"))
        // LiferOS gets the same change as a session, marked as added by hand.
        val sent = ReadingByHand.record("rh1", " Dune ", t0, 40)
        assertEquals("other", sent.getString("where"))
        assertEquals(true, sent.getBoolean("manual"))
        assertEquals(t0 + 40 * min, sent.getLong("finishedAt"))
        assertEquals("Dune", sent.getString("title"))
    }
}
