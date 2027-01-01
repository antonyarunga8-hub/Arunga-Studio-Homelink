package com.arungastudio.homelink.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.arungastudio.homelink.ui.HEALTH_LABELS
import com.arungastudio.homelink.ui.relativeMillis
import com.arungastudio.homelink.ui.theme.LocalTokens
import kotlinx.coroutines.delay

private val CardShape = RoundedCornerShape(24.dp)

/** Translucent card: the core glass surface. Readability first: solid enough to keep contrast. */
@Composable
fun GlassCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val t = LocalTokens.current
    Column(
        modifier
            .fillMaxWidth()
            .clip(CardShape)
            .background(t.glass)
            .border(BorderStroke(1.dp, t.glassBorder), CardShape)
            .padding(20.dp),
        content = content,
    )
}

@Composable
fun Eyebrow(text: String, modifier: Modifier = Modifier) {
    Text(text.uppercase(), style = MaterialTheme.typography.labelSmall, color = LocalTokens.current.muted, modifier = modifier)
}

@Composable
fun ScreenTitle(title: String, subtitle: String? = null) {
    Column(Modifier.padding(bottom = 8.dp)) {
        if (subtitle != null) Eyebrow(subtitle)
        Text(title, style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
    }
}

@Composable
fun Muted(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = LocalTokens.current.muted, modifier = modifier)
}

enum class Tone { Good, Warn, Bad, Accent, Neutral }

@Composable
fun toneColor(tone: Tone): Color {
    val t = LocalTokens.current
    return when (tone) {
        Tone.Good -> t.good
        Tone.Warn -> t.warn
        Tone.Bad -> t.bad
        Tone.Accent -> t.accent
        Tone.Neutral -> t.muted
    }
}

/** A labelled pill. Tone is always paired with text, never colour alone. */
@Composable
fun Pill(text: String, tone: Tone = Tone.Neutral) {
    val c = toneColor(tone)
    Text(
        text,
        style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold, fontSize = 12.sp),
        color = c,
        modifier = Modifier
            .clip(RoundedCornerShape(50))
            .background(c.copy(alpha = 0.12f))
            .border(1.dp, c.copy(alpha = 0.35f), RoundedCornerShape(50))
            .padding(horizontal = 10.dp, vertical = 3.dp),
    )
}

@Composable
fun StatusDot(tone: Tone, modifier: Modifier = Modifier) {
    Box(modifier.size(10.dp).clip(CircleShape).background(toneColor(tone)))
}

fun gatewayTone(status: String) = when (status) {
    "online" -> Tone.Good
    "stale" -> Tone.Warn
    "offline", "revoked" -> Tone.Bad
    else -> Tone.Neutral
}

fun healthTone(status: String) = when (status) {
    "healthy" -> Tone.Good
    "degraded" -> Tone.Warn
    "down" -> Tone.Bad
    else -> Tone.Neutral
}

fun severityTone(severity: String) = when (severity) {
    "critical" -> Tone.Bad
    "warning" -> Tone.Warn
    "ok" -> Tone.Good
    else -> Tone.Accent
}

/** Health score ring. Announced as text for screen readers. */
@Composable
fun HealthRing(score: Int?, status: String, modifier: Modifier = Modifier) {
    val label = HEALTH_LABELS[status] ?: status
    val color = toneColor(healthTone(status))
    val track = LocalTokens.current.glassBorder
    val sweep by animateFloatAsState(targetValue = (score ?: 0) / 100f, animationSpec = tween(900), label = "health")
    Box(
        modifier
            .size(132.dp)
            .clearAndSetSemantics { contentDescription = if (score == null) "Network health unknown" else "Network health $score out of 100, $label" },
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.fillMaxSize().padding(8.dp)) {
            val stroke = 12.dp.toPx()
            val inset = stroke / 2
            val arcSize = Size(size.width - stroke, size.height - stroke)
            drawArc(track, -90f, 360f, false, Offset(inset, inset), arcSize, style = Stroke(stroke))
            if (score != null) drawArc(color, -90f, 360f * sweep, false, Offset(inset, inset), arcSize, style = Stroke(stroke, cap = StrokeCap.Round))
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(score?.toString() ?: "—", fontSize = 34.sp, fontWeight = FontWeight.SemiBold)
            Text(label, style = MaterialTheme.typography.bodySmall, color = color)
        }
    }
}

@Composable
fun LoadingState(text: String = "Loading…") {
    Row(Modifier.fillMaxWidth().padding(24.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
        CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
        Spacer(Modifier.width(12.dp))
        Muted(text)
    }
}

@Composable
fun ErrorState(message: String, onRetry: (() -> Unit)? = null) {
    GlassCard {
        Text(if (message.contains("connection", true) || message.contains("reach", true)) "You're offline" else "Something went wrong", style = MaterialTheme.typography.titleMedium)
        Spacer(Modifier.height(4.dp))
        Text(message, style = MaterialTheme.typography.bodyMedium)
        if (onRetry != null) {
            Spacer(Modifier.height(12.dp))
            OutlinedButton(onClick = onRetry) { Text("Try again") }
        }
    }
}

@Composable
fun EmptyState(title: String, body: String, action: (@Composable () -> Unit)? = null) {
    GlassCard {
        Text(title, style = MaterialTheme.typography.titleMedium)
        Spacer(Modifier.height(4.dp))
        Muted(body)
        if (action != null) {
            Spacer(Modifier.height(12.dp))
            action()
        }
    }
}

@Composable
fun PermissionDenied(what: String) {
    EmptyState("Not available for your role", "Your role in this household does not include $what. Ask the household owner if you need access.")
}

/** Runs [block] now, every [everyMs] while the app is in view, and again on coming back to it. */
@Composable
fun RefreshWhileVisible(key: Any, everyMs: Long = 60_000, block: suspend () -> Unit) {
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(key, owner) {
        owner.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                block()
                delay(everyMs)
            }
        }
    }
}

/** Shown above data that stayed on screen although refreshing it failed. */
@Composable
fun RefreshProblem(message: String?, onRetry: () -> Unit) {
    if (message == null) return
    val t = LocalTokens.current
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(t.warn.copy(alpha = 0.12f))
            .border(1.dp, t.warn.copy(alpha = 0.4f), RoundedCornerShape(14.dp))
            .padding(12.dp),
    ) {
        Text("Couldn't refresh, so this may be out of date. $message", style = MaterialTheme.typography.bodySmall)
        TextButton(onClick = onRetry, contentPadding = PaddingValues(0.dp)) { Text("Try again") }
    }
}

/** A checkbox or radio button with its label: one target for touch and for screen readers. */
@Composable
fun ChoiceRow(label: String, selected: Boolean, role: Role, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).then(
            if (role == Role.Checkbox) Modifier.toggleable(selected, role = role, onValueChange = { onClick() })
            else Modifier.selectable(selected, role = role, onClick = onClick),
        ),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (role == Role.Checkbox) Checkbox(checked = selected, onCheckedChange = null) else RadioButton(selected = selected, onClick = null)
        Spacer(Modifier.width(12.dp))
        Text(label)
    }
}

/** Shown whenever a screen is displaying saved data instead of fresh data. */
@Composable
fun OfflineBanner(cachedAt: Long?) {
    if (cachedAt == null) return
    val t = LocalTokens.current
    Text(
        "Offline — showing data saved ${relativeMillis(System.currentTimeMillis() - cachedAt)}. It refreshes when you reconnect.",
        style = MaterialTheme.typography.bodySmall,
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(t.warn.copy(alpha = 0.12f))
            .border(1.dp, t.warn.copy(alpha = 0.4f), RoundedCornerShape(14.dp))
            .padding(12.dp),
    )
}

@Composable
fun DevDataBanner() {
    val t = LocalTokens.current
    Text(
        "Development gateway connected. Device inventory from it is simulated. Internet, latency and DNS results are real measurements from the machine running the development agent, not from a router.",
        style = MaterialTheme.typography.bodySmall,
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(t.warn.copy(alpha = 0.10f))
            .border(1.dp, t.warn.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
            .padding(12.dp)
            .semantics { contentDescription = "Note: development data. Device inventory is simulated." },
    )
}

@Composable
fun InlineError(message: String?) {
    if (message == null) return
    Text(message, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 6.dp))
}

@Composable
fun ConfirmDialog(
    title: String,
    body: String,
    confirmLabel: String,
    destructive: Boolean = false,
    busy: Boolean = false,
    error: String? = null,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    extra: (@Composable () -> Unit)? = null,
    confirmEnabled: Boolean = true,
) {
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(title) },
        text = {
            Column {
                Text(body)
                extra?.invoke()
                InlineError(error)
            }
        },
        confirmButton = {
            Button(
                onClick = onConfirm,
                enabled = !busy && confirmEnabled,
                colors = if (destructive) ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error) else ButtonDefaults.buttonColors(),
            ) { Text(if (busy) "Working…" else confirmLabel) }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !busy) { Text("Cancel") } },
    )
}

/** The HomeLink logo in the version for the current theme. */
@Composable
fun BrandLogo(modifier: Modifier = Modifier) {
    Image(painterResource(LocalTokens.current.logo), contentDescription = "HomeLink by ArungaStudio", modifier = modifier)
}

@Composable
fun KeyValue(key: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
        Muted(key, Modifier.weight(0.42f))
        Text(value, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(0.58f))
    }
}

@Composable
fun Metric(label: String, value: String, note: String? = null, modifier: Modifier = Modifier) {
    Column(modifier.semantics(mergeDescendants = true) {}) {
        Eyebrow(label)
        Text(value, fontSize = 22.sp, fontWeight = FontWeight.SemiBold)
        if (note != null) Muted(note)
    }
}
