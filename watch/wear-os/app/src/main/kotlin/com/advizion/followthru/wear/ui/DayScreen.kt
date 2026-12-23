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
import com.advizion.followthru.wear.data.DayAnswer
import com.advizion.followthru.wear.data.WatchDay
import com.advizion.followthru.wear.data.WatchTodo
import com.advizion.followthru.wear.ui.theme.Brand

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
fun TodoScreen(todo: WatchTodo?, onAnswer: (DayAnswer) -> Unit, onBack: () -> Unit) {
    ListScreen(title = stringResource(R.string.day_did_you)) {
        if (todo == null) {
            item { Text(stringResource(R.string.day_gone), textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth()) }
            item { FilledTonalButton(onClick = onBack, modifier = Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.back)) }) }
            return@ListScreen
        }
        item {
            Text(todo.title, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
        }
        item {
            Button(
                onClick = { onAnswer(DayAnswer.DONE) },
                modifier = Modifier.fillMaxWidth(),
                icon = { ButtonIcon(R.drawable.ic_check) },
                label = { Text(stringResource(R.string.day_done)) },
            )
        }
        item {
            FilledTonalButton(onClick = { onAnswer(DayAnswer.MORE) }, modifier = Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.day_more)) })
        }
        item {
            FilledTonalButton(onClick = { onAnswer(DayAnswer.LATER) }, modifier = Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.day_later)) })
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
