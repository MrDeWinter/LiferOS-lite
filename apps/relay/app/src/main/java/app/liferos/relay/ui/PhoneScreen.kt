package app.liferos.relay.ui

import android.text.format.DateUtils
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.liferos.relay.Pairing
import app.liferos.relay.ScreenActions
import app.liferos.relay.ScreenState
import app.liferos.relay.UpdateOffer
import app.liferos.relay.UpdateStep

/** The page's frame: a back button over a large title, scrolling under the status bar. */
@Composable
private fun Page(title: String, back: String?, onBack: (() -> Unit)?, content: @Composable ColumnScope.() -> Unit) {
    val c = Lifer.colors
    Column(
        Modifier
            .fillMaxSize()
            .background(c.background)
            .verticalScroll(rememberScrollState())
            .windowInsetsPadding(WindowInsets.statusBars)
            .windowInsetsPadding(WindowInsets.navigationBars)
            .padding(horizontal = 16.dp)
            .padding(top = 6.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        if (back != null && onBack != null) {
            Row(
                Modifier
                    .clip(CircleShape)
                    .clickable(role = Role.Button, onClick = onBack)
                    .padding(start = 0.dp, end = 10.dp, top = 6.dp, bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(LucideIcons.ChevronLeft, null, tint = c.accentStrong.takeIf { c.dark } ?: c.accent, modifier = Modifier.size(22.dp))
                Text(back, style = Lifer.type.body, color = c.accentStrong.takeIf { c.dark } ?: c.accent)
            }
        } else {
            Spacer(Modifier.height(6.dp))
        }
        Text(title, style = Lifer.type.largeTitle, color = c.label)
        content()
    }
}

@Composable
private fun Muted(text: String, color: Color = Lifer.colors.muted) {
    Text(text, style = Lifer.type.footnote, color = color)
}

/** A phone that isn't connected yet: what LiferCompanion is, and how to connect it from LiferOS. */
@Composable
fun WelcomeScreen(state: ScreenState) {
    val c = Lifer.colors
    Column(
        Modifier
            .fillMaxSize()
            .background(c.background)
            .verticalScroll(rememberScrollState())
            .windowInsetsPadding(WindowInsets.statusBars)
            .windowInsetsPadding(WindowInsets.navigationBars)
            .padding(horizontal = 16.dp)
            .padding(top = 48.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        BrandMark(72.dp)
        Spacer(Modifier.height(4.dp))
        Text("LiferCompanion", style = Lifer.type.largeTitle, color = c.label, textAlign = TextAlign.Center)
        Text("LiferOS on your phone: your day, your Temple, your Workspace and the games, with your LiferOS account.", style = Lifer.type.subhead, color = c.muted, textAlign = TextAlign.Center)
        Spacer(Modifier.height(8.dp))
        // No computer needed (2026-12-11): the online account is all a phone needs, a computer adds what runs on it.
        OnlineCard(first = true)
        ComputerCard(state)
        LiferCard {
            CardTitle("Kept between your phone and LiferOS")
            Muted("Your account is yours alone: signing in here keeps your phone in step with LiferOS on the website and on your computer. With a computer, the phone also reaches it directly, sealed with this phone’s own key.")
            Muted("Only texts and calls with people in your CRM go to LiferOS. Calls are never recorded.")
        }
        Text("LiferCompanion ${state.version}", style = Lifer.type.caption, color = c.muted)
    }
}

/** LiferCompanion's own page: how it reaches LiferOS, what it may do on this phone, updates, and disconnecting. */
@Composable
fun PhoneScreen(state: ScreenState, step: UpdateStep, actions: ScreenActions, onBack: () -> Unit) {
    var confirmDisconnect by remember { mutableStateOf(false) }
    val c = Lifer.colors
    Page("LiferCompanion", back = "Today", onBack = onBack) {
        state.update?.let { UpdateCard(it, step, actions) }
        // A phone with no computer works from the online account alone (2026-12-11): the computer's parts show with one.
        if (state.paired) ConnectionCard(state)
        OnlineCard(first = !state.paired)
        if (!state.paired) ComputerCard(state)
        LockCard(state, actions)
        PermissionsCard(state, actions)
        if (state.paired) {
            LiferCard {
                CardTitle("What goes to LiferOS")
                Muted(
                    if (state.people > 0) "Texts and calls with the ${state.people} ${if (state.people == 1) "number" else "numbers"} of people in your CRM. Everything else stays on this phone, unread."
                    else "Texts and calls with people in your CRM, once LiferOS has said who they are (open LiferOS on your computer).",
                )
                Muted("Chats that use chat features (RCS) in Google Messages or Samsung Messages aren’t texts, so LiferCompanion doesn’t see them.")
            }
            TextButton(onClick = { confirmDisconnect = true }) { Text("Disconnect from LiferOS", color = c.red, style = Lifer.type.subhead) }
        }
        Text("LiferCompanion ${state.version}", style = Lifer.type.caption, color = c.muted, modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.Center)
    }
    if (confirmDisconnect) {
        AlertDialog(
            onDismissRequest = { confirmDisconnect = false },
            title = { Text("Disconnect from LiferOS?") },
            text = { Text("LiferCompanion stops reaching LiferOS and passing your texts and calls. What’s already in LiferOS stays there. You can connect again with a new code from LiferOS.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmDisconnect = false
                    actions.disconnect()
                }) { Text("Disconnect", color = c.red) }
            },
            dismissButton = { TextButton(onClick = { confirmDisconnect = false }) { Text("Cancel") } },
        )
    }
}

/**
 * Connecting a computer too, for a phone that works from the online account alone: what the desktop app adds (agents,
 * WhatsApp, focus sessions, the CRM's texts and calls from this phone), and how to connect it.
 */
@Composable
private fun ComputerCard(state: ScreenState) {
    val c = Lifer.colors
    LiferCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(LucideIcons.Smartphone, c.muted)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text("LiferOS on a computer (if you have one)", style = Lifer.type.headline, color = c.label)
                Muted("Not needed. The desktop app adds agents, WhatsApp, focus sessions, and your texts and calls with CRM people on their timelines.")
            }
        }
        when (val pairing = state.pairing) {
            Pairing.Busy -> Muted("Connecting to LiferOS…")
            is Pairing.Failed -> Text(pairing.why, style = Lifer.type.subhead, color = c.red)
            else -> Muted("To connect one: on the computer, open LiferOS → Settings → Phone → LiferCompanion → Set up a phone, and scan the code with this phone.")
        }
    }
}

/** Locking LiferCompanion with the fingerprint, face or the phone's screen lock. */
@Composable
private fun LockCard(state: ScreenState, actions: ScreenActions) {
    val c = Lifer.colors
    LiferCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(LucideIcons.Fingerprint, c.accent)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text("Lock LiferCompanion", style = Lifer.type.headline, color = c.label)
                Muted(
                    when {
                        !state.lockAvailable -> "Set a screen lock on this phone first (Android’s Settings → Security)."
                        state.lockOn -> "It asks for your fingerprint or screen lock when it opens, and after a minute away. It’s hidden in the recent apps too."
                        else -> "Ask for your fingerprint or screen lock when it opens: your journal and your day are behind it."
                    },
                )
            }
            Spacer(Modifier.width(8.dp))
            Switch(
                checked = state.lockOn,
                onCheckedChange = actions::setLock,
                enabled = state.lockAvailable || state.lockOn,
                colors = SwitchDefaults.colors(checkedTrackColor = c.green, checkedThumbColor = Color.White, checkedBorderColor = c.green),
            )
        }
    }
}

/** How the phone reaches LiferOS: on the home network, through Tailscale, or waiting. */
@Composable
private fun ConnectionCard(state: ScreenState) {
    val c = Lifer.colors
    LiferCard {
        val way = when (state.via) {
            "tailscale" -> "Through Tailscale"
            "home" -> "On your home network"
            else -> null
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(if (state.via == "tailscale") LucideIcons.Globe else LucideIcons.Smartphone, if (state.connected) c.green else c.amber)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(if (state.connected) way ?: "Connected" else "Waiting for LiferOS", style = Lifer.type.headline, color = c.label)
                val lastIn = if (state.lastContact > 0) DateUtils.getRelativeTimeSpanString(state.lastContact, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString() else "not yet"
                Muted("${state.personName?.let { "$it’s LiferOS" } ?: "LiferOS"} · last in touch $lastIn")
            }
        }
        if (!state.connected && state.status != null) Muted(state.status)
        if (!state.tailscale) {
            Hairline()
            Row(verticalAlignment = Alignment.Top) {
                Icon(LucideIcons.Globe, null, tint = c.muted, modifier = Modifier.size(16.dp).padding(top = 1.dp))
                Spacer(Modifier.width(8.dp))
                Muted("Away from home, your phone reaches LiferOS through Tailscale: install it on this phone and your computer, signed in to the same account. LiferOS → Settings → Phone shows how.")
            }
        }
    }
}

@Composable
private fun PermissionsCard(state: ScreenState, actions: ScreenActions) {
    val c = Lifer.colors
    LiferCard {
        CardTitle("What it may do on this phone")
        Permission(
            title = "Texts",
            detail = "Read and send texts with people in your CRM.",
            ok = state.texts && state.longTexts,
            onAllow = actions::allow,
        ) {
            if (!state.texts && state.askedTexts) {
                Muted("Android keeps texts locked for apps installed from a browser. Tap Allow once, then open App info → ⋮ (or More) → Allow restricted settings, come back and tap Allow again.")
                SecondaryButton("Open App info", onClick = actions::openAppInfo)
            } else if (state.texts && !state.longTexts) {
                Muted("Allow phone calls too when Android asks: it needs that to send long texts and texts with emoji. LiferCompanion never makes or answers calls.")
            }
        }
        Hairline()
        Permission(title = "Calls", detail = "See calls with people in your CRM. They’re never recorded.", ok = state.calls, onAllow = actions::allow)
        Hairline()
        Permission(title = "Notifications", detail = "Ask for a note after a call.", ok = state.notifications, onAllow = actions::allow)
        Hairline()
        Permission(title = "Stay connected", detail = "Keep running when the phone saves battery.", ok = state.battery, onAllow = actions::keepRunning) {
            if (state.samsung) Muted("On Samsung phones also: Settings → Battery → Background usage limits → Never sleeping apps → add LiferCompanion.")
        }
        Hairline()
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Open the note screen after calls", style = Lifer.type.body, color = c.label)
                Muted(if (state.openNotesByItself && !state.overlay) "Needs “Display over other apps” (on Android 15, after Allow restricted settings)." else "Otherwise a notification asks.")
            }
            Switch(
                checked = state.openNotesByItself,
                onCheckedChange = actions::setOpenNotes,
                colors = SwitchDefaults.colors(checkedTrackColor = c.green, checkedThumbColor = Color.White, checkedBorderColor = c.green),
            )
        }
    }
}

@Composable
private fun Permission(title: String, detail: String, ok: Boolean, onAllow: () -> Unit, extra: @Composable ColumnScope.() -> Unit = {}) {
    val c = Lifer.colors
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(title, style = Lifer.type.body, color = c.label)
                Muted(detail)
            }
            Spacer(Modifier.width(10.dp))
            if (ok) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(LucideIcons.Check, null, tint = c.green, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("Allowed", style = Lifer.type.footnote, fontWeight = FontWeight.SemiBold, color = c.green)
                }
            } else {
                PrimaryButton("Allow", onClick = onAllow)
            }
        }
        extra()
    }
}

/** A newer LiferCompanion from LiferOS: Update downloads it and installs it over this one. */
@Composable
private fun UpdateCard(update: UpdateOffer, step: UpdateStep, actions: ScreenActions) {
    val c = Lifer.colors
    LiferCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(LucideIcons.ArrowUpCircle, c.accent)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text("A newer LiferCompanion is ready", style = Lifer.type.headline, color = c.label)
                Muted("Version ${update.versionName}, from your computer. It installs over this one and stays connected.")
            }
        }
        when (step) {
            is UpdateStep.Downloading -> Working("Downloading… ${step.percent}%")
            UpdateStep.Installing -> Working("Installing…")
            UpdateStep.Confirming -> Muted("Android asks before it installs. If you closed its question, tap Update again.")
            is UpdateStep.Failed -> Text(step.why, style = Lifer.type.footnote, color = c.red)
            UpdateStep.Idle -> if (!update.canInstall) Muted("The first time, Android asks whether LiferCompanion may install its updates: turn on Allow from this source, then go back.")
        }
        val busy = step is UpdateStep.Downloading || step == UpdateStep.Installing
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryButton(if (step is UpdateStep.Failed) "Try again" else "Update", onClick = actions::update, enabled = !busy)
            SecondaryButton("In the browser", onClick = actions::updateInBrowser)
        }
    }
}

@Composable
private fun Working(text: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = Lifer.colors.accent)
        Spacer(Modifier.width(10.dp))
        Muted(text)
    }
}
