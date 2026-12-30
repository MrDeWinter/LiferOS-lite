package app.liferos.relay

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.text.format.DateUtils
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.liferos.relay.ui.LiferTheme

/** The note after a call with someone in the CRM: a few words, saved to the call in LiferOS. */
class NotesActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        val callId = intent.getStringExtra(CALL)
        val number = intent.getStringExtra(NUMBER)
        if (callId == null || number == null) {
            finish()
            return
        }
        val name = intent.getStringExtra(NAME) ?: "+$number"
        val seconds = intent.getIntExtra(SECONDS, 0)
        val at = intent.getLongExtra(AT, System.currentTimeMillis())
        val how = when (intent.getStringExtra(DIRECTION)) {
            "out" -> "You called"
            else -> "They called"
        }
        val detail = "$how · ${Phones.duration(seconds)} · ${DateUtils.getRelativeTimeSpanString(at, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS)}"
        setContent {
            LiferTheme {
                NotesScreen(
                    name = name,
                    detail = detail,
                    onSave = { note ->
                        CallNotes.save(this, callId, number, note)
                        finish()
                    },
                    onSkip = { finish() },
                )
            }
        }
    }

    companion object {
        private const val CALL = "call"
        private const val NUMBER = "number"
        private const val NAME = "name"
        private const val SECONDS = "seconds"
        private const val DIRECTION = "direction"
        private const val AT = "at"

        fun intent(context: Context, callId: String, number: String, name: String, seconds: Int, direction: String, at: Long): Intent =
            Intent(context, NotesActivity::class.java)
                .putExtra(CALL, callId)
                .putExtra(NUMBER, number)
                .putExtra(NAME, name)
                .putExtra(SECONDS, seconds)
                .putExtra(DIRECTION, direction)
                .putExtra(AT, at)
    }
}

@Composable
private fun NotesScreen(name: String, detail: String, onSave: (String) -> Unit, onSkip: () -> Unit) {
    var note by rememberSaveable { mutableStateOf("") }
    val focus = remember { FocusRequester() }
    Scaffold(containerColor = MaterialTheme.colorScheme.background) { padding ->
        Column(
            Modifier
                .padding(padding)
                .imePadding()
                .fillMaxSize()
                .padding(horizontal = 20.dp, vertical = 16.dp),
        ) {
            Text("Call with $name", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onBackground)
            Spacer(Modifier.height(4.dp))
            Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(16.dp))
            OutlinedTextField(
                value = note,
                onValueChange = { note = it },
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 160.dp)
                    .focusRequester(focus),
                shape = RoundedCornerShape(14.dp),
                placeholder = { Text("What was said, what happens next…") },
            )
            Spacer(Modifier.height(16.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                TextButton(onClick = onSkip) { Text("Not now") }
                Spacer(Modifier.width(8.dp))
                Button(onClick = { onSave(note.trim()) }, enabled = note.isNotBlank()) { Text("Save note") }
            }
            Spacer(Modifier.height(12.dp))
            Text(
                "The note goes on the call in LiferOS, on $name’s timeline. Calls are never recorded.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
    LaunchedEffect(Unit) { focus.requestFocus() }
}
