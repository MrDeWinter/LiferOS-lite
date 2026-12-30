package app.liferos.relay

import android.content.Context
import android.telephony.PhoneNumberUtils
import android.telephony.TelephonyManager
import java.util.Locale

/** Numbers written the way LiferOS writes them: digits with the country code ("4512345678"). */
object Phones {
    /** The country numbers without a country code belong to: the network's, else the SIM's, else the phone's language. */
    fun country(context: Context): String {
        val telephony = context.getSystemService(TelephonyManager::class.java)
        val iso = telephony?.networkCountryIso?.takeIf { it.isNotBlank() } ?: telephony?.simCountryIso?.takeIf { it.isNotBlank() } ?: Locale.getDefault().country
        return iso.uppercase(Locale.ROOT)
    }

    /** Digits with the country code, or null for what isn't a phone number (a sender's name, a short code). */
    fun digits(raw: String?, country: String): String? {
        val written = raw?.trim().orEmpty()
        if (written.none { it.isDigit() }) return null
        val e164 = PhoneNumberUtils.formatNumberToE164(written, country)
            ?: if (written.startsWith("+") || written.startsWith("00")) "+" + written.removePrefix("00").filter { it.isDigit() } else null
        val digits = e164?.filter { it.isDigit() } ?: return null
        return digits.takeIf { it.length in 6..15 }
    }

    /** "4:12" or "1:02:03". */
    fun duration(seconds: Int): String {
        val h = seconds / 3600
        val m = (seconds % 3600) / 60
        val s = seconds % 60
        return if (h > 0) String.format(Locale.ROOT, "%d:%02d:%02d", h, m, s) else String.format(Locale.ROOT, "%d:%02d", m, s)
    }
}
