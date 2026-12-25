package com.advizion.followthru.wear.ui

import android.Manifest
import android.app.RemoteInput
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavType
import androidx.navigation.navArgument
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.FilledTonalButton
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import androidx.wear.compose.navigation.SwipeDismissableNavHost
import androidx.wear.compose.navigation.composable
import androidx.wear.compose.navigation.rememberSwipeDismissableNavController
import androidx.wear.input.RemoteInputIntentHelper
import com.advizion.followthru.wear.Async
import com.advizion.followthru.wear.BetDraft
import com.advizion.followthru.wear.BuildConfig
import com.advizion.followthru.wear.FollowThruViewModel
import com.advizion.followthru.wear.R
import com.advizion.followthru.wear.SessionState
import com.advizion.followthru.wear.TodayUiState
import com.advizion.followthru.wear.CheckIns
import com.advizion.followthru.wear.data.DayAct
import com.advizion.followthru.wear.data.Challenge
import com.advizion.followthru.wear.data.PaymentMode
import com.advizion.followthru.wear.data.QuickBetStatus
import com.advizion.followthru.wear.data.TaskKind
import com.advizion.followthru.wear.data.TaskStatus
import com.advizion.followthru.wear.data.WatchOptions
import com.advizion.followthru.wear.data.WatchTask
import com.advizion.followthru.wear.ui.theme.Brand
import com.advizion.followthru.wear.ui.theme.FollowThruTheme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private const val COACH_INPUT_KEY = "message"

@Composable
fun FollowThruWearApp(viewModel: FollowThruViewModel = viewModel(factory = FollowThruViewModel.Factory)) {
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner, viewModel) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> viewModel.setForeground(true)
                Lifecycle.Event.ON_STOP -> viewModel.setForeground(false)
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    val session by viewModel.session.collectAsStateWithLifecycle()
    FollowThruTheme {
        when (val current = session) {
            SessionState.Loading -> LoadingScreen()
            SessionState.SignedOut -> SignedOut(viewModel)
            is SessionState.SignedIn -> SignedIn(viewModel, current.userName)
        }
    }
}

@Composable
private fun SignedOut(viewModel: FollowThruViewModel) {
    val pairing by viewModel.pairing.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { viewModel.startPairing() }
    PairingScreen(state = pairing, onRetry = viewModel::retryPairing)
}

@Composable
private fun SignedIn(viewModel: FollowThruViewModel, userName: String?) {
    val context = LocalContext.current
    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { }
    LaunchedEffect(Unit) {
        viewModel.refreshToday(force = true)
        if (Build.VERSION.SDK_INT >= 33) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) permissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    val today by viewModel.today.collectAsStateWithLifecycle()
    val day by viewModel.day.collectAsStateWithLifecycle()
    LaunchedEffect(day) {
        val loaded = day ?: return@LaunchedEffect
        withContext(Dispatchers.IO) { CheckIns.sync(context, loaded) }
    }

    val navController = rememberSwipeDismissableNavController()
    SwipeDismissableNavHost(navController = navController, startDestination = "today") {
        composable("today") {
            val talk = rememberTalkLauncher { said ->
                viewModel.talk(said)
                navController.navigate("day-result")
            }
            TodayScreen(
                state = today,
                day = day,
                onStartDay = {
                    viewModel.startDay()
                    navController.navigate("day-result")
                },
                onTodoClick = { todo -> navController.navigate("todo/${Uri.encode(todo.id)}") },
                onTalk = talk,
                onRetry = { viewModel.refreshToday(force = true) },
                onTaskClick = { challenge, task ->
                    val route = if (task.kind == TaskKind.COACH) "coach" else "checkin"
                    navController.navigate(taskRoute(route, challenge.id, task.id))
                },
                onNewBet = {
                    viewModel.startQuickBet()
                    navController.navigate("bet")
                },
                onSettings = { navController.navigate("settings") },
                onDeadlinePassed = { viewModel.refreshToday(force = true) },
            )
        }
        composable(
            route = "todo/{todoId}",
            arguments = listOf(navArgument("todoId") { type = NavType.StringType }),
        ) { entry ->
            val todoId = Uri.decode(entry.arguments?.getString("todoId").orEmpty())
            TodoScreen(
                todo = day?.todos?.firstOrNull { it.id == todoId },
                onAnswer = { answer ->
                    viewModel.act(DayAct(action = answer, todoId = todoId))
                    navController.navigate("day-result") { popUpTo("today") }
                },
                onBack = { navController.popBackStack() },
            )
        }
        composable("day-result") {
            DayResultScreen(
                result = viewModel.dayAction.collectAsStateWithLifecycle().value,
                onRetry = viewModel::retryDayAction,
                onDone = {
                    navController.popBackStack()
                    viewModel.resetDayAction()
                },
            )
        }
        composable(
            route = "checkin/{challengeId}/{taskId}",
            arguments = taskArgs(),
        ) { entry ->
            val ids = entry.taskIds()
            CheckInScreen(
                today = today,
                challengeId = ids.first,
                taskId = ids.second,
                checkIn = viewModel.checkIn.collectAsStateWithLifecycle().value,
                onConfirm = { viewModel.checkIn(ids.first, ids.second) },
                onRetry = { viewModel.checkIn(ids.first, ids.second) },
                onDone = {
                    viewModel.resetCheckIn()
                    navController.popBackStack()
                },
            )
        }
        composable(
            route = "coach/{challengeId}/{taskId}",
            arguments = taskArgs(),
        ) { entry ->
            val ids = entry.taskIds()
            CoachScreen(
                today = today,
                challengeId = ids.first,
                taskId = ids.second,
                coach = viewModel.coach.collectAsStateWithLifecycle().value,
                onSend = viewModel::sendCoachCheckIn,
                onRetry = viewModel::retryCoach,
                onDone = {
                    viewModel.resetCoach()
                    navController.popBackStack()
                },
            )
        }
        composable("bet") {
            QuickBetScreen(
                options = viewModel.options.collectAsStateWithLifecycle().value,
                draft = viewModel.betDraft.collectAsStateWithLifecycle().value,
                result = viewModel.quickBet.collectAsStateWithLifecycle().value,
                onSelectTemplate = viewModel::selectTemplate,
                onSelectDays = viewModel::selectDays,
                onSelectStake = viewModel::selectStake,
                onSelectCharity = viewModel::selectCharity,
                onStartTomorrow = viewModel::setStartTomorrow,
                onPlace = viewModel::placeQuickBet,
                onRetryOptions = viewModel::loadOptions,
                onDone = { navController.popBackStack() },
            )
        }
        composable("settings") {
            SettingsScreen(
                userName = userName,
                unpair = viewModel.unpair.collectAsStateWithLifecycle().value,
                onUnpair = viewModel::unpair,
                onForget = viewModel::forgetWatch,
                onRetry = viewModel::unpair,
            )
        }
    }
}

private fun taskArgs() = listOf(
    navArgument("challengeId") { type = NavType.StringType },
    navArgument("taskId") { type = NavType.StringType },
)

private fun taskRoute(base: String, challengeId: String, taskId: String): String =
    "$base/${Uri.encode(challengeId)}/${Uri.encode(taskId)}"

private fun androidx.navigation.NavBackStackEntry.taskIds(): Pair<String, String> {
    val challengeId = Uri.decode(arguments?.getString("challengeId").orEmpty())
    val taskId = Uri.decode(arguments?.getString("taskId").orEmpty())
    return challengeId to taskId
}

private fun findTask(today: TodayUiState, challengeId: String, taskId: String): Pair<Challenge, WatchTask>? {
    val loaded = today as? TodayUiState.Loaded ?: return null
    val challenge = loaded.today.challenges.firstOrNull { it.id == challengeId } ?: return null
    val task = challenge.tasks.firstOrNull { it.id == taskId } ?: return null
    return challenge to task
}

@Composable
private fun CheckInScreen(
    today: TodayUiState,
    challengeId: String,
    taskId: String,
    checkIn: Async<com.advizion.followthru.wear.data.CheckInResult>,
    onConfirm: () -> Unit,
    onRetry: () -> Unit,
    onDone: () -> Unit,
) {
    when (checkIn) {
        Async.Loading -> LoadingScreen(stringResource(R.string.checkin_sending))
        is Async.Failure -> ErrorScreen(error = checkIn.error, onRetry = onRetry, secondaryLabel = stringResource(R.string.back), onSecondary = onDone)
        is Async.Success -> ListScreen(title = stringResource(
            if (checkIn.value.status == com.advizion.followthru.wear.data.CheckInStatus.LATE) {
                R.string.checkin_late_title
            } else {
                R.string.checkin_done_title
            },
        )) {
            item {
                Text(
                    text = checkIn.value.message,
                    style = MaterialTheme.typography.bodyMedium,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            item {
                Button(onClick = onDone, modifier = Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.done)) })
            }
        }
        Async.Idle -> {
            val found = findTask(today, challengeId, taskId)
            if (found == null) {
                ListScreen(title = stringResource(R.string.checkin_title)) {
                    item {
                        Text(
                            text = stringResource(R.string.checkin_task_missing),
                            textAlign = TextAlign.Center,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    item {
                        FilledTonalButton(onClick = onDone, modifier = Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.back)) })
                    }
                }
            } else {
                val (challenge, task) = found
                ListScreen(title = stringResource(R.string.checkin_title)) {
                    item {
                        Text(task.title, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
                    }
                    item {
                        Text(
                            text = challenge.title,
                            style = MaterialTheme.typography.bodySmall,
                            color = Brand.MutedText,
                            textAlign = TextAlign.Center,
                        )
                    }
                    if (task.status == TaskStatus.OVERDUE) {
                        item {
                            Text(
                                text = stringResource(R.string.checkin_overdue_note),
                                style = MaterialTheme.typography.bodySmall,
                                color = Brand.Warning,
                                textAlign = TextAlign.Center,
                            )
                        }
                    }
                    item {
                        Button(
                            onClick = onConfirm,
                            modifier = Modifier.fillMaxWidth(),
                            icon = { ButtonIcon(R.drawable.ic_check) },
                            label = { Text(stringResource(R.string.checkin_confirm)) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun CoachScreen(
    today: TodayUiState,
    challengeId: String,
    taskId: String,
    coach: Async<com.advizion.followthru.wear.CoachExchange>,
    onSend: (String) -> Unit,
    onRetry: () -> Unit,
    onDone: () -> Unit,
) {
    val context = LocalContext.current
    val voice = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val spoken = RemoteInput.getResultsFromIntent(result.data)
            ?.getCharSequence(COACH_INPUT_KEY)
            ?.toString()
            .orEmpty()
        if (spoken.isNotBlank()) onSend(spoken)
    }
    when (coach) {
        Async.Loading -> LoadingScreen(stringResource(R.string.coach_sending))
        is Async.Failure -> ErrorScreen(coach.error, onRetry = onRetry, secondaryLabel = stringResource(R.string.back), onSecondary = onDone)
        is Async.Success -> ListScreen(title = stringResource(R.string.coach_reply_title)) {
            item {
                Text(
                    text = stringResource(R.string.coach_you_said, coach.value.message),
                    style = MaterialTheme.typography.bodySmall,
                    color = Brand.MutedText,
                    textAlign = TextAlign.Center,
                )
            }
            item {
                Text(
                    text = coach.value.reply,
                    style = MaterialTheme.typography.bodyMedium,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            item {
                Button(onClick = onDone, modifier = Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.done)) })
            }
        }
        Async.Idle -> {
            val task = findTask(today, challengeId, taskId)?.second
            ListScreen(title = stringResource(R.string.coach_title)) {
                item {
                    Text(
                        text = task?.title ?: stringResource(R.string.coach_prompt),
                        style = MaterialTheme.typography.bodyMedium,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                item {
                    Button(
                        onClick = {
                            val intent: Intent = RemoteInputIntentHelper.createActionRemoteInputIntent()
                            val input = RemoteInput.Builder(COACH_INPUT_KEY)
                                .setLabel(context.getString(R.string.coach_input_label))
                                .build()
                            RemoteInputIntentHelper.putRemoteInputsExtra(intent, listOf(input))
                            voice.launch(intent)
                        },
                        modifier = Modifier.fillMaxWidth(),
                        icon = { ButtonIcon(R.drawable.ic_mic) },
                        label = { Text(stringResource(R.string.coach_speak)) },
                    )
                }
                item {
                    Text(
                        text = stringResource(R.string.coach_quick_title),
                        style = MaterialTheme.typography.labelMedium,
                        color = Brand.MutedText,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                listOf(R.string.coach_quick_1, R.string.coach_quick_2, R.string.coach_quick_3).forEach { reply ->
                    item {
                        val text = stringResource(reply)
                        FilledTonalButton(
                            onClick = { onSend(text) },
                            modifier = Modifier.fillMaxWidth(),
                            label = { Text(text, textAlign = TextAlign.Center) },
                        )
                    }
                }
            }
        }
    }
}

private enum class BetStep { Goal, Days, Stake, Charity, Confirm }

@Composable
private fun QuickBetScreen(
    options: Async<WatchOptions>,
    draft: BetDraft,
    result: Async<com.advizion.followthru.wear.data.QuickBetResponse>,
    onSelectTemplate: (com.advizion.followthru.wear.data.BetTemplate) -> Unit,
    onSelectDays: (Int) -> Unit,
    onSelectStake: (Long) -> Unit,
    onSelectCharity: (com.advizion.followthru.wear.data.Charity) -> Unit,
    onStartTomorrow: (Boolean) -> Unit,
    onPlace: () -> Unit,
    onRetryOptions: () -> Unit,
    onDone: () -> Unit,
) {
    when (result) {
        Async.Loading -> {
            LoadingScreen(stringResource(R.string.bet_placing))
            return
        }
        is Async.Success -> {
            val title = when (result.value.status) {
                QuickBetStatus.ACTIVE -> R.string.bet_active_title
                QuickBetStatus.NEEDS_PHONE -> R.string.bet_needs_phone_title
                else -> R.string.bet_sent_title
            }
            ListScreen(title = stringResource(title)) {
                item {
                    Text(
                        text = result.value.message,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                item {
                    Button(onClick = onDone, modifier = Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.done)) })
                }
            }
            return
        }
        is Async.Failure -> {
            ErrorScreen(result.error, onRetry = onPlace, secondaryLabel = stringResource(R.string.back), onSecondary = onDone)
            return
        }
        Async.Idle -> Unit
    }

    val loaded = when (options) {
        Async.Idle, Async.Loading -> {
            LoadingScreen(stringResource(R.string.bet_loading_options))
            return
        }
        is Async.Failure -> {
            ErrorScreen(options.error, onRetry = onRetryOptions, secondaryLabel = stringResource(R.string.back), onSecondary = onDone)
            return
        }
        is Async.Success -> options.value
    }

    val step = when {
        draft.template == null -> BetStep.Goal
        draft.days == null -> BetStep.Days
        draft.stakeCents == null -> BetStep.Stake
        draft.charity == null -> BetStep.Charity
        else -> BetStep.Confirm
    }
    when (step) {
        BetStep.Goal -> ChoiceList(stringResource(R.string.bet_pick_goal), loaded.templates.map { it.title }) { index ->
            onSelectTemplate(loaded.templates[index])
        }
        BetStep.Days -> ChoiceList(
            stringResource(R.string.bet_pick_days),
            loaded.durations.map { days -> pluralStringResource(R.plurals.bet_days, days, days) },
        ) { index -> onSelectDays(loaded.durations[index]) }
        BetStep.Stake -> ChoiceList(
            stringResource(R.string.bet_pick_stake),
            loaded.stakesCents.map { formatMoney(it, loaded.currency) },
        ) { index -> onSelectStake(loaded.stakesCents[index]) }
        BetStep.Charity -> ChoiceList(stringResource(R.string.bet_pick_charity), loaded.charities.map { charity ->
            if (charity.id == loaded.charities.firstOrNull()?.id) {
                "${charity.name} · ${stringResource(R.string.bet_default_charity)}"
            } else {
                charity.name
            }
        }) { index -> onSelectCharity(loaded.charities[index]) }
        BetStep.Confirm -> ConfirmBet(loaded, draft, onStartTomorrow, onPlace)
    }
}

@Composable
private fun ChoiceList(title: String, labels: List<String>, onPick: (Int) -> Unit) {
    ListScreen(title = title) {
        labels.forEachIndexed { index, label ->
            item(key = "$title-$index") {
                Button(
                    onClick = { onPick(index) },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text(label, textAlign = TextAlign.Center) },
                )
            }
        }
    }
}

@Composable
private fun ConfirmBet(
    options: WatchOptions,
    draft: BetDraft,
    onStartTomorrow: (Boolean) -> Unit,
    onPlace: () -> Unit,
) {
    val template = draft.template
    val days = draft.days
    val stake = draft.stakeCents
    val charity = draft.charity
    if (template == null || days == null || stake == null || charity == null) {
        ListScreen(title = stringResource(R.string.bet_confirm_title)) {
            item { Text(stringResource(R.string.bet_incomplete), textAlign = TextAlign.Center) }
        }
        return
    }
    val payment = when (options.paymentMode) {
        PaymentMode.DEMO -> stringResource(R.string.bet_payment_demo)
        PaymentMode.SAVED_CARD -> stringResource(R.string.bet_payment_saved_card)
        PaymentMode.PHONE -> stringResource(R.string.bet_payment_phone)
        PaymentMode.UNKNOWN -> stringResource(R.string.bet_payment_phone)
    }
    ListScreen(title = stringResource(R.string.bet_confirm_title)) {
        item {
            Text(template.title, style = MaterialTheme.typography.titleSmall, textAlign = TextAlign.Center)
        }
        item {
            Text(
                text = quickBetSummary(stake, days, charity.name, options.platformFeePercent, options.currency),
                style = MaterialTheme.typography.bodySmall,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        item {
            Text(
                text = if (draft.startTomorrow) stringResource(R.string.bet_starts_tomorrow) else stringResource(R.string.bet_starts_today),
                color = Brand.MutedText,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        item {
            FilledTonalButton(
                onClick = { onStartTomorrow(!draft.startTomorrow) },
                modifier = Modifier.fillMaxWidth(),
                label = {
                    Text(
                        if (draft.startTomorrow) stringResource(R.string.bet_start_tomorrow) else stringResource(R.string.bet_starts_today),
                    )
                },
            )
        }
        item {
            Text(
                text = payment,
                style = MaterialTheme.typography.bodySmall,
                color = if (options.paymentMode == PaymentMode.DEMO) Brand.Warning else Brand.MutedText,
                textAlign = TextAlign.Center,
            )
        }
        item {
            Button(onClick = onPlace, modifier = Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.bet_place)) })
        }
    }
}

@Composable
private fun SettingsScreen(
    userName: String?,
    unpair: Async<Unit>,
    onUnpair: () -> Unit,
    onForget: () -> Unit,
    onRetry: () -> Unit,
) {
    val confirming = androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf(false) }
    when (unpair) {
        Async.Loading -> {
            LoadingScreen(stringResource(R.string.settings_unpairing))
            return
        }
        is Async.Failure -> {
            ErrorScreen(
                unpair.error,
                onRetry = onRetry,
                secondaryLabel = stringResource(R.string.settings_remove_anyway),
                onSecondary = onForget,
            )
            return
        }
        else -> Unit
    }
    ListScreen(title = stringResource(R.string.settings_title)) {
        item {
            Text(
                text = stringResource(R.string.settings_signed_in_as),
                style = MaterialTheme.typography.labelMedium,
                color = Brand.MutedText,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        item {
            Text(
                text = userName?.takeIf { it.isNotBlank() } ?: stringResource(R.string.settings_unknown_user),
                style = MaterialTheme.typography.titleMedium,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        item {
            Text(
                text = stringResource(R.string.settings_server) + "\n" + BuildConfig.API_BASE_URL,
                style = MaterialTheme.typography.bodySmall,
                color = Brand.MutedText,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        item {
            Text(
                text = stringResource(R.string.settings_version) + " " + BuildConfig.VERSION_NAME,
                style = MaterialTheme.typography.bodySmall,
                color = Brand.MutedText,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (!confirming.value) {
            item {
                Button(
                    onClick = { confirming.value = true },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text(stringResource(R.string.settings_unpair)) },
                )
            }
        } else {
            item {
                Text(
                    text = stringResource(R.string.settings_unpair_confirm_body),
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            item {
                Button(
                    onClick = onUnpair,
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text(stringResource(R.string.settings_unpair_confirm_title)) },
                )
            }
        }
    }
}
