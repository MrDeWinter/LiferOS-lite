package app.liferos.relay.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.liferos.relay.DoneSet
import app.liferos.relay.LibExercise
import app.liferos.relay.Library
import app.liferos.relay.Session
import app.liferos.relay.SessionExercise
import app.liferos.relay.Training
import app.liferos.relay.TrainingActions
import app.liferos.relay.TrainingData
import app.liferos.relay.TrainingUi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/**
 * A workout on the phone (TrainingModel): one exercise at a time with last time's sets and the steppers for the next
 * one, a big Done, rest counting down (it rings from WorkoutService with the screen off too), and Swap and Add for a
 * taken machine. Solid, high-contrast cards rather than the Temple's glass, to read in a bright gym; large targets for
 * one hand. Closing it keeps the workout going (the notification brings it back).
 */
@Composable
fun WorkoutScreen(ui: TrainingUi, actions: TrainingActions) {
    val c = Lifer.colors
    val result = ui.result
    Box(Modifier.fillMaxSize().background(c.background)) {
        if (result != null && ui.session == null) {
            ResultView(ui, actions)
            return@Box
        }
        val s = ui.session ?: return@Box
        val data = ui.data
        val unit = data?.unit ?: "kg"
        var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
        // The clock and rest go on while this is on screen (the notification has them otherwise).
        LaunchedEffect(s.id) {
            while (true) {
                now = System.currentTimeMillis()
                delay(250)
            }
        }
        var confirm by remember { mutableStateOf<String?>(null) }
        var felt by remember { mutableStateOf<Int?>(null) }
        Column(
            Modifier
                .fillMaxSize()
                .windowInsetsPadding(WindowInsets.statusBars)
                .windowInsetsPadding(WindowInsets.navigationBars),
        ) {
            TopBar(s, now, onHide = { actions.openWorkout(false) }, onFinish = { confirm = "finish" })
            Column(
                Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Rest(s, now, actions)
                if (s.exercises.isEmpty()) {
                    SolidCard {
                        Text("Nothing in this workout yet", style = Lifer.type.headline, color = c.label)
                        Text("Add the exercises you’re doing, one at a time.", style = Lifer.type.footnote, color = c.secondary)
                        PrimaryButton("Add an exercise", { actions.trainSheet("add") }, Modifier.fillMaxWidth(), icon = LucideIcons.Plus)
                    }
                } else {
                    ExerciseStrip(s, actions)
                    val e = s.exercises[s.current.coerceIn(s.exercises.indices)]
                    Current(e, s, data, unit, now, actions)
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        SecondaryButton("Swap", { actions.trainSheet("swap") }, Modifier.weight(1f), icon = LucideIcons.Repeat)
                        SecondaryButton("Add", { actions.trainSheet("add") }, Modifier.weight(1f), icon = LucideIcons.Plus)
                        if (e.done.isEmpty()) SecondaryButton("Take out", { actions.removeExercise(s.current) }, Modifier.weight(1f), color = c.red, icon = LucideIcons.Trash)
                    }
                }
                ui.trouble?.let { Banner(LucideIcons.CircleAlert, it.text, c.amber) }
            }
        }
        if (ui.sheet != null) FindSheet(ui, actions)
        if (ui.platesAt != null) PlatesSheet(ui, actions)
        when (confirm) {
            "finish" -> AlertDialog(
                onDismissRequest = { confirm = null },
                title = { Text("Finish the workout?") },
                text = {
                    // How hard it felt gives its effort score (with no heart-rate strap) and its place in your fitness.
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        if (s.exercises.any { !it.finished }) Text("Some exercises have sets left. What you did goes to LiferOS; what you didn’t, doesn’t count.")
                        Text("How hard was it?", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
                        for (row in listOf(1..5, 6..10)) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            for (n in row) {
                                val on = felt == n
                                Box(
                                    Modifier
                                        .weight(1f)
                                        .heightIn(min = 44.dp)
                                        .clip(CircleShape)
                                        .background(if (on) c.accent.copy(alpha = 0.22f) else c.fill)
                                        .border(BorderStroke(if (on) 2.dp else 0.dp, if (on) c.accent else c.fill), CircleShape)
                                        .clickable(role = Role.Button) { felt = if (felt == n) null else n }
                                        .semantics { contentDescription = "$n of 10, ${app.liferos.relay.Moves.felt(n)}" },
                                    contentAlignment = Alignment.Center,
                                ) { Text("$n", style = Lifer.type.headline, color = c.label) }
                            }
                        }
                        Text(felt?.let { "$it of 10: ${app.liferos.relay.Moves.felt(it)}" } ?: "1 is very easy, 10 all out. You can leave it.", style = Lifer.type.footnote, color = c.secondary)
                    }
                },
                confirmButton = { TextButton({ confirm = null; actions.finishWorkout(felt) }) { Text("Finish") } },
                dismissButton = {
                    Row {
                        TextButton({ confirm = "discard" }) { Text("Throw away", color = c.red) }
                        TextButton({ confirm = null }) { Text("Keep going") }
                    }
                },
            )
            "discard" -> AlertDialog(
                onDismissRequest = { confirm = null },
                title = { Text("Throw this workout away?") },
                text = { Text("Its sets go, and nothing of it reaches LiferOS.") },
                confirmButton = { TextButton({ confirm = null; actions.discardWorkout() }) { Text("Throw away", color = c.red) } },
                dismissButton = { TextButton({ confirm = null }) { Text("Keep it") } },
            )
        }
    }
}

/** A solid card (the workout reads on these, not on glass). */
@Composable
private fun SolidCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val c = Lifer.colors
    val shape = RoundedCornerShape(18.dp)
    Column(
        modifier.fillMaxWidth().clip(shape).background(c.card).border(BorderStroke(1.dp, c.separator), shape).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        content = content,
    )
}

private fun clock(ms: Long): String {
    val total = (ms / 1000).coerceAtLeast(0)
    val h = total / 3600
    val m = (total % 3600) / 60
    val sec = total % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, sec) else "%d:%02d".format(m, sec)
}

@Composable
private fun TopBar(s: Session, now: Long, onHide: () -> Unit, onFinish: () -> Unit) {
    val c = Lifer.colors
    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Button, onClick = onHide).semantics { contentDescription = "Hide the workout (it keeps going)" },
            contentAlignment = Alignment.Center,
        ) { Icon(LucideIcons.ChevronDown, null, tint = c.label, modifier = Modifier.size(24.dp)) }
        Column(Modifier.weight(1f).padding(horizontal = 4.dp)) {
            Text(s.title, style = Lifer.type.headline, color = c.label, maxLines = 1)
            // A paired heart-rate strap's reading, when it's there (WorkoutService keeps it for the workout's heart).
            val bpm = app.liferos.relay.Sensors.fresh(app.liferos.relay.Sensors.heart, now)
            Text(listOfNotNull(clock(now - s.startedAt), "${s.setsDone} ${if (s.setsDone == 1) "set" else "sets"} done", bpm?.let { "♥ $it bpm" }).joinToString(" · "), style = Lifer.type.footnote, color = c.secondary)
        }
        PrimaryButton("Finish", onFinish)
    }
}

/** Rest counting down, with +30 s and Skip; when it's over, said until the next set. */
@Composable
private fun Rest(s: Session, now: Long, actions: TrainingActions) {
    val c = Lifer.colors
    val until = s.restUntil ?: return
    val left = until - now
    val over = left <= 0 || s.restRang
    val shape = RoundedCornerShape(18.dp)
    Column(
        Modifier.fillMaxWidth().clip(shape).background(if (over) c.green.copy(alpha = 0.14f) else c.accent.copy(alpha = 0.12f)).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(LucideIcons.Timer, null, tint = if (over) c.green else c.accent, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(8.dp))
            Text(if (over) "Rest’s over" else "Rest", style = Lifer.type.headline, color = c.label, modifier = Modifier.weight(1f))
            Text(if (over) "" else clock(left + 999), style = Lifer.type.largeTitle.copy(fontSize = 34.sp), color = c.label, modifier = Modifier.semantics { contentDescription = "${(left / 1000).coerceAtLeast(0)} seconds of rest left" })
        }
        if (!over && s.restTotal > 0) Track((left.toFloat() / (s.restTotal * 1000f)).coerceIn(0f, 1f), Brush.horizontalGradient(listOf(c.accent, c.accentStrong)))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (!over) SecondaryButton("+30 s", { actions.moreRest(30) }, Modifier.weight(1f))
            SecondaryButton(if (over) "Got it" else "Skip", actions::skipRest, Modifier.weight(1f))
        }
    }
}

/** The workout's exercises as chips: done, on screen, to come. */
@Composable
private fun ExerciseStrip(s: Session, actions: TrainingActions) {
    val c = Lifer.colors
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        IconStep(LucideIcons.ChevronLeft, "Exercise before", s.current > 0) { actions.showExercise(s.current - 1) }
        Text(
            "Exercise ${s.current + 1} of ${s.exercises.size}",
            style = Lifer.type.subhead.copy(fontWeight = FontWeight.SemiBold),
            color = c.secondary,
            textAlign = TextAlign.Center,
            modifier = Modifier.weight(1f),
        )
        IconStep(LucideIcons.ChevronRight, "Next exercise", s.current < s.exercises.size - 1) { actions.showExercise(s.current + 1) }
    }
}

@Composable
private fun IconStep(icon: ImageVector, label: String, enabled: Boolean, onClick: () -> Unit) {
    val c = Lifer.colors
    Box(
        Modifier.size(48.dp).clip(CircleShape).background(if (enabled) c.fill else androidx.compose.ui.graphics.Color.Transparent).border(BorderStroke(1.dp, if (enabled) androidx.compose.ui.graphics.Color.Transparent else c.separator), CircleShape).clickable(enabled = enabled, role = Role.Button, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Icon(icon, null, tint = if (enabled) c.label else c.muted, modifier = Modifier.size(22.dp)) }
}

@Composable
private fun Current(e: SessionExercise, s: Session, data: TrainingData?, unit: String, now: Long, actions: TrainingActions) {
    val c = Lifer.colors
    val lib = remember(e.ref) { Library.find(e.ref) }
    SolidCard {
        Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f)) {
                Text(e.name, style = Lifer.type.largeTitle.copy(fontSize = 26.sp, lineHeight = 31.sp), color = c.label)
                val muscles = lib?.primary?.joinToString(", ") { data?.muscle(it) ?: it }.orEmpty()
                if (muscles.isNotBlank()) Text(muscles, style = Lifer.type.footnote, color = c.secondary)
                if (e.group != null) Text("Superset", style = Lifer.type.caption, color = c.temple.pink)
            }
        }
        if (lib != null && lib.poses.isNotEmpty()) Poses(lib)
        data?.last?.get(e.ref)?.let { last ->
            Text("Last time: " + last.sets.filter { it.kind != "warmup" }.joinToString(" · ") { Training.setWords(DoneSet(it.kind, it.reps, it.weightKg, it.seconds, it.metres), unit) }, style = Lifer.type.subhead, color = c.secondary)
        }
        // LiferOS's next target for it (the steppers start there), and why.
        e.why?.let { why ->
            Row(verticalAlignment = Alignment.Top) {
                Icon(LucideIcons.TrendingUp, null, tint = c.vitality, modifier = Modifier.padding(top = 2.dp).size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(why, style = Lifer.type.footnote, color = c.label)
            }
        }
        // Cardio says its goal itself (below).
        if (e.category != "cardio") Text("Plan: " + e.planned.groupBy { Training.planWords(it, unit) }.entries.joinToString(" · ") { (words, sets) -> "${sets.size} × $words" }, style = Lifer.type.footnote, color = c.muted)
        // The sets done so far.
        e.done.forEachIndexed { i, set ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(if (set.kind == "warmup") "W" else if (set.kind == "drop") "D" else "${e.done.take(i + 1).count { it.kind == "work" }}", style = Lifer.type.subhead.copy(fontWeight = FontWeight.SemiBold), color = c.muted, modifier = Modifier.width(28.dp))
                Text(Training.setWords(set, unit), style = Lifer.type.body, color = c.label, modifier = Modifier.weight(1f))
                Icon(LucideIcons.Check, null, tint = c.green, modifier = Modifier.size(18.dp))
            }
        }
        Hairline()
        if (e.category == "cardio") Cardio(e, s, now, actions) else NextSet(e, unit, actions, data?.plates != null)
    }
}

/** The exercise's pictures (start and end of the movement, side by side) from this phone's library. */
@Composable
private fun Poses(lib: LibExercise) {
    val context = LocalContext.current
    val two = "start" in lib.poses && "peak" in lib.poses
    val poses = if (two) listOf("start", "peak") else lib.poses.take(1)
    val pictures = poses.map { pose -> pose to produceState<ImageBitmap?>(null, lib.id, pose) { value = withContext(Dispatchers.IO) { Library.picture(context, lib, pose, 480) } }.value }
    // Android's "Remove animations" (developer options, or accessibility): the two shown still, side by side.
    val still = remember { runCatching { android.provider.Settings.Global.getFloat(context.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }.getOrDefault(false) }
    if (two && !still) {
        // The start, a soft fade to the end of the movement, and back, as on the computer: it moves only during the
        // fade (0.45 s), and holds still in between, so the screen isn't redrawn the rest of the time.
        var end by remember(lib.id) { mutableStateOf(false) }
        LaunchedEffect(lib.id) {
            while (true) {
                delay(1300)
                end = !end
            }
        }
        val fade by androidx.compose.animation.core.animateFloatAsState(if (end) 1f else 0f, androidx.compose.animation.core.tween(450), label = "poses")
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { Box(
            Modifier.fillMaxWidth(0.72f).aspectRatio(1f).clip(RoundedCornerShape(16.dp)).background(androidx.compose.ui.graphics.Color.White)
                .semantics { contentDescription = "${lib.name}: the starting position and the end of the movement, shown in turn" },
        ) {
            pictures[0].second?.let { Image(it, null, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize()) }
            pictures[1].second?.let { Image(it, null, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize().graphicsLayer { alpha = fade }) }
        } }
        return
    }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
        for ((pose, picture) in pictures) {
            Box(Modifier.weight(1f).aspectRatio(1f).clip(RoundedCornerShape(14.dp)).background(androidx.compose.ui.graphics.Color.White)) {
                picture?.let { Image(it, contentDescription = "${lib.name}, ${if (pose == "start") "starting position" else if (pose == "peak") "end of the movement" else "how it looks"}", contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize()) }
            }
        }
        if (poses.size == 1) Spacer(Modifier.weight(1f))
    }
}

/**
 * Cardio (a run, a ride): its goal, Start, then its clock while the person is in their own app (a running app, like
 * Zombies, Run!) until Stop; then the time with the distance and steps Health Connect has for it, to check and tick.
 */
@Composable
private fun Cardio(e: SessionExercise, s: Session, now: Long, actions: TrainingActions) {
    val c = Lifer.colors
    val goal = e.planned.firstOrNull()
    val goalWords = listOfNotNull(goal?.seconds?.let { "${Training.secondsWords(it)}" }, goal?.metres?.let { Training.metresWords(it) }).joinToString(" · ")
    val since = s.cardioSince
    if (goalWords.isNotBlank()) Text("Goal: $goalWords", style = Lifer.type.headline, color = c.label)
    when {
        since != null -> {
            val elapsed = now - since
            Text(clock(elapsed), style = Lifer.type.largeTitle.copy(fontSize = 52.sp, lineHeight = 58.sp), color = c.label, modifier = Modifier.fillMaxWidth().semantics { contentDescription = "${elapsed / 60_000} minutes going" }, textAlign = TextAlign.Center)
            goal?.seconds?.let { g -> Track((elapsed / (g * 1000f)).coerceIn(0f, 1f), Brush.horizontalGradient(listOf(c.vitality, c.temple.pink))) }
            if (s.cardioRang) Text("Time goal reached.", style = Lifer.type.subhead, color = c.green)
            Text("Switch to your running app now if you use one; LiferCompanion keeps the time and rings at your goal. Come back and press Stop when you’re done.", style = Lifer.type.footnote, color = c.secondary)
            PrimaryButton("Stop", actions::stopCardio, Modifier.fillMaxWidth().heightIn(min = 56.dp), icon = LucideIcons.Square)
        }
        s.cardioTo != null && e.draft.seconds != null -> {
            s.cardioFound?.let { Text(it, style = Lifer.type.footnote, color = c.secondary) }
            Stepper("Time", Training.secondsWords(e.draft.seconds), { actions.adjust("seconds", -1) }, { actions.adjust("seconds", 1) })
            Stepper("Distance", e.draft.metres?.let { Training.metresWords(it) } ?: "—", { actions.adjust("metres", -1) }, { actions.adjust("metres", 1) })
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                SecondaryButton("Read again", actions::readCardio, Modifier.weight(1f), icon = LucideIcons.RefreshCw)
            }
            PrimaryButton("Done", actions::doneSet, Modifier.fillMaxWidth().heightIn(min = 56.dp), icon = LucideIcons.Check)
        }
        else -> {
            Text("Press Start, then go to your running app if you use one (its distance and steps come from Health Connect when you stop).", style = Lifer.type.footnote, color = c.secondary)
            PrimaryButton("Start", actions::startCardio, Modifier.fillMaxWidth().heightIn(min = 56.dp), icon = LucideIcons.Play)
        }
    }
}

/** The steppers for the next set, and Done. */
@Composable
private fun NextSet(e: SessionExercise, unit: String, actions: TrainingActions, plates: Boolean) {
    val c = Lifer.colors
    val d = e.draft
    val number = e.done.count { it.kind == "work" } + 1
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(if (e.finished) "One more set?" else "Set ${e.done.size + 1} of ${e.plannedSets}", style = Lifer.type.headline, color = c.label, modifier = Modifier.weight(1f))
        ChoiceChip(when (d.kind) { "warmup" -> "Warm-up"; "drop" -> "Drop set"; else -> "Work set" }, d.kind != "work", { actions.adjust("kind", 1) })
    }
    when (e.measure) {
        "time" -> Stepper("Time", Training.secondsWords(d.seconds ?: 0), { actions.adjust("seconds", -1) }, { actions.adjust("seconds", 1) })
        "distance" -> Stepper("Distance", "${d.metres ?: 0} m", { actions.adjust("metres", -1) }, { actions.adjust("metres", 1) })
        else -> {
            Stepper("Weight", d.weightKg?.let { Training.shown(it, unit) } ?: "Bodyweight", { actions.adjust("weight", -1) }, { actions.adjust("weight", 1) })
            Stepper("Reps", "${d.reps ?: 0}", { actions.adjust("reps", -1) }, { actions.adjust("reps", 1) })
            // Which plates go on each side for the weight on the steppers.
            if (plates && (d.weightKg ?: 0.0) > 0) TextButton({ actions.showPlates(d.weightKg) }, Modifier.fillMaxWidth()) { Text("Which plates for ${Training.shown(d.weightKg ?: 0.0, unit)}?", color = c.accent) }
        }
    }
    PrimaryButton(if (d.kind == "work") "Done · set $number" else "Done", actions::doneSet, Modifier.fillMaxWidth().heightIn(min = 56.dp), icon = LucideIcons.Check)
    if (e.done.isNotEmpty() || e.finished) TextButton(actions::undoSet, Modifier.fillMaxWidth()) { Text("Undo the last set", color = c.secondary) }
}

@Composable
private fun Stepper(label: String, value: String, onLess: () -> Unit, onMore: () -> Unit) {
    val c = Lifer.colors
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = Lifer.type.subhead, color = c.secondary, modifier = Modifier.width(76.dp))
        StepButton(LucideIcons.Minus, "Less $label", onLess)
        Text(value, style = Lifer.type.largeTitle.copy(fontSize = 28.sp), color = c.label, textAlign = TextAlign.Center, modifier = Modifier.weight(1f).semantics { contentDescription = "$label: $value" })
        StepButton(LucideIcons.Plus, "More $label", onMore)
    }
}

@Composable
private fun StepButton(icon: ImageVector, label: String, onClick: () -> Unit) {
    val c = Lifer.colors
    Box(
        Modifier.size(56.dp).clip(CircleShape).background(c.fill).clickable(role = Role.Button, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Icon(icon, null, tint = c.label, modifier = Modifier.size(24.dp)) }
}

/** Finding an exercise to add, or one to do instead (versions of the same movement first). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun FindSheet(ui: TrainingUi, actions: TrainingActions) {
    val c = Lifer.colors
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val swapping = ui.sheet == "swap"
    val current = ui.session?.let { it.exercises.getOrNull(it.current) }
    val ready = ui.library is Library.State.Ready
    val found: List<Pair<String, String>> = remember(ui.search, ui.sheet, ui.library, current?.ref) {
        val lib = if (swapping && ui.search.isBlank() && current != null) Library.swaps(current.ref) else Library.search(ui.search, ui.data, limit = 40)
        val own = ui.data?.own.orEmpty().filter { ui.search.isBlank() || it.name.contains(ui.search, ignoreCase = true) }
        own.map { it.ref to "${it.name} · yours" } + lib.map { it.ref to "${it.name} · ${ui.data?.equipmentName(it.equipment) ?: it.equipment.orEmpty()}" }
    }
    ModalBottomSheet(onDismissRequest = { actions.trainSheet(null) }, sheetState = state, containerColor = c.card) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(if (swapping) "Instead of ${current?.name ?: "this"}" else "Add an exercise", style = Lifer.type.headline, color = c.label)
            OutlinedTextField(ui.search, actions::trainSearch, singleLine = true, placeholder = { Text("Find one: bench, glutes, kettlebell…") }, modifier = Modifier.fillMaxWidth())
            if (!ready) Text("The exercise library isn’t on this phone yet: download it from the Temple’s Train view. Your own exercises are here.", style = Lifer.type.footnote, color = c.secondary)
            LazyColumn(Modifier.fillMaxWidth().heightIn(max = 420.dp)) {
                items(found, key = { it.first }) { (ref, line) ->
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 52.dp).clip(RoundedCornerShape(10.dp)).clickable { if (swapping) actions.swapExercise(ref) else actions.addExercise(ref) }.padding(horizontal = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(if (swapping) LucideIcons.Repeat else LucideIcons.Plus, null, tint = c.accent, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(10.dp))
                        Text(line, style = Lifer.type.body, color = c.label)
                    }
                }
            }
            if (ready) Text("Exercise data by RepDB (repdb.co)", style = Lifer.type.caption, color = c.muted)
        }
    }
}

/** What the workout came to. */
@Composable
private fun ResultView(ui: TrainingUi, actions: TrainingActions) {
    val c = Lifer.colors
    val r = ui.result ?: return
    val unit = ui.data?.unit ?: "kg"
    Column(
        Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars).windowInsetsPadding(WindowInsets.navigationBars).verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Spacer(Modifier.height(24.dp))
        IconTile(LucideIcons.Trophy, c.vitality, size = 56.dp)
        Text("${r.title} done", style = Lifer.type.largeTitle, color = c.label)
        SolidCard {
            Fact("Time", "${r.minutes} min")
            Fact("Sets", "${r.sets}")
            if (r.volumeKg > 0) Fact("Lifted in all", "${java.text.NumberFormat.getIntegerInstance().format(if (unit == "lb") Math.round(r.volumeKg * 2.2046226218) else r.volumeKg.toLong())} $unit")
            Fact(
                "XP",
                when {
                    ui.saving -> "Saving…"
                    r.waiting -> "Waits on this phone"
                    r.xp != null -> "+${r.xp} XP"
                    else -> "—"
                },
            )
        }
        if (r.records.isNotEmpty()) {
            SolidCard {
                Text("New bests", style = Lifer.type.headline, color = c.label)
                r.records.forEach { Text("🏆  $it", style = Lifer.type.body, color = c.label) }
            }
        }
        if (r.waiting) Text("LiferOS couldn’t be reached, so the workout waits on this phone and goes as soon as it can. Nothing is lost.", style = Lifer.type.footnote, color = c.secondary)
        PrimaryButton("Done", actions::closeResult, Modifier.fillMaxWidth())
        // Finished by mistake: it carries on, and LiferOS takes it back (with its XP) until it's finished again.
        TextButton(actions::keepGoing, Modifier.fillMaxWidth()) { Text("Finished by mistake? Keep going", color = c.secondary) }
    }
}

@Composable
private fun Fact(label: String, value: String) {
    val c = Lifer.colors
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = Lifer.type.subhead, color = c.secondary, modifier = Modifier.weight(1f))
        Text(value, style = Lifer.type.headline, color = c.label)
    }
}
