package app.liferos.relay.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import app.liferos.relay.OnlineRunner
import app.liferos.relay.Store
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * LiferCompanion with the computer off (OnlineRunner): signed in to the person's online account, the phone answers
 * itself what LiferOS on the computer would (Today, the Temple, the Workspace, the CRM, Mail, chat with people).
 * Signing in happens on the LiferOS website's own sign-in screen, shown here; mailboxes are added with the phone's own
 * form (MailboxSheet), which the phone's LiferOS checks and keeps. `first`: the phone's way into LiferOS with no computer
 * (the welcome screen, and the phone's own page while no computer is paired), worded as signing in to LiferOS.
 */
@Composable
fun OnlineCard(first: Boolean = false) {
    val context = LocalContext.current
    val store = remember { Store(context) }
    val state by OnlineRunner.state.collectAsState()
    val scope = rememberCoroutineScope()
    var signingIn by remember { mutableStateOf(false) }
    var openingKeys by remember { mutableStateOf(false) }
    var addingMail by remember { mutableStateOf(false) }
    var address by remember { mutableStateOf(store.website) }
    var mailboxes by remember { mutableStateOf<List<PhoneMailbox>>(emptyList()) }
    var removing by remember { mutableStateOf<PhoneMailbox?>(null) }
    val c = Lifer.colors

    // Open while this card shows (its sign-in and mailboxes need it); otherwise it opens only with the computer off.
    DisposableEffect(Unit) {
        OnlineRunner.hold(context, store)
        onDispose { OnlineRunner.release() }
    }

    // The mailboxes on this phone, asked for once it's signed in.
    LaunchedEffect(state) {
        if (state is OnlineRunner.State.Ready) mailboxes = askMailboxes(store, "mailboxes", JSONObject()).getOrDefault(mailboxes)
    }

    LiferCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(LucideIcons.Globe, if (state is OnlineRunner.State.Ready) c.green else c.amber)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(if (first) "Sign in to LiferOS" else "With your computer off", style = Lifer.type.headline, color = c.label)
                Text(
                    when (val s = state) {
                        is OnlineRunner.State.Ready -> if (first) "Signed in as ${s.name}." else "Signed in as ${s.name}. Today, the Temple, your Workspace, the CRM, Mail and chat with people work on this phone even when your computer is off."
                        OnlineRunner.State.SignedOut -> if (first) "With the email and password of your LiferOS account. That’s all LiferCompanion needs: no computer." else "Sign in to your LiferOS account, and this phone keeps working when your computer is off."
                        OnlineRunner.State.Unconfigured -> "That LiferOS website isn’t set up yet."
                        OnlineRunner.State.Loading, OnlineRunner.State.Closed -> "Opening your LiferOS…"
                        OnlineRunner.State.Off -> "Your LiferOS website’s address (where you sign in to LiferOS), to sign in to your account:"
                        is OnlineRunner.State.Failed -> "Your LiferOS website didn’t open: ${s.reason}"
                    },
                    style = Lifer.type.footnote,
                    color = c.muted,
                )
            }
        }
        if (state is OnlineRunner.State.Off || state is OnlineRunner.State.Failed || state is OnlineRunner.State.Unconfigured) {
            OutlinedTextField(value = address, onValueChange = { address = it }, singleLine = true, placeholder = { Text("https://…") }, modifier = Modifier.fillMaxWidth())
            PrimaryButton("Open it", onClick = {
                store.website = address
                OnlineRunner.reload(context, store)
            })
        }
        if (state is OnlineRunner.State.SignedOut) PrimaryButton("Sign in", onClick = { signingIn = true })
        if (state is OnlineRunner.State.Ready) {
            if (!first) Text("Agents, WhatsApp and focus sessions still need your computer.", style = Lifer.type.footnote, color = c.muted)
            // Keys kept in the account (then the person's), not yet opened on this phone.
            if ((state as OnlineRunner.State.Ready).keys == "locked") {
                Hairline()
                Text("Your keys", style = Lifer.type.subhead, color = c.label)
                Text("Your keys, mailboxes and sign-ins are in your account, locked with your LiferOS password. Open them once, and GIFs, Mail and the rest work here too.", style = Lifer.type.footnote, color = c.muted)
                PrimaryButton("Open your keys", onClick = { openingKeys = true })
            }
            Hairline()
            Text("Mail on this phone", style = Lifer.type.subhead, color = c.label)
            if (mailboxes.isEmpty()) {
                Text("Mail with your computer off needs your mailbox on this phone too: add it here, or send it from your computer (LiferOS → Settings → Phone → Send my mailboxes).", style = Lifer.type.footnote, color = c.muted)
            } else {
                mailboxes.forEach { box ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(box.email, style = Lifer.type.subhead, color = c.label, modifier = Modifier.weight(1f))
                        TextButton(onClick = { removing = box }) { Text("Remove", color = c.red, style = Lifer.type.footnote) }
                    }
                }
            }
            SecondaryButton("Add a mailbox", onClick = { addingMail = true })
        }
    }
    if (signingIn) WebSheet("Sign in to LiferOS", onClose = { signingIn = false })
    if (openingKeys) WebSheet("Open your keys", onClose = { openingKeys = false }, done = { it is OnlineRunner.State.Ready && it.keys != "locked" })
    if (addingMail) {
        MailboxSheet(
            store = store,
            defaultName = (state as? OnlineRunner.State.Ready)?.name.orEmpty(),
            onAdded = { mailboxes = it },
            onClose = { addingMail = false },
        )
    }
    removing?.let { box ->
        AlertDialog(
            onDismissRequest = { removing = null },
            title = { Text("Remove ${box.email} from this phone?") },
            text = { Text("Mail on this phone stops showing it while your computer is off. Your email stays on your mail server, and your computer keeps its own copy of the mailbox.") },
            confirmButton = {
                TextButton(onClick = {
                    removing = null
                    scope.launch { askMailboxes(store, "mailbox-remove", JSONObject().put("id", box.id)).onSuccess { mailboxes = it } }
                }) { Text("Remove", color = c.red) }
            },
            dismissButton = { TextButton(onClick = { removing = null }) { Text("Cancel") } },
        )
    }
}

/** A mailbox kept on this phone (never its password: that stays inside the phone's LiferOS). */
data class PhoneMailbox(val id: String, val email: String, val name: String)

/** Asks the phone's own LiferOS about its mailboxes, off the main thread: the list as it is after. */
private suspend fun askMailboxes(store: Store, op: String, args: JSONObject, timeoutMs: Long = 20_000): Result<List<PhoneMailbox>> = withContext(Dispatchers.IO) {
    runCatching {
        val answer = OnlineRunner.ask(store, "phone", op, args, timeoutMs)
        val list = answer?.optJSONArray("mailboxes") ?: org.json.JSONArray()
        (0 until list.length()).map { i -> list.getJSONObject(i).let { PhoneMailbox(it.optString("id"), it.optString("email"), it.optString("name")) } }
    }
}

/**
 * Adding a mailbox on this phone, the way LiferOS's Mail does it (MailSetup.tsx): the email address first, then
 * LiferOS finds its mail servers and asks only for the password, and tries both servers before keeping anything.
 * The servers can be changed when they weren't found, or connecting failed.
 */
@Composable
private fun MailboxSheet(store: Store, defaultName: String, onAdded: (List<PhoneMailbox>) -> Unit, onClose: () -> Unit) {
    val c = Lifer.colors
    val scope = rememberCoroutineScope()
    var email by remember { mutableStateOf("") }
    var name by remember { mutableStateOf(defaultName) }
    var found by remember { mutableStateOf<JSONObject?>(null) }
    var password by remember { mutableStateOf("") }
    var username by remember { mutableStateOf("") }
    var imapHost by remember { mutableStateOf("") }
    var imapPort by remember { mutableStateOf("993") }
    var smtpHost by remember { mutableStateOf("") }
    var smtpPort by remember { mutableStateOf("465") }
    var editing by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf<String?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    val field = OutlinedTextFieldDefaults.colors(focusedBorderColor = c.accent, focusedLabelColor = c.accent, cursorColor = c.accent)
    val shape = RoundedCornerShape(12.dp)

    fun find() {
        busy = "Finding your mail server…"
        problem = null
        scope.launch {
            val result = withContext(Dispatchers.IO) { runCatching { OnlineRunner.ask(store, "phone", "mailbox-find", JSONObject().put("email", email.trim()), 30_000) } }
            busy = null
            result.onSuccess { servers ->
                val s = servers ?: JSONObject()
                found = s
                username = s.optString("username")
                s.optJSONObject("imap")?.let { imapHost = it.optString("host"); imapPort = it.optInt("port", 993).toString() }
                s.optJSONObject("smtp")?.let { smtpHost = it.optString("host"); smtpPort = it.optInt("port", 465).toString() }
                editing = s.optString("found") == "guess"
            }.onFailure { problem = it.message ?: "LiferOS couldn’t look that address up." }
        }
    }

    fun connect() {
        val servers = found ?: return
        busy = "Connecting…"
        problem = null
        scope.launch {
            val args = JSONObject()
                .put("email", email.trim())
                .put("name", name.trim())
                .put("password", password)
                .put("username", username.trim())
                .put("imap", JSONObject().put("host", imapHost.trim()).put("port", imapPort.toIntOrNull() ?: 993))
                .put("smtp", JSONObject().put("host", smtpHost.trim()).put("port", smtpPort.toIntOrNull() ?: 465))
                .put("sentAutomatically", servers.optBoolean("sentAutomatically"))
            val result = askMailboxes(store, "mailbox-add", args, timeoutMs = 60_000)
            busy = null
            result.onSuccess {
                onAdded(it)
                onClose()
            }.onFailure {
                problem = it.message ?: "Connecting didn’t work."
                editing = true
            }
        }
    }

    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(Modifier.fillMaxSize().background(c.background).windowInsetsPadding(WindowInsets.statusBars).imePadding()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Add a mailbox", style = Lifer.type.headline, color = c.label, modifier = Modifier.weight(1f).padding(start = 8.dp))
                TextButton(onClick = onClose) { Text("Cancel") }
            }
            Column(
                Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                val servers = found
                if (servers == null) {
                    Text("Read and write your email on this phone while your computer is off. Your mail stays on your mail server; LiferOS only connects to it.", style = Lifer.type.subhead, color = c.muted)
                    OutlinedTextField(email, { email = it }, label = { Text("Email address") }, singleLine = true, shape = shape, colors = field, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(name, { name = it }, label = { Text("Your name, as people see it") }, singleLine = true, shape = shape, colors = field, modifier = Modifier.fillMaxWidth())
                } else {
                    Text("Sign in to ${email.trim()}", style = Lifer.type.headline, color = c.label)
                    Text(
                        if (servers.optString("found") == "guess") "LiferOS couldn’t look up this address’s mail servers, so these are the usual ones. Your email provider’s help pages have the right ones if connecting fails."
                        else "Found your mail server: $imapHost.",
                        style = Lifer.type.footnote,
                        color = c.muted,
                    )
                    servers.optString("note").takeIf { it.isNotBlank() }?.let { Text(it, style = Lifer.type.footnote, color = c.amber) }
                    OutlinedTextField(password, { password = it }, label = { Text("Password") }, singleLine = true, shape = shape, colors = field, visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
                    Text("Gmail, Outlook and other big providers need an app password, made in your account’s security settings. Kept on this phone only; it goes to your mail server through LiferOS’s mail relay, which keeps nothing.", style = Lifer.type.footnote, color = c.muted)
                    if (editing) {
                        OutlinedTextField(username, { username = it }, label = { Text("Username") }, singleLine = true, shape = shape, colors = field, modifier = Modifier.fillMaxWidth())
                        ServerFields("Incoming mail (IMAP)", imapHost, { imapHost = it }, imapPort, { imapPort = it }, field, shape)
                        ServerFields("Outgoing mail (SMTP)", smtpHost, { smtpHost = it }, smtpPort, { smtpPort = it }, field, shape)
                    } else {
                        TextButton(onClick = { editing = true }) { Text("Change servers", style = Lifer.type.footnote) }
                    }
                }
                problem?.let { Text(it, style = Lifer.type.footnote, color = c.red) }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (servers != null) SecondaryButton("Back", onClick = {
                        found = null
                        password = ""
                        problem = null
                    }, enabled = busy == null)
                    PrimaryButton(
                        busy ?: if (servers == null) "Continue" else "Connect",
                        onClick = { if (servers == null) find() else connect() },
                        enabled = busy == null && (if (servers == null) email.contains('@') else password.isNotEmpty()),
                    )
                }
            }
        }
    }
}

@Composable
private fun ServerFields(label: String, host: String, onHost: (String) -> Unit, port: String, onPort: (String) -> Unit, colors: androidx.compose.material3.TextFieldColors, shape: RoundedCornerShape) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(host, onHost, label = { Text(label) }, singleLine = true, shape = shape, colors = colors, modifier = Modifier.weight(1f))
        OutlinedTextField(port, { onPort(it.filter(Char::isDigit).take(5)) }, label = { Text("Port") }, singleLine = true, shape = shape, colors = colors, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.width(96.dp))
    }
}

/** The phone's own LiferOS, full screen: its sign-in (or opening the keys), closing by itself once it's [done]. */
@Composable
private fun WebSheet(title: String, onClose: () -> Unit, done: (OnlineRunner.State) -> Boolean = { it is OnlineRunner.State.Ready }) {
    val context = LocalContext.current
    val state by OnlineRunner.state.collectAsState()
    if (done(state)) {
        onClose()
        return
    }
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(Modifier.fillMaxSize().background(Lifer.colors.background).windowInsetsPadding(WindowInsets.statusBars)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = Lifer.type.headline, color = Lifer.colors.label, modifier = Modifier.weight(1f).padding(start = 8.dp))
                TextButton(onClick = onClose) { Text("Close") }
            }
            Box(Modifier.weight(1f).fillMaxWidth()) {
                val view = remember { OnlineRunner.viewFor(context) }
                if (view != null) {
                    AndroidView(factory = { view }, modifier = Modifier.fillMaxSize())
                    DisposableEffect(Unit) { onDispose { OnlineRunner.released(context) } }
                } else {
                    Text("Your LiferOS isn’t open yet.", modifier = Modifier.padding(16.dp), color = Lifer.colors.muted)
                }
            }
        }
    }
}
