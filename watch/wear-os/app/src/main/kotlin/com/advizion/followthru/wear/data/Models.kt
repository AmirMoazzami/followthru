package com.advizion.followthru.wear.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * JSON models for the FollowThru Watch API v1 (`docs/watch-api.md`).
 *
 * Money is integer cents, times are ISO-8601 UTC strings. Every enum has an `UNKNOWN` entry and
 * enum-typed properties default to it, so a status added on the server later decodes instead of
 * failing the whole payload (see [FollowThruJson]).
 */
val FollowThruJson: Json = Json {
    ignoreUnknownKeys = true
    coerceInputValues = true
    encodeDefaults = true
    // The server takes a missing field, not a null one.
    explicitNulls = false
}

const val PLATFORM_WEAR_OS = "wearos"

// ---------------------------------------------------------------------------------------------
// Pairing
// ---------------------------------------------------------------------------------------------

@Serializable
data class PairStartRequest(
    val platform: String,
    val deviceName: String,
)

@Serializable
data class PairStartResponse(
    val pairingId: String,
    val code: String,
    val pollSecret: String,
    val expiresAt: String,
    val pollIntervalSeconds: Int = 3,
)

@Serializable
data class PairPollRequest(
    val pairingId: String,
    val pollSecret: String,
)

@Serializable
enum class PairStatus {
    @SerialName("pending") PENDING,
    @SerialName("confirmed") CONFIRMED,
    @SerialName("expired") EXPIRED,
    UNKNOWN,
}

@Serializable
data class PairPollResponse(
    val status: PairStatus = PairStatus.UNKNOWN,
    val token: String? = null,
    val user: WatchUser? = null,
)

@Serializable
data class WatchUser(
    val name: String = "",
)

// ---------------------------------------------------------------------------------------------
// GET /api/watch/today
// ---------------------------------------------------------------------------------------------

@Serializable
data class TodayPayload(
    val serverTime: String,
    val user: WatchUser = WatchUser(),
    val challenges: List<Challenge> = emptyList(),
)

@Serializable
enum class ChallengeStatus {
    @SerialName("active") ACTIVE,
    @SerialName("pending_payment") PENDING_PAYMENT,
    UNKNOWN,
}

@Serializable
data class Challenge(
    val id: String,
    val title: String,
    val status: ChallengeStatus = ChallengeStatus.UNKNOWN,
    val demo: Boolean = false,
    val dayNumber: Int = 0,
    val totalDays: Int = 0,
    val currency: String = "usd",
    val stakeCents: Long = 0,
    val atStakeCents: Long = 0,
    val forfeitedCents: Long = 0,
    val charityName: String = "",
    val lifelinesLeft: Int = 0,
    val streak: Int = 0,
    val tasks: List<WatchTask> = emptyList(),
    val nextDeadline: NextDeadline? = null,
)

@Serializable
enum class TaskKind {
    @SerialName("task") TASK,
    @SerialName("coach") COACH,
    UNKNOWN,
}

@Serializable
enum class TaskStatus {
    @SerialName("upcoming") UPCOMING,
    @SerialName("done") DONE,
    @SerialName("late") LATE,
    @SerialName("overdue") OVERDUE,
    @SerialName("missed") MISSED,
    @SerialName("excused") EXCUSED,
    UNKNOWN,
}

@Serializable
data class WatchTask(
    val id: String,
    val kind: TaskKind = TaskKind.UNKNOWN,
    val title: String,
    val dueAt: String,
    val dueLabel: String = "",
    val status: TaskStatus = TaskStatus.UNKNOWN,
    val penaltyCents: Long = 0,
    val canCheckIn: Boolean = false,
)

@Serializable
data class NextDeadline(
    val taskId: String,
    val title: String,
    val dueAt: String,
)

// ---------------------------------------------------------------------------------------------
// POST /api/watch/checkin
// ---------------------------------------------------------------------------------------------

@Serializable
data class CheckInRequest(
    val challengeId: String,
    val taskId: String,
)

@Serializable
enum class CheckInStatus {
    @SerialName("done") DONE,
    @SerialName("late") LATE,
    UNKNOWN,
}

@Serializable
data class CheckInResult(
    val status: CheckInStatus = CheckInStatus.UNKNOWN,
    val message: String = "",
)

@Serializable
data class CheckInResponse(
    val result: CheckInResult,
    val today: TodayPayload? = null,
)

// ---------------------------------------------------------------------------------------------
// POST /api/watch/coach
// ---------------------------------------------------------------------------------------------

@Serializable
data class CoachRequest(
    val message: String,
    val checkin: Boolean,
)

@Serializable
data class CoachResponse(
    val reply: String,
    val today: TodayPayload? = null,
)

// ---------------------------------------------------------------------------------------------
// GET /api/watch/options + POST /api/watch/quick-bet
// ---------------------------------------------------------------------------------------------

@Serializable
enum class PaymentMode {
    @SerialName("demo") DEMO,
    @SerialName("saved_card") SAVED_CARD,
    @SerialName("phone") PHONE,
    UNKNOWN,
}

@Serializable
data class WatchOptions(
    val templates: List<BetTemplate> = emptyList(),
    val durations: List<Int> = emptyList(),
    val stakesCents: List<Long> = emptyList(),
    val charities: List<Charity> = emptyList(),
    val currency: String = "usd",
    val platformFeePercent: Int = 30,
    val paymentMode: PaymentMode = PaymentMode.UNKNOWN,
)

@Serializable
data class BetTemplate(
    val id: String,
    val title: String,
    val tasks: List<TemplateTask> = emptyList(),
)

@Serializable
data class TemplateTask(
    val title: String,
    val dueLabel: String = "",
)

@Serializable
data class Charity(
    val id: String,
    val name: String,
    val cause: String = "",
)

@Serializable
data class QuickBetRequest(
    val templateId: String,
    val days: Int,
    val stakeCents: Long,
    val charityId: String,
    val startTomorrow: Boolean,
)

@Serializable
enum class QuickBetStatus {
    @SerialName("active") ACTIVE,
    @SerialName("needs_phone") NEEDS_PHONE,
    UNKNOWN,
}

@Serializable
data class QuickBetResponse(
    val status: QuickBetStatus = QuickBetStatus.UNKNOWN,
    val challengeId: String? = null,
    val message: String = "",
)

// ---------------------------------------------------------------------------------------------
// POST /api/watch/unpair + errors
// ---------------------------------------------------------------------------------------------

@Serializable
data class UnpairResponse(
    val ok: Boolean = false,
)

/** Body of every non-2xx response: `{ "error": "Human readable message" }`. */
@Serializable
data class ErrorBody(
    val error: String? = null,
    val status: String? = null,
)

// ---------------------------------------------------------------------------------------------
// /api/watch/day (docs/watch-day-api.md)
// ---------------------------------------------------------------------------------------------

@Serializable
data class WatchDay(
    val serverTime: String = "",
    val started: Boolean = true,
    /** What just changed, in words. Empty on a plain refresh. */
    val message: String = "",
    /** The next wake-up alarm, or null when it is off. */
    val wakeAt: String? = null,
    val todos: List<WatchTodo> = emptyList(),
    val doneCount: Int = 0,
    /** What to ask or say, and when, in order. */
    val checkIns: List<CheckIn> = emptyList(),
)

/** One question or message for a certain moment. Its [id] changes whenever the moment does. */
@Serializable
data class CheckIn(
    val id: String,
    val at: String,
    /** `sync` shows nothing: the day may look different after that moment, so ask the server again. */
    val kind: String = "",
    val title: String = "",
    val body: String = "",
    val actions: List<CheckInButton> = emptyList(),
    val todoId: String? = null,
    val challengeId: String? = null,
    val taskId: String? = null,
    val rebuildId: String? = null,
)

@Serializable
data class CheckInButton(val id: String, val label: String)

/** One tap on a check-in, for `POST /api/watch/day/act`. */
@Serializable
data class DayAct(
    val action: String,
    val todoId: String? = null,
    val challengeId: String? = null,
    val taskId: String? = null,
    val rebuildId: String? = null,
) {
    companion object {
        const val ON_IT = "on_it"
        const val DONE = "done"
        const val MORE = "more"
        const val SNOOZE = "snooze"
        const val LATER = "later"
        const val START_DAY = "start_day"
    }
}

@Serializable
data class WatchTodo(
    val id: String,
    val title: String,
    val startAt: String = "",
    val endAt: String = "",
    val timeLabel: String = "",
    val priority: Int = 2,
    /** The user said they were on it. */
    val onIt: Boolean = false,
)

@Serializable
data class DayTalkRequest(val text: String)
