package app.liferos.relay

import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Learning apps on the phone (Learning.kt): which apps count, and a day's minutes as LiferOS counts them
 * (src/lib/temple/learning.ts, whose test has the same cases).
 */
class LearningTest {
    private val min = 60_000L
    private val t0 = 1_800_000_000_000L

    @Test
    fun learningAppsAreGuessedAndTheSwitchesWin() {
        assertTrue(Learning.counts("com.duolingo", emptyMap()))
        assertTrue(Learning.counts("com.ichi2.anki", emptyMap()))
        assertFalse(Learning.counts("com.whatsapp", emptyMap()))
        assertFalse("switched off", Learning.counts("com.duolingo", mapOf("com.duolingo" to false)))
        assertTrue("switched on", Learning.counts("com.example.flags", mapOf("com.example.flags" to true)))
    }

    @Test
    fun aDaysMinutes() {
        assertEquals(0, Learning.minutes(emptyList()))
        assertEquals(12, Learning.minutes(listOf(t0 to t0 + 12 * min)))
        assertEquals("under 5 minutes a day", 0, Learning.minutes(listOf(t0 to t0 + 4 * min)))
        // Three short lessons through the day add up.
        assertEquals(9, Learning.minutes(listOf(t0 to t0 + 3 * min, t0 + 300 * min to t0 + 303 * min, t0 + 600 * min to t0 + 603 * min)))
        // Opened for a reminder for 30 seconds: not counted.
        assertEquals(6, Learning.minutes(listOf(t0 to t0 + 6 * min, t0 + 200 * min to t0 + 200 * min + 30_000)))
        // A look at a message under 90 seconds joins a lesson.
        assertEquals(6, Learning.minutes(listOf(t0 to t0 + 3 * min, t0 + 4 * min to t0 + 7 * min)))
        assertEquals(Learning.MAX_MINUTES, Learning.minutes(listOf(t0 to t0 + 600 * min)))
        assertEquals(7, Learning.xp(15))
    }

    @Test
    fun onlyLearningAppsGoAsTimes() {
        val fronts = listOf(Front("com.duolingo", t0, t0 + 10 * min), Front("com.whatsapp", t0 + 10 * min, t0 + 12 * min), Front("com.duolingo", t0 + 12 * min, t0 + 15 * min))
        val spans = Learning.spans(fronts, emptyMap())
        assertEquals(listOf(t0 to t0 + 10 * min, t0 + 12 * min to t0 + 15 * min), spans)
        val sent = Learning.record("2027-01-15", spans, t0 + 15 * min)
        assertEquals("2027-01-15", sent.getString("day"))
        assertEquals(2, sent.getJSONArray("spans").length())
        assertFalse("no app names", sent.toString().contains("duolingo"))
    }

    @Test
    fun daysOnThePhonesClock() {
        val zone = ZoneId.of("Europe/Lisbon")
        val now = java.time.ZonedDateTime.of(2026, 12, 8, 0, 30, 0, 0, zone).toInstant().toEpochMilli()
        assertEquals("2026-12-08", Learning.dayOf(0, zone, now))
        assertEquals("2026-12-07", Learning.dayOf(1, zone, now))
        val (from, to) = Learning.bounds(0, zone, now)
        assertEquals(24 * 60 * min, to - from)
        assertTrue(now in from until to)
    }
}
