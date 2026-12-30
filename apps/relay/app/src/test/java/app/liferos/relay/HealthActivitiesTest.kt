package app.liferos.relay

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

/**
 * Runs other apps saved in Health Connect (HealthActivities.kt): what goes to LiferOS for
 * a session is its workout, its route as LiferOS's own track (track.ts reads the same whole-number streams) and the
 * watch's readings by time; an indoor one goes without a route, and the same session always has the same id.
 */
class HealthActivitiesTest {
    private val start = Instant.parse("2026-11-30T07:00:00Z")
    private fun file(payload: JSONObject, name: String): JSONObject? {
        val files = payload.getJSONArray("files")
        for (i in 0 until files.length()) {
            val f = files.getJSONObject(i)
            if (f.getString("name") == name) return JSONObject(String(java.util.Base64.getDecoder().decode(f.getString("data"))))
        }
        return null
    }

    private val run = HealthActivities.Session(
        id = "hc-session-1",
        start = start,
        end = start.plusSeconds(1800),
        sport = "run",
        indoor = false,
        title = "Lunch run",
        app = "Garmin Connect",
        route = (0 until 10).map { HealthActivities.RoutePoint(it * 1.0, 55.69 + it * 0.00003, 12.55, 20.0 + it) },
        hr = (0 until 10).map { it * 1.0 to 140 + it },
        cad = listOf(0.0 to 170, 5.0 to 172),
        distanceM = 5012.0,
        steps = 5100,
        kcal = 410.0,
        activeS = 1750.0,
    )

    @Test
    fun sendsTheWorkoutWithItsRouteAndReadings() {
        val p = HealthActivities.payload(run, Instant.parse("2026-12-01T10:00:00Z"), "km", ZoneId.of("UTC"))
        val w = p.getJSONObject("workout")
        assertTrue(w.getString("id").matches(Regex("workout-hc-[0-9a-f]{8,16}")))
        assertEquals(HealthActivities.idOf("hc-session-1"), w.getString("id"))
        assertEquals("2026-11-30", w.getString("day"))
        assertEquals("Lunch run", w.getString("title"))
        assertEquals("health", w.getJSONObject("imported").getString("from"))
        assertEquals(5100, w.getInt("steps"))
        assertTrue(w.getString("notes").contains("Garmin Connect"))
        val a = w.getJSONObject("activity")
        assertEquals("run", a.getString("sport"))
        assertEquals(5012.0, a.getDouble("distanceM"), 0.01)
        assertEquals(1750.0, a.getDouble("movingS"), 0.01)
        assertEquals(1800.0, a.getDouble("elapsedS"), 0.01)
        assertEquals(149, a.getInt("maxHr"))
        assertTrue(a.getJSONArray("sensors").toString().contains("watch"))
        val track = file(p, "track.json")!!
        assertEquals(10, track.getInt("n"))
        assertEquals(Polyline.ints((0 until 10).map { it * 10L }), track.getString("t"))
        assertEquals(Polyline.ints((0 until 10).map { Math.round((55.69 + it * 0.00003) * 1e6) }), track.getString("lat"))
        assertEquals("file", track.getJSONObject("from").getString("alt"))
        val samples = file(p, "samples.json")!!
        assertEquals(10, samples.getJSONArray("hr").length())
        assertEquals(172, samples.getJSONArray("cad").getJSONArray(1).getInt(1))
        assertEquals(start.toString(), samples.getString("start"))
    }

    @Test
    fun indoorsItGoesWithoutARoute() {
        val p = HealthActivities.payload(run.copy(indoor = true, title = null), Instant.parse("2026-12-01T10:00:00Z"), "mi", ZoneId.of("UTC"))
        assertNull(file(p, "track.json"))
        val w = p.getJSONObject("workout")
        assertTrue(w.getJSONObject("activity").getBoolean("indoor"))
        assertEquals("mi", w.getJSONObject("activity").getString("splitUnit"))
        assertTrue(w.getString("title").isNotBlank())
        assertFalse(w.getJSONObject("activity").getJSONArray("sensors").toString().contains("gps"))
    }

    @Test
    fun onlyRunsWalksHikesAndRides() {
        assertEquals("run" to false, HealthActivities.sportOf(androidx.health.connect.client.records.ExerciseSessionRecord.EXERCISE_TYPE_RUNNING))
        assertEquals("ride" to true, HealthActivities.sportOf(androidx.health.connect.client.records.ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY))
        assertNull(HealthActivities.sportOf(androidx.health.connect.client.records.ExerciseSessionRecord.EXERCISE_TYPE_YOGA))
    }
}
