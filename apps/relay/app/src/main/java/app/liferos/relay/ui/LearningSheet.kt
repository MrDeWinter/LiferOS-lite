package app.liferos.relay.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.liferos.relay.LearnApp
import app.liferos.relay.Learning
import app.liferos.relay.LearningUi
import app.liferos.relay.TempleActions

/**
 * Learning apps (Learning.kt): today's time in them, which apps count (a switch each, kept on this phone), and the
 * other apps used this week to switch on. Opened from the Today strip's Learning tile.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LearningSheet(state: LearningUi, actions: TempleActions) {
    val c = Lifer.colors
    ModalBottomSheet(onDismissRequest = { actions.openLearning(false) }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconTile(LucideIcons.GraduationCap, c.knowledge, size = 34.dp)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text("Learning apps", style = Lifer.type.title, color = c.label)
                    Text("Duolingo and others count by themselves, to Knowledge · Academy.", style = Lifer.type.footnote, color = c.muted)
                }
            }
            val view = state.view
            when {
                view == null -> Text(if (state.loading) "Looking at today…" else "", style = Lifer.type.subhead, color = c.muted)
                !view.allowed -> {
                    Text(
                        "To notice learning apps, Android needs to let LiferCompanion see which app is in front (the same Usage access Reading uses). Find LiferCompanion under Usage access and turn it on, then come back.",
                        style = Lifer.type.subhead,
                        color = c.muted,
                    )
                    SecondaryButton("Open Usage access", onClick = actions::allowUsageAccess, modifier = Modifier.fillMaxWidth())
                    SecondaryButton("I’ve allowed it", onClick = { actions.openLearning(true) }, modifier = Modifier.fillMaxWidth())
                }
                else -> {
                    Text(
                        if (view.minutes > 0) "Today: ${view.minutes} min · +${Learning.xp(view.minutes)} XP" else "Today: nothing counted yet (a day counts from ${Learning.DAY_MIN} minutes)",
                        style = Lifer.type.headline,
                        color = c.label,
                    )
                    Text(
                        "LiferCompanion adds up the time a learning app is in front, every quarter of an hour. 1 XP for every 2 minutes; a minute or more at a time counts. Only the time goes to LiferOS, never which apps.",
                        style = Lifer.type.footnote,
                        color = c.muted,
                    )
                    Text("Counted", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
                    if (view.counted.isEmpty()) Text("No learning app used this week. Switch one on below.", style = Lifer.type.subhead, color = c.muted)
                    for (app in view.counted) AppRow(app, actions)
                    if (view.others.isNotEmpty()) {
                        Text("Other apps this week", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.label)
                        Text("Switch on any you learn with.", style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = c.muted)
                        for (app in view.others) AppRow(app, actions)
                    }
                }
            }
        }
    }
}

@Composable
private fun AppRow(app: LearnApp, actions: TempleActions) {
    val c = Lifer.colors
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
        Column(Modifier.weight(1f)) {
            Text(app.name, style = Lifer.type.body, color = c.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text("Today ${minutesOf(app.todayMs)} · this week ${minutesOf(app.weekMs)}", style = Lifer.type.caption, fontWeight = FontWeight.Normal, color = c.muted)
        }
        Switch(
            checked = app.learning,
            onCheckedChange = { actions.labelLearningApp(app.pkg, it) },
            colors = SwitchDefaults.colors(checkedTrackColor = c.knowledge, checkedThumbColor = Color.White, checkedBorderColor = c.knowledge),
            modifier = Modifier.semantics { contentDescription = "${app.name} counts as learning" },
        )
    }
}

private fun minutesOf(ms: Long): String {
    val m = ms / 60_000
    return if (m >= 60) "${m / 60} h ${m % 60} min" else "$m min"
}
