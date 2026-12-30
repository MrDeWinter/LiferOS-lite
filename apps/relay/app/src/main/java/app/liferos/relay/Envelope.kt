package app.liferos.relay

import org.json.JSONObject
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Seals what goes between the phone and LiferOS with the key the pairing code carried (AES-256-GCM:
 * a fresh 12-byte nonce each time, the tag after the text, as LiferOS's vite-plugins/relay/server.mjs
 * expects). Everything sent says when it was sent and carries a one-off token, so nothing recorded
 * on the network can be played back.
 */
object Envelope {
    private val random = SecureRandom()

    /** The key as the pairing link carries it (base64url, 32 bytes). */
    fun key(text: String): SecretKeySpec {
        val bytes = Base64.getUrlDecoder().decode(text.trim())
        require(bytes.size == 32) { "That isn't a Relay key." }
        return SecretKeySpec(bytes, "AES")
    }

    /** Adds when it was sent and a one-off token. */
    fun stamp(payload: JSONObject): JSONObject {
        val nonce = ByteArray(12).also(random::nextBytes)
        return payload.put("at", System.currentTimeMillis()).put("nonce", Base64.getUrlEncoder().withoutPadding().encodeToString(nonce))
    }

    /** The sealed payload: its nonce (iv) and the sealed text with its tag, both base64. */
    fun seal(key: SecretKeySpec, payload: JSONObject): Pair<String, String> {
        val iv = ByteArray(12).also(random::nextBytes)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, iv))
        val data = cipher.doFinal(payload.toString().toByteArray(Charsets.UTF_8))
        return Base64.getEncoder().encodeToString(iv) to Base64.getEncoder().encodeToString(data)
    }

    /** Opens what LiferOS sealed; throws when it wasn't sealed with this key. */
    fun open(key: SecretKeySpec, iv: String, data: String): JSONObject {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, Base64.getDecoder().decode(iv)))
        return JSONObject(String(cipher.doFinal(Base64.getDecoder().decode(data)), Charsets.UTF_8))
    }
}
