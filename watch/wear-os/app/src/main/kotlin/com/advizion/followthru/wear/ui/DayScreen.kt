package com.advizion.followthru.wear.ui

import android.app.RemoteInput
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.FilledTonalButton
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import androidx.wear.input.RemoteInputIntentHelper
import com.advizion.followthru.wear.Async
import com.advizion.followthru.wear.R
import com.advizion.followthru.wear.data.DayAct
import com.advizion.followthru.wear.data.WatchDay
import com.advizion.followthru.wear.data.WatchTodo
import com.advizion.followthru.wear.ui.theme.Brand
import java.time.Instant

private const val TALK_INPUT_KEY = "said"

/** Opens the watch's own voice and keyboard input. What was said goes to [onSaid]. */
@Composable
fun rememberTalkLauncher(onSaid: (String) -> Unit): () -> Unit {
    val label = stringResource(R.string.day_talk_label)
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val said = RemoteInput.getResultsFromIntent(result.data)?.getCharSequence(TALK_INPUT_KEY)?.toString().orEmpty()
        if (said.isNotBlank()) onSaid(said)
    }
    return {
        val intent = RemoteInputIntentHelper.createActionRemoteInputIntent()
        val input = RemoteInput.Builder(TALK_INPUT_KEY).setLabel(label).build()
        RemoteInputIntentHelper.putRemoteInputsExtra(intent, listOf(input))
        launcher.launch(intent)
    }
}

@Composable
fun StartDayButton(onClick: () -> Unit) {
    Button(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth(),
        icon = { ButtonIcon(R.drawable.ic_check) },
        label = { Text(stringResource(R.string.day_start)) },
    )
}

@Composable
fun TodoButton(todo: WatchTodo, onClick: () -> Unit) {
    FilledTonalButton(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth(),
        label = { Text(todo.title, maxLines = 2, overflow = TextOverflow.Ellipsis) },
        secondaryLabel = {
            Text(todo.timeLabel, maxLines = 1, color = if (todo.priority == 1) Brand.Warning else Brand.MutedText)
        },
    )
}

@Composable
fun TalkButton(onClick: () -> Unit) {
    FilledTonalButton(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth(),
        icon = { ButtonIcon(R.drawable.ic_mic) },
        label = { Text(stringResource(R.string.day_talk)) },
    )
}

@Composable
fun TodoScreen(todo: WatchTodo?, onAnswer: (String) -> Unit, onBack: () -> Unit) {
    val now = Instant.now()
    val end = parseInstantOrNull(todo?.endAt)
    // Until it is started or over, the question is whether to begin.
    val waiting = todo != null && !todo.onIt && end != null && now.isBefore(end)
    ListScreen(title = stringResource(if (waiting) R.string.day_on_it_question else R.string.day_did_you)) {
        if (todo == null) {
            item { Text(stringResource(R.string.day_gone), textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth()) }
            item { FilledTonalButton(onClick = onBack, modifier = Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.back)) }) }
            return@ListScreen
        }
        item {
            Text(todo.title, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
        }
        val first = if (waiting) DayAct.ON_IT to R.string.day_on_it else DayAct.DONE to R.string.day_done
        val others = if (waiting) {
            listOf(DayAct.SNOOZE to R.string.day_snooze, DayAct.DONE to R.string.day_done, DayAct.LATER to R.string.day_later)
        } else {
            listOf(DayAct.MORE to R.string.day_more, DayAct.LATER to R.string.day_later)
        }
        item {
            Button(
                onClick = { onAnswer(first.first) },
                modifier = Modifier.fillMaxWidth(),
                icon = { ButtonIcon(R.drawable.ic_check) },
                label = { Text(stringResource(first.second)) },
            )
        }
        others.forEach { (action, label) ->
            item { FilledTonalButton(onClick = { onAnswer(action) }, modifier = Modifier.fillMaxWidth(), label = { Text(stringResource(label)) }) }
        }
    }
}

/** What just happened after starting the day, answering or talking. */
@Composable
fun DayResultScreen(result: Async<WatchDay>, onRetry: () -> Unit, onDone: () -> Unit) {
    when (result) {
        Async.Idle, Async.Loading -> LoadingScreen(stringResource(R.string.day_working))
        is Async.Failure -> ErrorScreen(result.error, onRetry = onRetry, secondaryLabel = stringResource(R.string.back), onSecondary = onDone)
        is Async.Success -> ListScreen(title = stringResource(R.string.app_name)) {
            item {
                Text(
                    text = result.value.message.ifBlank { stringResource(R.string.done) },
                    style = MaterialTheme.typography.bodyMedium,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            item { Button(onClick = onDone, modifier = Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.done)) }) }
        }
    }
}
