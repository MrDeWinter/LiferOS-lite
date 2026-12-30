package app.liferos.relay

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal

/**
 * Locking LiferCompanion (optional, LiferCompanion's own page): it asks for the fingerprint, face or the phone's
 * own screen lock when it opens, and again after a minute away, because it shows the person's journal and their
 * day. Android's own prompt does the asking; nothing about it is kept here but whether it's on.
 */
object AppLock {
    /** Locked again after this long away. */
    const val AWAY_MS = 60_000L

    /** The phone has a screen lock (so there's something to ask for). */
    fun available(context: Context): Boolean = context.getSystemService(KeyguardManager::class.java).isDeviceSecure

    /** Asks; `done(true)` once the person is recognised, `done(false)` if they backed out or it failed. */
    fun ask(activity: Activity, title: String, done: (Boolean) -> Unit) {
        val builder = BiometricPrompt.Builder(activity)
            .setTitle(title)
            .setSubtitle("Your journal and your day are behind this.")
        if (Build.VERSION.SDK_INT >= 30) {
            // Weak includes strong (a fingerprint or face), and the screen lock is always there as the other way.
            builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL)
        } else {
            @Suppress("DEPRECATION")
            builder.setDeviceCredentialAllowed(true)
        }
        val prompt = runCatching { builder.build() }.getOrElse {
            done(false)
            return
        }
        var answered = false
        val answer = { ok: Boolean ->
            if (!answered) {
                answered = true
                done(ok)
            }
        }
        runCatching {
            prompt.authenticate(
                CancellationSignal(),
                activity.mainExecutor,
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult?) = answer(true)
                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence?) = answer(false)
                },
            )
        }.onFailure { answer(false) }
    }
}
