package com.advizion.followthru.wear.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.wear.compose.foundation.lazy.ScalingLazyListScope
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.ButtonDefaults
import androidx.wear.compose.material3.Card
import androidx.wear.compose.material3.FilledTonalButton
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import com.advizion.followthru.wear.R
import com.advizion.followthru.wear.TodayUiState
import com.advizion.followthru.wear.UiError
import com.advizion.followthru.wear.data.Challenge
import com.advizion.followthru.wear.data.ChallengeStatus
import com.advizion.followthru.wear.data.NextDeadline
import com.advizion.followthru.wear.data.TaskKind
import com.advizion.followthru.wear.data.TaskStatus
import com.advizion.followthru.wear.data.WatchDay
import com.advizion.followthru.wear.data.WatchTask
import com.advizion.followthru.wear.data.WatchTodo
import com.advizion.followthru.wear.ui.theme.Brand
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.delay

@Composable
fun TodayScreen(
    state: TodayUiState,
    day: WatchDay?,
    onStartDay: () -> Unit,
    onTodoClick: (WatchTodo) -> Unit,
    onTalk: () -> Unit,
    onRetry: () -> Unit,
    onTaskClick: (Challenge, WatchTask) -> Unit,
    onNewBet: () -> Unit,
    onSettings: () -> Unit,
    onDeadlinePassed: () -> Unit,
) {
    when (state) {
        TodayUiState.Loading -> LoadingScreen(stringResource(R.string.today_loading))
        is TodayUiState.Failed -> ErrorScreen(
            error = state.error,
            onRetry = onRetry,
            secondaryLabel = stringResource(R.string.today_settings),
            onSecondary = onSettings,
        )
        is TodayUiState.Loaded -> TodayList(
            state = state,
            day = day,
            onStartDay = onStartDay,
            onTodoClick = onTodoClick,
            onTalk = onTalk,
            onRetry = onRetry,
            onTaskClick = onTaskClick,
            onNewBet = onNewBet,
            onSettings = onSettings,
            onDeadlinePassed = onDeadlinePassed,
        )
    }
}

@Composable
private fun TodayList(
    state: TodayUiState.Loaded,
    day: WatchDay?,
    onStartDay: () -> Unit,
    onTodoClick: (WatchTodo) -> Unit,
    onTalk: () -> Unit,
    onRetry: () -> Unit,
    onTaskClick: (Challenge, WatchTask) -> Unit,
    onNewBet: () -> Unit,
    onSettings: () -> Unit,
    onDeadlinePassed: () -> Unit,
) {
    val tick by rememberMinuteTicker()
    val serverNow = tick.plus(state.clockOffset)
    // The most money first.
    val challenges = state.today.challenges.sortedByDescending { it.atStakeCents }

    // Once a deadline on screen passes, its task flips to overdue on the server: fetch again.
    val soonestDeadline = challenges.mapNotNull { parseInstantOrNull(it.nextDeadline?.dueAt) }.minOrNull()
    val deadlinePassed = soonestDeadline != null && !serverNow.isBefore(soonestDeadline)
    LaunchedEffect(deadlinePassed, soonestDeadline) {
        if (deadlinePassed) {
            delay(DEADLINE_REFRESH_GRACE_MILLIS)
            onDeadlinePassed()
        }
    }

    ListScreen(title = stringResource(R.string.today_title)) {
        state.refreshError?.let { error ->
            item(key = "refresh-error") { RefreshFailed(error, onRetry) }
        }
        if (day != null && !day.started) item(key = "start-day") { StartDayButton(onStartDay) }
        if (challenges.isEmpty()) {
            dayItems(day, onTodoClick, onTalk)
            item(key = "empty-title") {
                Text(
                    text = stringResource(R.string.today_empty_title),
                    style = MaterialTheme.typography.titleMedium,
                    textAlign = TextAlign.Center,
                )
            }
            item(key = "empty-body") {
                Text(
                    text = stringResource(R.string.today_empty_body),
                    style = MaterialTheme.typography.bodySmall,
                    color = Brand.MutedText,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            item(key = "start-bet") {
                Button(
                    onClick = onNewBet,
                    modifier = Modifier.fillMaxWidth(),
                    icon = { ButtonIcon(R.drawable.ic_add) },
                    label = { Text(stringResource(R.string.today_start_bet)) },
                )
            }
        } else {
            challenges.forEach { challenge ->
                item(key = "challenge-${challenge.id}") { ChallengeCard(challenge, serverNow) }
                if (challenge.status != ChallengeStatus.PENDING_PAYMENT) {
                    items(challenge.tasks, key = { "task-${challenge.id}-${it.id}" }) { task ->
                        TaskRow(
                            task = task,
                            currency = challenge.currency,
                            onClick = { onTaskClick(challenge, task) },
                        )
                    }
                }
            }
            dayItems(day, onTodoClick, onTalk)
            item(key = "new-bet") {
                Button(
                    onClick = onNewBet,
                    modifier = Modifier.fillMaxWidth(),
                    icon = { ButtonIcon(R.drawable.ic_add) },
                    label = { Text(stringResource(R.string.today_new_bet)) },
                )
            }
        }
        item(key = "settings") {
            FilledTonalButton(
                onClick = onSettings,
                modifier = Modifier.fillMaxWidth(),
                icon = { ButtonIcon(R.drawable.ic_settings) },
                label = { Text(stringResource(R.string.today_settings)) },
            )
        }
    }
}

/** To-dos come after goals: the money comes first. */
private fun ScalingLazyListScope.dayItems(day: WatchDay?, onTodoClick: (WatchTodo) -> Unit, onTalk: () -> Unit) {
    if (day == null) return
    items(day.todos, key = { "todo-${it.id}" }) { todo -> TodoButton(todo) { onTodoClick(todo) } }
    item(key = "talk") { TalkButton(onTalk) }
}

@Composable
private fun RefreshFailed(error: UiError, onRetry: () -> Unit) {
    FilledTonalButton(
        onClick = onRetry,
        modifier = Modifier.fillMaxWidth(),
        icon = { ButtonIcon(R.drawable.ic_refresh, tint = Brand.Warning) },
        label = { Text(stringResource(R.string.today_refresh_failed), maxLines = 2) },
        secondaryLabel = { Text(errorText(error), maxLines = 1, overflow = TextOverflow.Ellipsis) },
    )
}

@Composable
private fun ChallengeCard(challenge: Challenge, serverNow: Instant) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Text(
            text = challenge.title,
            style = MaterialTheme.typography.titleSmall,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
        Row(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (challenge.status != ChallengeStatus.PENDING_PAYMENT && challenge.totalDays > 0) {
                Text(
                    text = stringResource(R.string.challenge_day, challenge.dayNumber, challenge.totalDays),
                    style = MaterialTheme.typography.labelMedium,
                    color = Brand.MutedText,
                )
            }
            if (challenge.demo) DemoTag()
        }

        if (challenge.status == ChallengeStatus.PENDING_PAYMENT) {
            Text(
                text = formatMoney(challenge.stakeCents, challenge.currency),
                style = MaterialTheme.typography.numeralSmall,
                color = Brand.Volt,
            )
            Text(
                text = stringResource(R.string.challenge_pending_payment),
                style = MaterialTheme.typography.bodySmall,
                color = Brand.Warning,
            )
            return@Card
        }

        Text(
            text = formatMoney(challenge.atStakeCents, challenge.currency),
            style = MaterialTheme.typography.numeralMedium,
            color = Brand.Volt,
        )
        val atStake = stringResource(R.string.challenge_at_stake)
        val lost = stringResource(R.string.challenge_lost, formatMoney(challenge.forfeitedCents, challenge.currency))
        Text(
            text = buildAnnotatedString {
                append(atStake)
                if (challenge.forfeitedCents > 0) {
                    append(" · ")
                    withStyle(SpanStyle(color = Brand.Danger)) { append(lost) }
                }
            },
            style = MaterialTheme.typography.labelSmall,
            color = Brand.MutedText,
        )
        Text(
            text = pluralStringResource(R.plurals.challenge_lifelines, challenge.lifelinesLeft, challenge.lifelinesLeft) +
                " · " + pluralStringResource(R.plurals.challenge_streak, challenge.streak, challenge.streak),
            style = MaterialTheme.typography.labelSmall,
            color = Brand.MutedText,
        )
        challenge.nextDeadline?.let { next -> NextDeadlineLines(next, challenge.tasks, serverNow) }
    }
}

@Composable
private fun NextDeadlineLines(next: NextDeadline, tasks: List<WatchTask>, serverNow: Instant) {
    val dueAt = parseInstantOrNull(next.dueAt)
    val countdown = dueAt?.let { formatCountdown(serverNow, it) }
    val dueLabel = tasks.firstOrNull { it.id == next.taskId }?.dueLabel.orEmpty()
    val urgent = dueAt != null && Duration.between(serverNow, dueAt) < URGENT_THRESHOLD

    Text(
        text = stringResource(R.string.challenge_next, next.title),
        style = MaterialTheme.typography.bodySmall,
        maxLines = 2,
        overflow = TextOverflow.Ellipsis,
    )
    Text(
        text = when {
            countdown == null -> stringResource(R.string.challenge_due_now)
            dueLabel.isNotBlank() -> stringResource(R.string.challenge_due_in_at, countdown, dueLabel)
            else -> stringResource(R.string.challenge_due_in, countdown)
        },
        style = MaterialTheme.typography.labelMedium,
        color = if (urgent) Brand.Warning else Brand.Text,
    )
}

@Composable
private fun TaskRow(task: WatchTask, currency: String, onClick: () -> Unit) {
    val enabled = task.canCheckIn && task.kind != TaskKind.UNKNOWN
    val subtitleColor = when (task.status) {
        TaskStatus.UPCOMING, TaskStatus.EXCUSED, TaskStatus.UNKNOWN -> Color.Unspecified
        else -> taskStatusColor(task.status)
    }
    FilledTonalButton(
        onClick = onClick,
        enabled = enabled,
        modifier = Modifier.fillMaxWidth(),
        colors = ButtonDefaults.filledTonalButtonColors(
            disabledContainerColor = MaterialTheme.colorScheme.surfaceContainerLow,
            disabledContentColor = Brand.Text.copy(alpha = 0.8f),
            disabledSecondaryContentColor = Brand.MutedText,
            disabledIconColor = Brand.MutedText,
        ),
        icon = { StatusDot(task.status) },
        label = {
            Text(text = task.title, maxLines = 2, overflow = TextOverflow.Ellipsis)
        },
        secondaryLabel = {
            Text(
                text = taskSubtitle(task, currency),
                color = subtitleColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        },
    )
}

@Composable
private fun taskSubtitle(task: WatchTask, currency: String): String {
    val penalty = if (task.penaltyCents > 0) {
        " · " + stringResource(R.string.task_penalty, formatMoney(task.penaltyCents, currency))
    } else {
        ""
    }
    return when (task.status) {
        TaskStatus.UPCOMING -> stringResource(R.string.task_due, task.dueLabel)
        TaskStatus.DONE -> stringResource(R.string.task_done)
        TaskStatus.LATE -> stringResource(R.string.task_late) + penalty
        TaskStatus.OVERDUE -> stringResource(R.string.task_overdue) + penalty
        TaskStatus.MISSED -> stringResource(R.string.task_missed)
        TaskStatus.EXCUSED -> stringResource(R.string.task_excused)
        TaskStatus.UNKNOWN -> task.dueLabel
    }
}

private val URGENT_THRESHOLD: Duration = Duration.ofHours(1)
private const val DEADLINE_REFRESH_GRACE_MILLIS = 3_000L
