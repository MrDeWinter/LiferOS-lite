package app.liferos.relay.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/*
 * A page from LiferOS, drawn on the phone from the Markdown LiferOS makes of it (src/lib/connector/markdown.ts,
 * htmlToMarkdown): headings, paragraphs, bold, italic, struck-through and code, links (which open), lists, to-dos
 * (ticked here, as the page's own checkbox does on the computer), quotes, callouts, code blocks, tables and rules.
 * A picture on a line of its own is drawn (the phone asks LiferOS for one kept in the page, `picture:1`…, when it
 * comes on screen); one inside a line of text is named.
 */

/** One block of a page. */
sealed interface Block {
    data class Heading(val level: Int, val text: String) : Block
    data class Paragraph(val text: String) : Block
    /** A list item: a bullet, a number, or a to-do (`todo` is its place among the page's to-dos). */
    data class Item(val depth: Int, val mark: String?, val todo: Int?, val checked: Boolean, val text: String) : Block
    data class Quote(val text: String, val icon: String?) : Block
    data class Code(val text: String) : Block
    data class Table(val rows: List<List<String>>) : Block
    data class Picture(val alt: String, val src: String) : Block
    data object Rule : Block
}

private val PICTURE_LINE = Regex("""^!\[([^\]]*)]\(([^)\s]+)\)$""")

private val ITEM = Regex("""^(\s*)(- \[( |x|X)\] |[-*+] |(\d+)\. )(.*)$""")

/** The page's blocks, in order. */
fun blocksOf(markdown: String): List<Block> {
    val out = mutableListOf<Block>()
    val lines = markdown.replace("\r\n", "\n").split('\n')
    var i = 0
    var todos = 0
    val paragraph = mutableListOf<String>()
    fun flush() {
        if (paragraph.isNotEmpty()) out += Block.Paragraph(paragraph.joinToString("\n"))
        paragraph.clear()
    }
    while (i < lines.size) {
        val line = lines[i]
        val trimmed = line.trim()
        when {
            trimmed.startsWith("```") -> {
                flush()
                val code = mutableListOf<String>()
                i++
                while (i < lines.size && !lines[i].trim().startsWith("```")) code += lines[i++]
                out += Block.Code(code.joinToString("\n"))
            }
            trimmed.isEmpty() -> flush()
            trimmed.startsWith("#") && Regex("^#{1,6} ").containsMatchIn(trimmed) -> {
                flush()
                val level = trimmed.takeWhile { it == '#' }.length
                out += Block.Heading(level.coerceAtMost(3), trimmed.drop(level).trim())
            }
            trimmed == "---" || trimmed == "***" -> {
                flush()
                out += Block.Rule
            }
            trimmed.startsWith(">") -> {
                flush()
                val quoted = mutableListOf<String>()
                while (i < lines.size && lines[i].trim().startsWith(">")) quoted += lines[i++].trim().removePrefix(">").removePrefix(" ")
                i--
                val icon = Regex("""^\[!(.+?)]$""").find(quoted.firstOrNull() ?: "")?.groupValues?.get(1)
                out += Block.Quote((if (icon != null) quoted.drop(1) else quoted).joinToString("\n").trim(), icon)
            }
            trimmed.startsWith("|") -> {
                flush()
                val rows = mutableListOf<List<String>>()
                while (i < lines.size && lines[i].trim().startsWith("|")) {
                    val row = lines[i++].trim().trim('|').split(Regex("""(?<!\\)\|""")).map { it.trim().replace("\\|", "|") }
                    if (!row.all { it.matches(Regex("^:?-{3,}:?$")) }) rows += row
                }
                i--
                out += Block.Table(rows)
            }
            ITEM.matches(line) -> {
                flush()
                val m = ITEM.find(line)!!
                val depth = m.groupValues[1].length / 2
                val box = m.groupValues[3]
                val todo = if (box.isNotEmpty()) todos++ else null
                val mark = when {
                    box.isNotEmpty() -> null
                    m.groupValues[4].isNotEmpty() -> "${m.groupValues[4]}."
                    else -> "•"
                }
                out += Block.Item(depth, mark, todo, box.equals("x", ignoreCase = true), m.groupValues[5])
            }
            PICTURE_LINE.matches(trimmed) -> {
                flush()
                val m = PICTURE_LINE.find(trimmed)!!
                out += Block.Picture(m.groupValues[1].ifBlank { "A picture" }, m.groupValues[2])
            }
            else -> paragraph += trimmed
        }
        i++
    }
    flush()
    return out
}

/** A line's own marks: **bold**, *italic*, ~~struck~~, `code`, [links](https://…) and pictures. */
@Composable
fun inline(text: String, color: Color = Lifer.colors.label): AnnotatedString {
    val c = Lifer.colors
    val link = if (c.dark) c.accentStrong else c.accent
    return remember(text, color, c.dark) {
        buildAnnotatedString {
            var i = 0
            fun plain(s: String) = withStyle(SpanStyle(color = color)) { append(s) }
            while (i < text.length) {
                val rest = text.substring(i)
                val picture = Regex("""^!\[([^\]]*)]\(([^)\s]+)\)""").find(rest)
                // A world's card linked from a page: its words, as the computer shows them, without the link.
                val worldCard = Regex("""^\[([^\]]+)]\(worldcard:[^)\s]+\)""").find(rest)
                val anchor = Regex("""^\[([^\]]+)]\((https?://[^)\s]+)\)""").find(rest)
                when {
                    worldCard != null -> {
                        withStyle(SpanStyle(color = link)) { append(worldCard.groupValues[1]) }
                        i += worldCard.value.length
                    }
                    picture != null -> {
                        val alt = picture.groupValues[1].ifBlank { "A picture" }
                        withStyle(SpanStyle(color = c.muted, fontStyle = FontStyle.Italic)) { append("▣ $alt") }
                        i += picture.value.length
                    }
                    anchor != null -> {
                        withLink(LinkAnnotation.Url(anchor.groupValues[2], TextLinkStyles(SpanStyle(color = link, textDecoration = TextDecoration.Underline)))) { append(anchor.groupValues[1]) }
                        i += anchor.value.length
                    }
                    rest.startsWith("**") && rest.indexOf("**", 2) > 2 -> {
                        val end = rest.indexOf("**", 2)
                        withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = color)) { append(rest.substring(2, end)) }
                        i += end + 2
                    }
                    rest.startsWith("~~") && rest.indexOf("~~", 2) > 2 -> {
                        val end = rest.indexOf("~~", 2)
                        withStyle(SpanStyle(textDecoration = TextDecoration.LineThrough, color = color)) { append(rest.substring(2, end)) }
                        i += end + 2
                    }
                    rest.startsWith("`") && rest.indexOf('`', 1) > 1 -> {
                        val end = rest.indexOf('`', 1)
                        withStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = c.fill, color = color, fontSize = 14.sp)) { append(rest.substring(1, end)) }
                        i += end + 1
                    }
                    (rest.startsWith("*") || rest.startsWith("_")) && rest.length > 2 && rest.indexOf(rest[0], 1) > 1 && !rest.startsWith("**") -> {
                        val end = rest.indexOf(rest[0], 1)
                        withStyle(SpanStyle(fontStyle = FontStyle.Italic, color = color)) { append(rest.substring(1, end)) }
                        i += end + 1
                    }
                    else -> {
                        // Plain up to the next mark, or a bare web address as a link.
                        val bare = Regex("""^https?://\S+""").find(rest)
                        if (bare != null) {
                            withLink(LinkAnnotation.Url(bare.value, TextLinkStyles(SpanStyle(color = link, textDecoration = TextDecoration.Underline)))) { append(bare.value) }
                            i += bare.value.length
                        } else {
                            val next = rest.indexOfAny(charArrayOf('*', '_', '~', '`', '[', '!', 'h'), 1).let { if (it == -1) rest.length else it }
                            plain(rest.substring(0, next))
                            i += next
                        }
                    }
                }
            }
        }
    }
}

/** The page, block by block. `onTodo` ticks a to-do (null: read only); `picture` draws a picture (null: named). */
@Composable
fun MarkdownPage(markdown: String, onTodo: ((Int, Boolean) -> Unit)?, busyTodo: Int? = null, picture: (@Composable (alt: String, src: String) -> Unit)? = null) {
    val c = Lifer.colors
    val blocks = remember(markdown) { blocksOf(markdown) }
    if (blocks.isEmpty()) {
        Text("This page is empty.", style = Lifer.type.body, color = c.muted)
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        for (b in blocks) {
            when (b) {
                is Block.Heading -> Text(
                    inline(b.text),
                    style = when (b.level) {
                        1 -> Lifer.type.title
                        2 -> Lifer.type.headline.copy(fontSize = 19.sp, lineHeight = 25.sp)
                        else -> Lifer.type.headline
                    },
                    modifier = Modifier.padding(top = if (b.level == 1) 6.dp else 4.dp),
                )
                is Block.Paragraph -> Text(inline(b.text), style = Lifer.type.body)
                is Block.Item -> Row(Modifier.padding(start = (b.depth * 18).dp), verticalAlignment = Alignment.Top) {
                    if (b.todo != null) {
                        val busy = busyTodo == b.todo
                        Box(
                            Modifier
                                .padding(top = 1.dp)
                                .size(22.dp)
                                .clip(RoundedCornerShape(6.dp))
                                .background(if (b.checked) c.accent else Color.Transparent)
                                .border(BorderStroke(2.dp, if (b.checked) c.accent else c.muted.copy(alpha = 0.6f)), RoundedCornerShape(6.dp))
                                .then(if (onTodo != null && !busy) Modifier.clickable(role = Role.Checkbox) { onTodo(b.todo, !b.checked) } else Modifier)
                                .semantics { stateDescription = if (b.checked) "Done" else "Not done" },
                            contentAlignment = Alignment.Center,
                        ) {
                            if (b.checked) Icon(LucideIcons.Check, null, tint = Color.White, modifier = Modifier.size(14.dp))
                        }
                        Spacer(Modifier.width(10.dp))
                        Text(inline(b.text, if (b.checked) c.muted else c.label), style = Lifer.type.body, textDecoration = if (b.checked) TextDecoration.LineThrough else null)
                    } else {
                        Text(b.mark ?: "•", style = Lifer.type.body, color = c.muted, modifier = Modifier.widthIn(min = 18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(inline(b.text), style = Lifer.type.body)
                    }
                }
                is Block.Quote -> Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(if (b.icon != null) c.accent.copy(alpha = if (c.dark) 0.16f else 0.08f) else Color.Transparent)
                        .padding(if (b.icon != null) 12.dp else 0.dp),
                ) {
                    if (b.icon != null) {
                        Text(b.icon, style = Lifer.type.body)
                        Spacer(Modifier.width(10.dp))
                    } else {
                        Box(Modifier.width(3.dp).size(width = 3.dp, height = 22.dp).clip(CircleShape).background(c.muted.copy(alpha = 0.4f)))
                        Spacer(Modifier.width(10.dp))
                    }
                    Text(inline(b.text, c.secondary), style = Lifer.type.body)
                }
                is Block.Code -> Text(
                    b.text,
                    style = Lifer.type.footnote.copy(fontFamily = FontFamily.Monospace),
                    color = c.label,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(c.fill)
                        .horizontalScroll(rememberScrollState())
                        .padding(12.dp),
                )
                is Block.Table -> Box(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())) {
                    Column(Modifier.clip(RoundedCornerShape(10.dp)).border(BorderStroke(1.dp, c.separator), RoundedCornerShape(10.dp))) {
                        b.rows.forEachIndexed { r, row ->
                            Row(Modifier.background(if (r == 0) c.fill else Color.Transparent)) {
                                for (cell in row) {
                                    Text(inline(cell), style = Lifer.type.footnote, fontWeight = if (r == 0) FontWeight.SemiBold else FontWeight.Normal, modifier = Modifier.width(132.dp).padding(horizontal = 10.dp, vertical = 8.dp))
                                }
                            }
                            if (r < b.rows.size - 1) Hairline()
                        }
                    }
                }
                // A world shown live in the page: its words, since it's drawn on the computer and the website.
                is Block.Picture -> if (b.src.startsWith("worldmodule:")) Text("\uD83C\uDF0D ${b.alt} \u00B7 shown live in Pages on the computer and the website", style = Lifer.type.subhead, color = c.muted, modifier = Modifier.padding(vertical = 4.dp))
                else if (picture != null && (b.src.startsWith("picture:") || b.src.startsWith("https://"))) picture(b.alt, b.src) else Text(inline("![${b.alt}](${b.src})"), style = Lifer.type.body)
                Block.Rule -> Hairline(Modifier.padding(vertical = 6.dp))
            }
        }
    }
}
