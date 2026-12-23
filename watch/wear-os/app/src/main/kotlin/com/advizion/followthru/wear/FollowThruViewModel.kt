package com.advizion.followthru.wear

import android.os.SystemClock
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelProvider.AndroidViewModelFactory.Companion.APPLICATION_KEY
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.advizion.followthru.wear.data.ApiClient
import com.advizion.followthru.wear.data.ApiException
import com.advizion.followthru.wear.data.BetTemplate
import com.advizion.followthru.wear.data.Charity
import com.advizion.followthru.wear.data.CheckInResult
import com.advizion.followthru.wear.data.DayAnswer
import com.advizion.followthru.wear.data.PairStartResponse
import com.advizion.followthru.wear.data.PairStatus
import com.advizion.followthru.wear.data.QuickBetRequest
import com.advizion.followthru.wear.data.QuickBetResponse
import com.advizion.followthru.wear.data.TodayPayload
import com.advizion.followthru.wear.data.TokenStore
import com.advizion.followthru.wear.data.WatchDay
import com.advizion.followthru.wear.data.WatchOptions
import com.advizion.followthru.wear.ui.parseInstantOrNull
import java.io.IOException
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

sealed interface SessionState {
    data object Loading : SessionState
    data object SignedOut : SessionState
    data class SignedIn(val userName: String?) : SessionState
}

/** A failure the UI can render. [Network] failures are always worth a retry. */
sealed interface UiError {
    data object Network : UiError
    data object Unexpected : UiError
    data class Message(val text: String) : UiError
}

sealed interface Async<out T> {
    data object Idle : Async<Nothing>
    data object Loading : Async<Nothing>
    data class Success<out T>(val value: T) : Async<T>
    data class Failure(val error: UiError) : Async<Nothing>
}

sealed interface PairingUiState {
    data object Starting : PairingUiState
    data class ShowingCode(val code: String, val reconnecting: Boolean = false) : PairingUiState
    data class Paired(val userName: String?) : PairingUiState
    data class Failed(val error: UiError) : PairingUiState
}

sealed interface TodayUiState {
    data object Loading : TodayUiState

    data class Loaded(
        val today: TodayPayload,
        /** `serverTime` minus the watch clock when [today] arrived; keeps countdowns honest. */
        val clockOffset: Duration = Duration.ZERO,
        val refreshing: Boolean = false,
        val refreshError: UiError? = null,
    ) : TodayUiState

    data class Failed(val error: UiError) : TodayUiState
}

data class CoachExchange(val message: String, val reply: String)

data class BetDraft(
    val template: BetTemplate? = null,
    val days: Int? = null,
    val stakeCents: Long? = null,
    val charity: Charity? = null,
    val startTomorrow: Boolean = true,
)

class FollowThruViewModel(
    private val api: ApiClient,
    private val tokenStore: TokenStore,
    private val deviceName: String,
) : ViewModel() {

    private val _session = MutableStateFlow<SessionState>(SessionState.Loading)
    val session: StateFlow<SessionState> = _session.asStateFlow()

    private val _pairing = MutableStateFlow<PairingUiState>(PairingUiState.Starting)
    val pairing: StateFlow<PairingUiState> = _pairing.asStateFlow()

    private val _today = MutableStateFlow<TodayUiState>(TodayUiState.Loading)
    val today: StateFlow<TodayUiState> = _today.asStateFlow()

    /** Null until it loads, and with a server that doesn't have a day plan yet. */
    private val _day = MutableStateFlow<WatchDay?>(null)
    val day: StateFlow<WatchDay?> = _day.asStateFlow()

    private val _dayAction = MutableStateFlow<Async<WatchDay>>(Async.Idle)
    val dayAction: StateFlow<Async<WatchDay>> = _dayAction.asStateFlow()

    private val _checkIn = MutableStateFlow<Async<CheckInResult>>(Async.Idle)
    val checkIn: StateFlow<Async<CheckInResult>> = _checkIn.asStateFlow()

    private val _coach = MutableStateFlow<Async<CoachExchange>>(Async.Idle)
    val coach: StateFlow<Async<CoachExchange>> = _coach.asStateFlow()

    private val _options = MutableStateFlow<Async<WatchOptions>>(Async.Idle)
    val options: StateFlow<Async<WatchOptions>> = _options.asStateFlow()

    private val _betDraft = MutableStateFlow(BetDraft())
    val betDraft: StateFlow<BetDraft> = _betDraft.asStateFlow()

    private val _quickBet = MutableStateFlow<Async<QuickBetResponse>>(Async.Idle)
    val quickBet: StateFlow<Async<QuickBetResponse>> = _quickBet.asStateFlow()

    private val _unpair = MutableStateFlow<Async<Unit>>(Async.Idle)
    val unpair: StateFlow<Async<Unit>> = _unpair.asStateFlow()

    private val foreground = MutableStateFlow(false)
    private var pairingJob: Job? = null
    private var todayJob: Job? = null
    private var lastTodayFetchAt = 0L
    private var lastCoachMessage: String? = null
    private var dayJob: Job? = null
    private var lastDayAction: (suspend () -> WatchDay)? = null

    init {
        viewModelScope.launch {
            val stored = tokenStore.session()
            _session.value = if (stored != null) {
                SessionState.SignedIn(stored.userName)
            } else {
                SessionState.SignedOut
            }
        }
    }

    fun setForeground(isForeground: Boolean) {
        foreground.value = isForeground
    }

    // -----------------------------------------------------------------------------------------
    // Pairing
    // -----------------------------------------------------------------------------------------

    fun startPairing() {
        if (pairingJob?.isActive == true) return
        pairingJob = viewModelScope.launch { runPairing() }
    }

    fun retryPairing() {
        pairingJob?.cancel()
        pairingJob = viewModelScope.launch { runPairing() }
    }

    private suspend fun runPairing() {
        while (true) {
            _pairing.value = PairingUiState.Starting
            // Don't mint fresh codes for a watch nobody is looking at.
            foreground.first { it }
            val pairing = try {
                tokenStore.pendingPairing()?.takeIf { it.isStillValid() }
                    ?: api.pairStart(deviceName).also { tokenStore.savePendingPairing(it) }
            } catch (e: ApiException) {
                _pairing.value = PairingUiState.Failed(e.toUiError())
                return
            }
            _pairing.value = PairingUiState.ShowingCode(pairing.code)
            when (val outcome = pollPairing(pairing)) {
                PollOutcome.Expired -> tokenStore.clearPendingPairing()
                is PollOutcome.Failed -> {
                    _pairing.value = PairingUiState.Failed(outcome.error)
                    return
                }
                is PollOutcome.Confirmed -> {
                    completePairing(outcome.token, outcome.userName)
                    return
                }
            }
        }
    }

    private suspend fun pollPairing(pairing: PairStartResponse): PollOutcome {
        val intervalMillis = pairing.pollIntervalSeconds.coerceIn(1, 30) * 1_000L
        while (true) {
            delay(intervalMillis)
            val response = try {
                api.pairPoll(pairing.pairingId, pairing.pollSecret)
            } catch (e: ApiException.Network) {
                _pairing.value = PairingUiState.ShowingCode(pairing.code, reconnecting = true)
                continue
            } catch (e: ApiException) {
                return PollOutcome.Failed(e.toUiError())
            }
            _pairing.value = PairingUiState.ShowingCode(pairing.code)
            when (response.status) {
                PairStatus.PENDING, PairStatus.UNKNOWN -> Unit
                PairStatus.EXPIRED -> return PollOutcome.Expired
                PairStatus.CONFIRMED -> {
                    val token = response.token
                    // The token is only handed out once; without it this pairing is unusable.
                    return if (token.isNullOrBlank()) {
                        PollOutcome.Expired
                    } else {
                        PollOutcome.Confirmed(token, response.user?.name?.takeIf { it.isNotBlank() })
                    }
                }
            }
        }
    }

    private suspend fun completePairing(token: String, userName: String?) {
        try {
            tokenStore.save(token, userName)
        } catch (e: IOException) {
            _pairing.value = PairingUiState.Failed(UiError.Unexpected)
            return
        }
        _pairing.value = PairingUiState.Paired(userName)
        delay(PAIRED_CELEBRATION_MILLIS)
        resetSignedInState()
        _session.value = SessionState.SignedIn(userName)
    }

    private fun PairStartResponse.isStillValid(): Boolean =
        parseInstantOrNull(expiresAt)?.isAfter(Instant.now().plusSeconds(10)) == true

    private sealed interface PollOutcome {
        data object Expired : PollOutcome
        data class Failed(val error: UiError) : PollOutcome
        data class Confirmed(val token: String, val userName: String?) : PollOutcome
    }

    // -----------------------------------------------------------------------------------------
    // Today
    // -----------------------------------------------------------------------------------------

    /**
     * Fetches `GET /api/watch/today`. Without [force], a refresh is skipped while one is running
     * or when fresh data arrived moments ago (e.g. the check-in response that preceded returning
     * to Today). With [force], a running refresh is replaced so the result reflects every action
     * taken so far.
     */
    fun refreshToday(force: Boolean = false) {
        if (_session.value !is SessionState.SignedIn) return
        refreshDay()
        val current = _today.value
        if (force) {
            todayJob?.cancel()
        } else {
            if (todayJob?.isActive == true) return
            val recentlyFetched =
                SystemClock.elapsedRealtime() - lastTodayFetchAt < RESUME_REFRESH_MIN_INTERVAL_MILLIS
            if (current is TodayUiState.Loaded && current.refreshError == null && recentlyFetched) return
        }
        todayJob = viewModelScope.launch {
            _today.value = when (current) {
                is TodayUiState.Loaded -> current.copy(refreshing = true, refreshError = null)
                else -> TodayUiState.Loading
            }
            try {
                applyToday(api.today())
            } catch (e: ApiException.Unauthorized) {
                signOut()
            } catch (e: ApiException) {
                val error = e.toUiError()
                _today.update { state ->
                    when (state) {
                        is TodayUiState.Loaded -> state.copy(refreshing = false, refreshError = error)
                        else -> TodayUiState.Failed(error)
                    }
                }
            }
        }
    }

    private fun applyToday(payload: TodayPayload) {
        val session = _session.value
        if (session !is SessionState.SignedIn) return
        val offset = parseInstantOrNull(payload.serverTime)
            ?.let { Duration.between(Instant.now(), it) }
            ?: Duration.ZERO
        _today.value = TodayUiState.Loaded(payload, clockOffset = offset)
        lastTodayFetchAt = SystemClock.elapsedRealtime()

        val name = payload.user.name.trim()
        if (name.isNotEmpty() && name != session.userName) {
            _session.value = SessionState.SignedIn(name)
            viewModelScope.launch {
                try {
                    tokenStore.updateUserName(name)
                } catch (e: IOException) {
                    // Cosmetic only; Today carries the name on every refresh.
                }
            }
        }
    }

    private fun applyTodayOrRefresh(payload: TodayPayload?) {
        if (payload != null) applyToday(payload) else refreshToday(force = true)
    }

    // -----------------------------------------------------------------------------------------
    // The day
    // -----------------------------------------------------------------------------------------

    private fun refreshDay() {
        if (dayJob?.isActive == true) return
        dayJob = viewModelScope.launch {
            try {
                _day.value = api.day()
            } catch (e: ApiException) {
                // Goals still show without the day, and refreshToday reports connection trouble.
            }
        }
    }

    fun startDay() = runDayAction { api.startDay() }

    fun answerTodo(todoId: String, answer: DayAnswer) = runDayAction { api.answerTodo(todoId, answer) }

    fun talk(said: String) {
        val text = clampCoachMessage(said)
        if (text.isNotEmpty()) runDayAction { api.talk(text) }
    }

    fun retryDayAction() {
        lastDayAction?.let(::runDayAction)
    }

    fun resetDayAction() {
        if (_dayAction.value !is Async.Loading) _dayAction.value = Async.Idle
    }

    private fun runDayAction(action: suspend () -> WatchDay) {
        if (_dayAction.value is Async.Loading) return
        lastDayAction = action
        dayJob?.cancel()
        _dayAction.value = Async.Loading
        viewModelScope.launch {
            _dayAction.value = try {
                val next = action()
                _day.value = next
                Async.Success(next)
            } catch (e: ApiException.Unauthorized) {
                signOut()
                Async.Idle
            } catch (e: ApiException) {
                Async.Failure(e.toUiError())
            }
        }
    }

    // -----------------------------------------------------------------------------------------
    // Check-in
    // -----------------------------------------------------------------------------------------

    fun resetCheckIn() {
        if (_checkIn.value !is Async.Loading) _checkIn.value = Async.Idle
    }

    fun checkIn(challengeId: String, taskId: String) {
        if (_checkIn.value is Async.Loading) return
        _checkIn.value = Async.Loading
        viewModelScope.launch {
            _checkIn.value = try {
                val response = api.checkIn(challengeId, taskId)
                applyTodayOrRefresh(response.today)
                Async.Success(response.result)
            } catch (e: ApiException.Unauthorized) {
                signOut()
                Async.Idle
            } catch (e: ApiException) {
                // 409: already checked in or the day is over; show the server's current view.
                if (e is ApiException.Http && e.code == 409) refreshToday(force = true)
                Async.Failure(e.toUiError())
            }
        }
    }

    // -----------------------------------------------------------------------------------------
    // Coach
    // -----------------------------------------------------------------------------------------

    fun resetCoach() {
        if (_coach.value !is Async.Loading) _coach.value = Async.Idle
    }

    fun sendCoachCheckIn(rawMessage: String) {
        val message = clampCoachMessage(rawMessage)
        if (message.isEmpty() || _coach.value is Async.Loading) return
        lastCoachMessage = message
        _coach.value = Async.Loading
        viewModelScope.launch {
            _coach.value = try {
                val response = api.coach(message, checkin = true)
                applyTodayOrRefresh(response.today)
                Async.Success(CoachExchange(message = message, reply = response.reply))
            } catch (e: ApiException.Unauthorized) {
                signOut()
                Async.Idle
            } catch (e: ApiException) {
                Async.Failure(e.toUiError())
            }
        }
    }

    fun retryCoach() {
        lastCoachMessage?.let(::sendCoachCheckIn)
    }

    // -----------------------------------------------------------------------------------------
    // Quick bet wizard
    // -----------------------------------------------------------------------------------------

    fun startQuickBet() {
        _betDraft.value = BetDraft()
        _quickBet.value = Async.Idle
        _options.value = Async.Idle
        loadOptions()
    }

    fun loadOptions() {
        if (_options.value is Async.Loading) return
        _options.value = Async.Loading
        viewModelScope.launch {
            _options.value = try {
                Async.Success(api.options())
            } catch (e: ApiException.Unauthorized) {
                signOut()
                Async.Idle
            } catch (e: ApiException) {
                Async.Failure(e.toUiError())
            }
        }
    }

    fun selectTemplate(template: BetTemplate) = _betDraft.update { it.copy(template = template) }

    fun selectDays(days: Int) = _betDraft.update { it.copy(days = days) }

    fun selectStake(stakeCents: Long) = _betDraft.update { it.copy(stakeCents = stakeCents) }

    fun selectCharity(charity: Charity) = _betDraft.update { it.copy(charity = charity) }

    fun setStartTomorrow(startTomorrow: Boolean) =
        _betDraft.update { it.copy(startTomorrow = startTomorrow) }

    fun placeQuickBet() {
        if (_quickBet.value is Async.Loading) return
        val draft = _betDraft.value
        val options = (_options.value as? Async.Success)?.value
        val template = draft.template
        val days = draft.days
        val stakeCents = draft.stakeCents
        val charity = draft.charity ?: options?.charities?.firstOrNull()
        if (template == null || days == null || stakeCents == null || charity == null) {
            _quickBet.value = Async.Failure(UiError.Unexpected)
            return
        }
        _quickBet.value = Async.Loading
        viewModelScope.launch {
            _quickBet.value = try {
                val response = api.quickBet(
                    QuickBetRequest(
                        templateId = template.id,
                        days = days,
                        stakeCents = stakeCents,
                        charityId = charity.id,
                        startTomorrow = draft.startTomorrow,
                    ),
                )
                refreshToday(force = true)
                Async.Success(response)
            } catch (e: ApiException.Unauthorized) {
                signOut()
                Async.Idle
            } catch (e: ApiException) {
                Async.Failure(e.toUiError())
            }
        }
    }

    // -----------------------------------------------------------------------------------------
    // Settings
    // -----------------------------------------------------------------------------------------

    fun resetUnpair() {
        if (_unpair.value !is Async.Loading) _unpair.value = Async.Idle
    }

    fun unpair() {
        if (_unpair.value is Async.Loading) return
        _unpair.value = Async.Loading
        viewModelScope.launch {
            try {
                api.unpair()
                signOut()
            } catch (e: ApiException.Unauthorized) {
                // Already revoked on the server.
                signOut()
            } catch (e: ApiException) {
                _unpair.value = Async.Failure(e.toUiError())
            }
        }
    }

    /** Drops the token locally when the server can't be reached to revoke it. */
    fun forgetWatch() {
        viewModelScope.launch { signOut() }
    }

    // -----------------------------------------------------------------------------------------

    private suspend fun signOut() = withContext(NonCancellable) {
        if (_session.value is SessionState.SignedOut) return@withContext
        tokenStore.clear()
        resetSignedInState()
        _pairing.value = PairingUiState.Starting
        _session.value = SessionState.SignedOut
    }

    private fun resetSignedInState() {
        todayJob?.cancel()
        dayJob?.cancel()
        _day.value = null
        _dayAction.value = Async.Idle
        lastDayAction = null
        _today.value = TodayUiState.Loading
        _checkIn.value = Async.Idle
        _coach.value = Async.Idle
        _options.value = Async.Idle
        _quickBet.value = Async.Idle
        _unpair.value = Async.Idle
        _betDraft.value = BetDraft()
        lastTodayFetchAt = 0L
        lastCoachMessage = null
    }

    companion object {
        const val COACH_MAX_CHARS = 500
        private const val RESUME_REFRESH_MIN_INTERVAL_MILLIS = 15_000L
        private const val PAIRED_CELEBRATION_MILLIS = 1_500L

        val Factory: ViewModelProvider.Factory = viewModelFactory {
            initializer {
                val container = (this[APPLICATION_KEY] as FollowThruApplication).container
                FollowThruViewModel(
                    api = container.apiClient,
                    tokenStore = container.tokenStore,
                    deviceName = container.deviceName,
                )
            }
        }
    }
}

/** Trims and caps a coach message at 500 characters without splitting a surrogate pair. */
internal fun clampCoachMessage(raw: String): String {
    val trimmed = raw.trim()
    if (trimmed.length <= FollowThruViewModel.COACH_MAX_CHARS) return trimmed
    var end = FollowThruViewModel.COACH_MAX_CHARS
    if (Character.isHighSurrogate(trimmed[end - 1])) end -= 1
    return trimmed.substring(0, end).trimEnd()
}

internal fun ApiException.toUiError(): UiError = when (this) {
    is ApiException.Network -> UiError.Network
    is ApiException.InvalidResponse -> UiError.Unexpected
    is ApiException.Http,
    is ApiException.Misconfigured,
    is ApiException.Unauthorized,
    -> UiError.Message(message ?: "")
}
