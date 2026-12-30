package app.liferos.relay

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** Relay and LiferOS seal what they send the same way (vite-plugins/relay/server.mjs). */
class EnvelopeTest {
    // Sealed by LiferOS's seal() with the key 0, 1, … 31.
    private val keyText = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"
    private val iv = "nbogbz5zLZ1vZfrr"
    private val data = "zcHajDwC8SxjEmuFS8oJCz1j7O1mN6gEz544zsVDIYKghThuNfYC"

    @Test
    fun opensWhatLiferOSSealed() {
        val opened = Envelope.open(Envelope.key(keyText), iv, data)
        assertEquals("world", opened.getString("hello"))
        assertEquals(1, opened.getInt("n"))
    }

    @Test
    fun sealsSoItOpensAgain() {
        val key = Envelope.key(keyText)
        val payload = Envelope.stamp(JSONObject().put("action", "sync").put("text", "Hej Anna — ok på mandag? 👍"))
        val (iv, data) = Envelope.seal(key, payload)
        val opened = Envelope.open(key, iv, data)
        assertEquals("Hej Anna — ok på mandag? 👍", opened.getString("text"))
        assertTrue(opened.getLong("at") > 0)
        assertTrue(opened.getString("nonce").isNotEmpty())
    }

    @Test
    fun refusesAnotherKey() {
        val other = Envelope.key("HwAeAB0AHAAbABoAGQAYABcAFgAVABQAEwASABEAEAA")
        try {
            Envelope.open(other, iv, data)
            fail("opened with the wrong key")
        } catch (expected: Exception) {
            // As it should.
        }
    }

    @Test
    fun durations() {
        assertEquals("0:00", Phones.duration(0))
        assertEquals("4:12", Phones.duration(252))
        assertEquals("1:02:03", Phones.duration(3723))
    }
}
