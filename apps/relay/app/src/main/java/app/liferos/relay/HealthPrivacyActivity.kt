package app.liferos.relay

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.liferos.relay.ui.Lifer
import app.liferos.relay.ui.LiferTheme
import app.liferos.relay.ui.PrimaryButton

/**
 * What LiferCompanion does with health data, in plain words: Health Connect shows it when the person asks why it
 * wants to read their data (and won't ask them at all without it).
 */
class HealthPrivacyActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent {
            LiferTheme {
                val c = Lifer.colors
                Column(
                    Modifier.fillMaxSize().background(c.background).windowInsetsPadding(WindowInsets.safeDrawing).verticalScroll(rememberScrollState()).padding(24.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Text("Your health in LiferOS", style = Lifer.type.largeTitle, color = c.label)
                    for (line in LINES) Text(line, style = Lifer.type.body, color = c.label)
                    PrimaryButton("Done", ::finish)
                }
            }
        }
    }

    private companion object {
        val LINES = listOf(
            "LiferCompanion reads what you allow in Health Connect: steps, distance, floors, calories, workouts (with your heart rate during them), sleep, heart rate and heart-rate variability, weight, height and body fat, water, food, blood oxygen, breathing rate and VO2 max.",
            "It sends them, a day at a time, only to LiferOS on your own computer, sealed with this phone's own key, over your home Wi‑Fi or your own Tailscale. Nothing goes to anyone else.",
            "LiferOS turns them into Vitality XP in the Temple and your Energy for the day, by fixed rules, and shows them on your Body tab. No AI reads them.",
            "If you use LiferOS online, only each day's totals go to your own account there, private to you. The hour by hour and each workout's times stay on your computer and this phone.",
            "You choose what it may read in Health Connect, and can take it back there at any time. On your computer, Settings → The Temple can forget what came in.",
        )
    }
}
