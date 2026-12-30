package app.liferos.relay.ui

import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import app.liferos.relay.FoodActions
import app.liferos.relay.FoodData
import app.liferos.relay.FoodItemV
import app.liferos.relay.FoodUi
import app.liferos.relay.MealDraft
import app.liferos.relay.MealView
import app.liferos.relay.PendingRead
import app.liferos.relay.Trouble
import app.liferos.relay.totalsOf
import java.io.File
import java.text.DateFormat
import java.util.Date

/**
 * The Temple's Food view on the phone: the day's calories, protein, carbs, fat and water against the targets;
 * a meal from a photo (read by the Food reader in The Business on the computer, with a scan over the photo while it
 * reads; with the computer off it waits here), a barcode (Open Food Facts), words or typed in, or again; each meal
 * checked before it's saved; the day's meal plan and agents' suggested plans; the targets; fasting.
 */
@Composable
fun FoodPane(ui: FoodUi, actions: FoodActions, thumbOf: (String) -> File?, connectHealth: () -> Unit) {
    val c = Lifer.colors
    val t = c.temple
    val data = ui.data
    ui.trouble?.let { trouble ->
        Banner(if (trouble.kind == Trouble.Kind.Unreachable) LucideIcons.WifiOff else LucideIcons.CircleAlert, if (data != null) "${trouble.text} This is your day as it was last." else trouble.text, c.amber, "Try again", actions::refreshFood)
    }
    ui.problem?.let { Banner(LucideIcons.CircleAlert, it, c.red, "OK") { actions.problem(null) } }
    if (data == null) {
        GlassCard { Text(if (ui.loading) "Asking LiferOS for your day…" else "Your food log comes from LiferOS on your computer.", style = Lifer.type.subhead, color = t.secondary) }
        AddCard(ui, actions)
        return
    }
    HeroCard(data)
    AddCard(ui, actions)
    for (r in ui.pending) PendingCard(r, actions)
    MealsCard(data, actions, thumbOf)
    data.plan?.let { PlanCard(data, actions) }
    if (data.suggestions.isNotEmpty()) SuggestionsCard(data, actions)
    TargetsCard(data, actions)
    FastCard(data, actions)
    if (!ui.healthWrite) {
        GlassCard {
            Text("Send meals to Health Connect too, so Fitbit and Google’s apps see them.", style = Lifer.type.footnote, color = t.secondary)
            SecondaryButton("Allow in Health Connect", connectHealth)
        }
    }
    Text("${data.credit} Meal plans are made on your computer; here you follow them.", style = Lifer.type.caption, color = t.secondary)
    ui.draft?.let { ReviewSheet(it, data, actions) }
}

// ---- The day's rings ---------------------------------------------------------------------------------------------

private val PROTEIN = Color(0xFFF472D0)
private val CARBS = Color(0xFF5FD0F0)
private val FAT = Color(0xFFF2B45A)
private val WATER = Color(0xFF7AA8FF)

@Composable
private fun HeroCard(data: FoodData) {
    val c = Lifer.colors
    val t = c.temple
    val target = data.targets
    val left = target.kcal - data.totals.kcal
    GlassCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(124.dp), contentAlignment = Alignment.Center) {
                val share = if (target.kcal > 0) (data.totals.kcal.toFloat() / target.kcal).coerceIn(0f, 1f) else 0f
                val over = data.totals.kcal > target.kcal * 1.1
                val ring = if (over) c.amber else c.vitality
                Canvas(Modifier.fillMaxSize()) {
                    val stroke = 11.dp.toPx()
                    drawArc(t.secondary.copy(alpha = 0.18f), -90f, 360f, false, style = Stroke(stroke))
                    drawArc(ring, -90f, 360f * share, false, style = Stroke(stroke, cap = StrokeCap.Round))
                }
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("%,d".format(kotlin.math.abs(left)), style = Lifer.type.largeTitle.copy(fontSize = 26.sp), color = t.label)
                    Text(if (left >= 0) "kcal left" else "kcal over", style = Lifer.type.caption, color = t.secondary)
                }
            }
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                MacroBar("Protein", data.totals.protein, target.protein, "g", PROTEIN)
                MacroBar("Carbs", data.totals.carbs, target.carbs, "g", CARBS)
                MacroBar("Fat", data.totals.fat, target.fat, "g", FAT)
                MacroBar("Water", data.waterMl ?: 0, target.waterMl, "ml", WATER)
            }
        }
        Text("${"%,d".format(data.totals.kcal)} of ${"%,d".format(target.kcal)} kcal today", style = Lifer.type.footnote, color = t.secondary)
    }
}

@Composable
private fun MacroBar(label: String, value: Int, target: Int, unit: String, tint: Color) {
    val t = Lifer.colors.temple
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Row {
            Text(label, style = Lifer.type.caption, fontWeight = FontWeight.SemiBold, color = t.label, modifier = Modifier.weight(1f))
            Text("$value / $target $unit", style = Lifer.type.caption, color = t.secondary)
        }
        Track(if (target > 0) value.toFloat() / target else 0f, Brush.horizontalGradient(listOf(tint, tint)))
    }
}

// ---- Adding a meal ----------------------------------------------------------------------------------------------------

@Composable
private fun AddCard(ui: FoodUi, actions: FoodActions) {
    val context = LocalContext.current
    val t = Lifer.colors.temple
    var shot by remember { mutableStateOf<Uri?>(null) }
    var words by remember { mutableStateOf<String?>(null) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok -> if (ok) shot?.let { actions.photos(listOf(it)) } }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(4)) { uris -> actions.photos(uris) }
    GlassCard {
        Text("Add what you ate or drank", style = Lifer.type.headline, color = t.label)
        if (ui.data?.reader == null) Text("Photos and words are read by a Food reader in The Business on your computer (Settings → The Temple → Food there).", style = Lifer.type.footnote, color = t.secondary)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            PrimaryButton("Photo", {
                val dir = File(context.cacheDir, "camera").apply { mkdirs() }
                val file = File(dir, "meal-${System.currentTimeMillis()}.jpg")
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
                shot = uri
                camera.launch(uri)
            }, Modifier.weight(1f), icon = LucideIcons.Image)
            SecondaryButton("Barcode", {
                // A scanner that throws as it starts (as it did when R8 stripped ML Kit) is said, never a crash.
                runCatching {
                    com.google.mlkit.vision.codescanner.GmsBarcodeScanning.getClient(context).startScan()
                        .addOnSuccessListener { code -> code.rawValue?.let(actions::barcode) }
                        .addOnFailureListener { actions.problem("The barcode scanner couldn’t start on this phone. Type it in instead.") }
                }.onFailure { actions.problem("The barcode scanner couldn’t start on this phone. Type it in instead.") }
            }, Modifier.weight(1f), enabled = !ui.busy)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            SecondaryButton("From photos", { pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }, Modifier.weight(1f))
            SecondaryButton("Say what it was", { words = "" }, Modifier.weight(1f))
        }
        SecondaryButton("Type it in", actions::typeIn, Modifier.fillMaxWidth(), icon = LucideIcons.Pencil)
        val again = ui.data?.again.orEmpty()
        if (again.isNotEmpty()) {
            Text("Again", style = Lifer.type.caption, color = t.secondary)
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (m in again) ChoiceChip("${m.title} · ${m.totals.kcal}", false, { actions.again(m.id) })
            }
        }
    }
    words?.let { text ->
        AlertDialog(
            onDismissRequest = { words = null },
            title = { Text("What was it?") },
            text = { OutlinedTextField(text, { words = it.take(600) }, placeholder = { Text("A flat white and a croissant") }) },
            confirmButton = { TextButton({ actions.describe(text); words = null }, enabled = text.isNotBlank()) { Text("Read it") } },
            dismissButton = { TextButton({ words = null }) { Text("Cancel") } },
        )
    }
}

/** A photo's small copy as a picture (read off the main thread's way only once). */
@Composable
private fun photoOf(path: String?): ImageBitmap? = remember(path) { path?.let { p -> runCatching { BitmapFactory.decodeFile(p)?.asImageBitmap() }.getOrNull() } }

@Composable
private fun animationsOff(): Boolean {
    val context = LocalContext.current
    return remember { runCatching { android.provider.Settings.Global.getFloat(context.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }.getOrDefault(false) }
}

/** A photo or words being read (the scan sweeps over the photo, still with animations off), waiting, read or failed. */
@Composable
private fun PendingCard(r: PendingRead, actions: FoodActions) {
    val c = Lifer.colors
    val t = c.temple
    val picture = photoOf(r.photos.firstOrNull())
    GlassCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(76.dp).clip(RoundedCornerShape(12.dp)).background(t.violet.copy(alpha = 0.15f)), contentAlignment = Alignment.Center) {
                if (picture != null) Image(picture, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) else Icon(LucideIcons.MessageSquare, null, tint = t.violet)
                if (r.state == "reading") ScanLine(t.violet, t.pink)
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(
                    when (r.state) {
                        "reading" -> "Reading it…"
                        "read" -> "Read: check it"
                        "failed" -> "Couldn’t read it"
                        else -> "Waiting for your computer"
                    },
                    style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = t.label,
                )
                Text(r.problem ?: if (r.text.isNotBlank()) "“${r.text}”" else "The Food reader in The Business is looking at it.", style = Lifer.type.caption, color = t.secondary, maxLines = 3)
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (r.state == "read") PrimaryButton("Check it", { actions.openRead(r.id) }, Modifier.weight(1f))
            if (r.state == "failed" || r.state == "waiting") SecondaryButton("Try again", { actions.retryRead(r.id) }, Modifier.weight(1f))
            if (r.state != "reading") SecondaryButton("Forget it", { actions.forgetRead(r.id) }, Modifier.weight(1f), color = c.red)
        }
    }
}

@Composable
private fun ScanLine(a: Color, b: Color) {
    if (animationsOff()) {
        Box(Modifier.fillMaxWidth().height(3.dp).background(Brush.horizontalGradient(listOf(Color.Transparent, a, b, Color.Transparent))))
        return
    }
    val sweep by rememberInfiniteTransition(label = "scan").animateFloat(0.05f, 0.95f, infiniteRepeatable(tween(1600, easing = LinearEasing), RepeatMode.Reverse), label = "line")
    Canvas(Modifier.fillMaxSize()) {
        val y = size.height * sweep
        drawLine(Brush.horizontalGradient(listOf(Color.Transparent, a, b, Color.Transparent)), Offset(0f, y), Offset(size.width, y), strokeWidth = 3.dp.toPx())
    }
}

// ---- The day's meals -------------------------------------------------------------------------------------------------

@Composable
private fun MealsCard(data: FoodData, actions: FoodActions, thumbOf: (String) -> File?) {
    val c = Lifer.colors
    val t = c.temple
    val today = data.meals.filter { it.day == data.day }.sortedBy { it.at }
    var deleting by remember { mutableStateOf<MealView?>(null) }
    deleting?.let { m ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text("Delete ${m.title}?") },
            text = { Text("The meal goes from your log, and its copy in Health Connect too.") },
            confirmButton = { TextButton({ actions.deleteMeal(m.id); deleting = null }) { Text("Delete", color = c.red) } },
            dismissButton = { TextButton({ deleting = null }) { Text("Keep it") } },
        )
    }
    GlassCard {
        Text("Today", style = Lifer.type.headline, color = t.label)
        if (today.isEmpty()) Text("Nothing logged yet today.", style = Lifer.type.footnote, color = t.secondary)
        for (slot in listOf("breakfast", "lunch", "dinner", "snack")) {
            val these = today.filter { it.slot == slot }
            if (these.isEmpty()) continue
            Text("${data.slots[slot] ?: slot} · ${these.sumOf { it.totals.kcal }} kcal", style = Lifer.type.caption, fontWeight = FontWeight.SemiBold, color = t.secondary)
            for (m in these) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val thumb = photoOf(thumbOf(m.id)?.path)
                    if (thumb != null) {
                        Image(thumb, null, Modifier.size(44.dp).clip(RoundedCornerShape(10.dp)), contentScale = ContentScale.Crop)
                        Spacer(Modifier.width(10.dp))
                    }
                    Column(Modifier.weight(1f)) {
                        Text(m.title, style = Lifer.type.subhead, color = t.label, maxLines = 2)
                        val water = m.items.filter { it.drink }.sumOf { it.grams ?: 0.0 }.toInt()
                        Text("${DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(m.at))}${if (water > 0) " · $water ml water" else ""} · ${m.totals.protein} g protein · ${m.totals.carbs} g carbs · ${m.totals.fat} g fat", style = Lifer.type.caption, color = t.secondary)
                    }
                    Text("${m.totals.kcal}", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.vitality)
                }
                Row {
                    TextButton({ actions.editMeal(m.id) }) { Text("Change", color = c.accent, style = Lifer.type.footnote) }
                    TextButton({ deleting = m }) { Text("Delete", color = c.red, style = Lifer.type.footnote) }
                }
            }
        }
    }
}

// ---- Checking a meal --------------------------------------------------------------------------------------------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ReviewSheet(d: MealDraft, data: FoodData, actions: FoodActions) {
    val c = Lifer.colors
    val totals = totalsOf(d.items.filter { it.name.isNotBlank() })
    ModalBottomSheet(onDismissRequest = actions::closeDraft, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = c.card) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 28.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(if (d.id != null) "Change the meal" else "Check it, then save", style = Lifer.type.headline, color = c.label)
            d.by?.let { by -> Text("$by is ${when (d.sure) { "high" -> "fairly sure"; "low" -> "not very sure"; else -> "reasonably sure" }} of the amounts. Change anything that’s off.", style = Lifer.type.footnote, color = c.secondary) }
            d.note?.let { Text(it, style = Lifer.type.footnote, color = c.secondary) }
            OutlinedTextField(d.title, actions::draftTitle, label = { Text("Name") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for ((slot, label) in data.slots) ChoiceChip(label, d.slot == slot, { actions.draftSlot(slot) })
            }
            // The day it goes on: today or one of the six before (the days whose XP is still worked out).
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                val today = java.time.LocalDate.now()
                for (back in 0L..6L) {
                    val day = today.minusDays(back)
                    val label = when (back) { 0L -> "Today"; 1L -> "Yesterday"; else -> day.format(java.time.format.DateTimeFormatter.ofPattern("EEE d")) }
                    ChoiceChip(label, d.day == day.toString(), { actions.draftDay(day.toString()) })
                }
            }
            d.items.forEachIndexed { i, item -> ItemEditor(i, item, actions) }
            SecondaryButton("Add something", actions::draftAdd, Modifier.fillMaxWidth(), icon = LucideIcons.Plus)
            Text("${totals.kcal} kcal · ${totals.protein} g protein · ${totals.carbs} g carbs · ${totals.fat} g fat", style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = c.label)
            d.problem?.let { Text(it, style = Lifer.type.footnote, color = c.red) }
            PrimaryButton(if (d.saving) "Saving…" else if (d.id != null) "Save" else "Log ${totals.kcal} kcal", actions::saveDraft, Modifier.fillMaxWidth(), enabled = !d.saving && d.items.any { it.name.isNotBlank() })
        }
    }
}

@Composable
private fun ItemEditor(i: Int, item: FoodItemV, actions: FoodActions) {
    val c = Lifer.colors
    fun number(text: String) = text.replace(',', '.').toDoubleOrNull()?.takeIf { it >= 0 }
    LiferCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(item.name, { actions.draftItem(i, item.copy(name = it.take(120))) }, label = { Text("What") }, modifier = Modifier.weight(1f), singleLine = true)
            TextButton({ actions.draftRemove(i) }) { Text("Remove", color = c.red, style = Lifer.type.footnote) }
        }
        item.serving?.let { Text(it, style = Lifer.type.caption, color = c.secondary) }
        ChoiceChip(if (item.drink) "Counts as water" else "A drink? Count it as water", item.drink, { actions.draftItem(i, item.copy(drink = !item.drink)) }, tint = WATER)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            NumberField("g / ml", item.grams, Modifier.weight(1f)) { g -> actions.draftAmount(i, g) }
            NumberField("kcal", item.kcal.toDouble(), Modifier.weight(1f)) { n -> actions.draftItem(i, item.copy(kcal = n.toInt())) }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            NumberField("Protein", item.protein, Modifier.weight(1f)) { n -> actions.draftItem(i, item.copy(protein = n)) }
            NumberField("Carbs", item.carbs, Modifier.weight(1f)) { n -> actions.draftItem(i, item.copy(carbs = n)) }
            NumberField("Fat", item.fat, Modifier.weight(1f)) { n -> actions.draftItem(i, item.copy(fat = n)) }
        }
    }
}

/** A number box that keeps what's typed until it's a number (never snaps an emptied box back). */
@Composable
private fun NumberField(label: String, value: Double?, modifier: Modifier, onChange: (Double) -> Unit) {
    fun shown(v: Double?) = v?.let { if (it % 1.0 == 0.0) it.toInt().toString() else it.toString() } ?: ""
    var text by remember { mutableStateOf(shown(value)) }
    // Rewritten only when the number really changed elsewhere (typing "1." keeps its point).
    LaunchedEffect(value) { if (text.replace(',', '.').toDoubleOrNull() != value) text = shown(value) }
    OutlinedTextField(
        text,
        { v ->
            text = v
            v.replace(',', '.').toDoubleOrNull()?.takeIf { it >= 0 }?.let(onChange)
        },
        label = { Text(label) },
        modifier = modifier,
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
    )
}

// ---- Plans, targets, fasting -----------------------------------------------------------------------------------------

@Composable
private fun PlanCard(data: FoodData, actions: FoodActions) {
    val c = Lifer.colors
    val t = c.temple
    val plan = data.plan ?: return
    GlassCard {
        Text("${plan.title} · ${plan.followed.size} of ${plan.meals.size} followed", style = Lifer.type.headline, color = t.label)
        for (m in plan.meals) {
            val done = plan.followed.containsKey(m.id)
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (done) Icon(LucideIcons.CircleCheck, "Followed", tint = c.vitality) else Spacer(Modifier.size(24.dp))
                Spacer(Modifier.width(8.dp))
                Column(Modifier.weight(1f)) {
                    Text("${data.slots[m.slot] ?: m.slot}: ${m.title}", style = Lifer.type.subhead, color = t.label)
                    Text("${m.kcal} kcal · ${m.protein.toInt()} g protein", style = Lifer.type.caption, color = t.secondary)
                }
                if (!done) SecondaryButton("Log it", { actions.logPlanned(m.id) })
            }
        }
        Text("Followed: logged with calories within 15% of the plan. 15 XP for a day with all of them.", style = Lifer.type.caption, color = t.secondary)
    }
}

@Composable
private fun SuggestionsCard(data: FoodData, actions: FoodActions) {
    val t = Lifer.colors.temple
    GlassCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(LucideIcons.Sparkles, t.violet)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text("Meal plans suggested for you", style = Lifer.type.headline, color = t.label)
                Text("Nothing changes until you accept one.", style = Lifer.type.footnote, color = t.secondary)
            }
        }
        data.suggestions.forEachIndexed { i, s ->
            if (i > 0) Hairline()
            Text(if (s.replaces != null) "A change to ${data.plans.firstOrNull { it.id == s.replaces }?.title ?: "a plan"}" else s.title, style = Lifer.type.subhead, fontWeight = FontWeight.SemiBold, color = t.label)
            Text("${s.kcal} kcal a day · Suggested by ${s.suggestedBy}", style = Lifer.type.caption, color = t.secondary)
            s.why?.let { Text(it, style = Lifer.type.footnote, color = t.secondary) }
            for (m in s.meals) Text("• ${data.slots[m.slot] ?: m.slot}: ${m.title} (${m.kcal} kcal)", style = Lifer.type.footnote, color = t.label)
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                PrimaryButton("Accept", { actions.acceptPlan(s.id) }, Modifier.weight(1f), icon = LucideIcons.Check)
                SecondaryButton("Not now", { actions.dismissPlan(s.id) }, Modifier.weight(1f))
            }
        }
        for (p in data.plans.filter { it.changedBy != null }) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("${p.title}: changed by ${p.changedBy}${p.changedWhy?.let { ": $it" } ?: ""}", style = Lifer.type.caption, color = t.secondary, modifier = Modifier.weight(1f))
                if (p.undo) TextButton({ actions.undoPlan(p.id) }) { Text("Undo", color = Lifer.colors.accent, style = Lifer.type.footnote) }
            }
        }
    }
}

@Composable
private fun TargetsCard(data: FoodData, actions: FoodActions) {
    val t = Lifer.colors.temple
    GlassCard {
        Text("Your targets", style = Lifer.type.headline, color = t.label)
        Segmented(listOf("lose" to "Lose", "keep" to "Keep", "gain" to "Gain"), data.goal, { actions.setGoal(it, null, null) })
        if (data.goal != "keep") Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for (kg in listOf(0.25, 0.5, 0.75)) ChoiceChip("$kg kg a week", data.paceKg == kg, { actions.setGoal(null, kg, null) })
        }
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for ((key, label) in data.activities) ChoiceChip(label.substringBefore(':'), data.activity == key, { actions.setGoal(null, null, key) })
        }
        for (r in data.targets.reasons) Text("• $r", style = Lifer.type.caption, color = t.secondary)
        data.targets.missing?.let { Text("Add your $it on the Body tab, and your targets are worked out from your body.", style = Lifer.type.caption, color = t.secondary) }
    }
}

@Composable
private fun FastCard(data: FoodData, actions: FoodActions) {
    val t = Lifer.colors.temple
    GlassCard {
        Text("Fasting", style = Lifer.type.headline, color = t.label)
        val fast = data.fast
        if (fast != null) {
            // Moves once a minute (nothing ticks every second).
            var now by remember { mutableStateOf(System.currentTimeMillis()) }
            LaunchedEffect(fast.startedAt) { while (true) { kotlinx.coroutines.delay(60_000); now = System.currentTimeMillis() } }
            val hours = (now - fast.startedAt) / 3_600_000.0
            Text("${hours.toInt()} h ${((hours % 1) * 60).toInt()} min of ${fast.goalHours} h", style = Lifer.type.largeTitle.copy(fontSize = 22.sp), color = t.label)
            Track((hours / fast.goalHours).toFloat(), Brush.horizontalGradient(listOf(WATER, t.violet)))
            Text(if (hours >= fast.goalHours) "Your goal is reached." else "Your phone tells you when it’s reached.", style = Lifer.type.caption, color = t.secondary)
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                PrimaryButton("End the fast", { actions.endFast(false) }, Modifier.weight(1f))
                SecondaryButton("Started by mistake", { actions.endFast(true) }, Modifier.weight(1f))
            }
        } else {
            Text("Start one now, with a goal:", style = Lifer.type.footnote, color = t.secondary)
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (h in listOf(12, 14, 16, 18, 20, 24)) ChoiceChip("$h h", false, { actions.startFast(h) })
            }
        }
    }
}
