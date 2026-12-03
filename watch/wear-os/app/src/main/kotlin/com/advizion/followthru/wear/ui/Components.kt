package com.advizion.followthru.wear.ui

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.ScalingLazyListScope
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.ButtonDefaults
import androidx.wear.compose.material3.CircularProgressIndicator
import androidx.wear.compose.material3.FilledTonalButton
import androidx.wear.compose.material3.Icon
import androidx.wear.compose.material3.ListHeader
import androidx.wear.compose.material3.LocalContentColor
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.Text
import com.advizion.followthru.wear.R
import com.advizion.followthru.wear.UiError
import com.advizion.followthru.wear.data.TaskStatus
import com.advizion.followthru.wear.ui.theme.Brand
import java.time.Instant
import kotlinx.coroutines.delay

@Composable
fun errorText(error: UiError): String = when (error) {
    UiError.Network -> stringResource(R.string.error_network)
    UiError.Unexpected -> stringResource(R.string.error_unexpected)
    is UiError.Message -> error.text.ifBlank { stringResource(R.string.error_unexpected) }
}

@Composable
fun LoadingScreen(message: String? = null) {
    ScreenScaffold { contentPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(contentPadding),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            CircularProgressIndicator(modifier = Modifier.size(36.dp))
            if (message != null) {
                Spacer(Modifier.height(10.dp))
                Text(
                    text = message,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
}

/** Error state with an optional Retry and an optional secondary action (Back, Settings...). */
@Composable
fun ErrorScreen(
    error: UiError,
    onRetry: (() -> Unit)?,
    secondaryLabel: String? = null,
    onSecondary: (() -> Unit)? = null,
) {
    ListScreen {
        item {
            Icon(
                painter = painterResource(R.drawable.ic_close),
                contentDescription = null,
                tint = Brand.Danger,
                modifier = Modifier.size(28.dp),
            )
        }
        item {
            Text(
                text = errorText(error),
                style = MaterialTheme.typography.bodyMedium,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (onRetry != null) {
            item {
                Button(
                    onClick = onRetry,
                    modifier = Modifier.fillMaxWidth(),
                    icon = { ButtonIcon(R.drawable.ic_refresh) },
                    label = { Text(stringResource(R.string.retry)) },
                )
            }
        }
        if (secondaryLabel != null && onSecondary != null) {
            item {
                FilledTonalButton(
                    onClick = onSecondary,
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text(secondaryLabel) },
                )
            }
        }
    }
}

/** A [ScreenScaffold] + [ScalingLazyColumn] screen with an optional list header. */
@Composable
fun ListScreen(
    title: String? = null,
    content: ScalingLazyListScope.() -> Unit,
) {
    val listState = rememberScalingLazyListState()
    ScreenScaffold(scrollState = listState) { contentPadding ->
        ScalingLazyColumn(
            state = listState,
            contentPadding = contentPadding,
            modifier = Modifier.fillMaxSize(),
        ) {
            if (title != null) {
                item { ListHeader { Text(title, textAlign = TextAlign.Center) } }
            }
            content()
        }
    }
}

@Composable
fun ButtonIcon(@DrawableRes icon: Int, tint: Color = LocalContentColor.current) {
    Icon(
        painter = painterResource(icon),
        contentDescription = null,
        modifier = Modifier.size(ButtonDefaults.IconSize),
        tint = tint,
    )
}

fun taskStatusColor(status: TaskStatus): Color = when (status) {
    TaskStatus.UPCOMING -> Brand.Volt
    TaskStatus.DONE -> Brand.Success
    TaskStatus.LATE, TaskStatus.OVERDUE -> Brand.Warning
    TaskStatus.MISSED -> Brand.Danger
    TaskStatus.EXCUSED, TaskStatus.UNKNOWN -> Brand.MutedText
}

/** Filled dot for settled statuses, hollow ring for work still to do. */
@Composable
fun StatusDot(status: TaskStatus, modifier: Modifier = Modifier) {
    val color = taskStatusColor(status)
    val base = modifier
        .size(14.dp)
        .clip(CircleShape)
    val hollow = status == TaskStatus.UPCOMING || status == TaskStatus.UNKNOWN
    Box(if (hollow) base.border(2.dp, color, CircleShape) else base.background(color))
}

@Composable
fun DemoTag() {
    Text(
        text = stringResource(R.string.challenge_demo),
        style = MaterialTheme.typography.labelSmall,
        color = Brand.Volt,
        modifier = Modifier
            .border(1.dp, Brand.Volt.copy(alpha = 0.7f), RoundedCornerShape(percent = 50))
            .padding(horizontal = 7.dp, vertical = 1.dp),
    )
}

/** Wall-clock time that ticks on each minute boundary while the screen is started. */
@Composable
fun rememberMinuteTicker(): State<Instant> {
    val lifecycleOwner = LocalLifecycleOwner.current
    return produceState(initialValue = Instant.now(), lifecycleOwner) {
        lifecycleOwner.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                value = Instant.now()
                delay(MILLIS_PER_MINUTE - System.currentTimeMillis() % MILLIS_PER_MINUTE)
            }
        }
    }
}

private const val MILLIS_PER_MINUTE = 60_000L
