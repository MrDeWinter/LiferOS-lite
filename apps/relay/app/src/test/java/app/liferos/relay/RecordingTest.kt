package app.liferos.relay

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Runs, walks and rides recorded on the phone (Recording.kt): the track is written exactly as LiferOS reads it
 * (src/lib/training/track.ts; the expected strings are what its encodeInts and encodePolyline give), and the numbers
 * shown while recording add up (distance, splits, the timer without its pauses).
 */
class RecordingTest {
    @Test
    fun writesNumbersAsLiferOSReadsThem() {
        assertEquals("?AB_AA~B_e`|@~jeqlD_wn~aO~~qttItnvs@", Polyline.ints(listOf(0L, 1, -1, 31, 32, -32, 1_000_000, -90_000_000, 180_000_000, 864_000, 5)))
        assertEquals("SSSUU", Polyline.ints(listOf(10L, 20, 30, 41, 52)))
    }

    @Test
    fun writesRoutesAsMapAppsDo() {
        val route = listOf(38.5 to -120.2, 40.7 to -120.95, 43.252 to -126.453)
        assertEquals("_p~iF~ps|U_ulLnnqC_mqNvxq`@", Polyline.route(route))
        Polyline.decodeRoute("_p~iF~ps|U_ulLnnqC_mqNvxq`@").zip(route).forEach { (a, b) ->
            assertEquals(b.first, a.first, 1e-9)
            assertEquals(b.second, a.second, 1e-9)
        }
    }

    @Test
    fun countsDistanceAndSplitsWhileGoing() {
        val stats = LiveStats("run", 1000.0, false)
        val splits = mutableListOf<LiveSplit>()
        // Due north at 3 m/s for ten minutes, one fix a second, with a little wobble.
        for (t in 0..600) {
            val wobble = if (t % 2 == 0) 0.000004 else -0.000004
            stats.add(RecPoint(t.toDouble(), 55.68 + t * 3 / 111_195.0, 12.57 + wobble), t.toDouble())?.let { splits += it }
        }
        assertTrue("about 1,800 m (${stats.distance})", stats.distance in 1760.0..1820.0)
        assertEquals(1, splits.size)
        assertTrue("the first km in about 5:33 (${splits[0].seconds})", splits[0].seconds in 325.0..345.0)
        assertTrue("moving all along (${stats.moving})", stats.moving > 580)
        assertTrue("pace now about 5:33 (${stats.paceNow()})", (stats.paceNow() ?: 0.0) in 320.0..350.0)
    }

    @Test
    fun theTimerLeavesPausesOut() {
        val start = 1_000_000L
        val r = Recording("workout-phone-test", "run", false, "finished", startedAt = start, finishedAt = start + 600_000, pauses = listOf(100.0 to 160.0))
        assertEquals(540.0, r.timerAt(start + 600_000), 1e-9)
        val open = r.copy(state = "paused", finishedAt = 0, pauses = listOf(100.0 to null))
        assertEquals(100.0, open.timerAt(start + 300_000), 1e-9)
    }

    @Test
    fun writesTheTrackLiferOSKeeps() {
        val r = Recording("workout-phone-test", "run", false, "finished", startedAt = 1_764_918_000_000L, finishedAt = 1_764_918_003_000L, pauses = listOf(1.0 to 2.0), laps = listOf(2.0), barometer = true)
        val points = listOf(
            RecPoint(0.0, 55.68, 12.57, alt = 10.0, hr = 120, gpsAlt = 40.0),
            RecPoint(1.0, 55.68001, 12.57, alt = 10.5, hr = null, gpsAlt = 40.2),
            RecPoint(2.5, 55.68002, 12.57, alt = 11.0, hr = 125, gpsAlt = 41.0),
        )
        val json = trackJson(r, points, JSONObject().put("hr", "strap").put("alt", "barometer"))
        assertEquals(1, json.getInt("v"))
        assertEquals(3, json.getInt("n"))
        assertEquals(Polyline.ints(listOf(0L, 10, 25)), json.getString("t"))
        assertEquals(Polyline.ints(listOf(55_680_000L, 55_680_010, 55_680_020)), json.getString("lat"))
        // A missing heart-rate reading is -1; the barometer's height set to GPS's (their usual difference, 30 m).
        assertEquals(Polyline.ints(listOf(120L, -1, 125)), json.getString("hr"))
        assertEquals(Polyline.ints(listOf(400L, 405, 410)), json.getString("alt"))
        assertEquals("[[1,2]]", json.getJSONArray("pauses").toString())
        assertEquals("strap", json.getJSONObject("from").getString("hr"))
    }
}
