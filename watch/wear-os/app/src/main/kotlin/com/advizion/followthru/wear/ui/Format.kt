package com.advizion.followthru.wear.ui

import java.time.Duration
import java.time.Instant
import java.time.OffsetDateTime
import kotlin.math.absoluteValue

/** `9500` -> `$95`, `9550` -> `$95.50`, `125000` -> `$1,250`. */
fun formatMoney(cents: Long, currency: String = "usd"): String {
    val sign = if (cents < 0) "-" else ""
    val absolute = if (cents == Long.MIN_VALUE) Long.MAX_VALUE else cents.absoluteValue
    val whole = absolute / 100
    val fraction = absolute % 100
    val grouped = whole.toString().reversed().chunked(3).joinToString(",").reversed()
    val amount = if (fraction == 0L) grouped else "$grouped.${fraction.toString().padStart(2, '0')}"
    val prefix = if (currency.equals("usd", ignoreCase = true)) "$" else "${currency.uppercase()} "
    return sign + prefix + amount
}

/**
 * Compact time left until a deadline: `45m`, `1h 25m`, `2d 3h`. Partial minutes round up so the
 * label never reads `0m` while time remains. Returns `null` once the deadline has passed.
 */
fun formatCountdown(remaining: Duration): String? {
    if (remaining.isNegative || remaining.isZero) return null
    val totalSeconds = remaining.seconds + if (remaining.nano > 0) 1 else 0
    val totalMinutes = (totalSeconds + 59) / 60
    val days = totalMinutes / MINUTES_PER_DAY
    val hours = (totalMinutes % MINUTES_PER_DAY) / 60
    val minutes = totalMinutes % 60
    return when {
        days > 0 -> "${days}d ${hours}h"
        hours > 0 -> "${hours}h ${minutes}m"
        else -> "${minutes}m"
    }
}

fun formatCountdown(now: Instant, dueAt: Instant): String? =
    formatCountdown(Duration.between(now, dueAt))

/** `482913` -> `482 913`. */
fun groupPairingCode(code: String): String {
    val digits = code.filterNot { it.isWhitespace() }
    return if (digits.length <= 3) digits else digits.chunked(3).joinToString(" ")
}

/** The confirmation the contract requires before `POST /api/watch/quick-bet`. */
fun quickBetSummary(
    stakeCents: Long,
    days: Int,
    charityName: String,
    platformFeePercent: Int,
    currency: String = "usd",
): String {
    val fee = platformFeePercent.coerceIn(0, 100)
    val dayWord = if (days == 1) "day" else "days"
    return "Deposit ${formatMoney(stakeCents, currency)} for $days $dayWord. " +
        "Quit or fail and it goes to $charityName (${100 - fee}%) and FollowThru ($fee%)."
}

fun parseInstantOrNull(value: String?): Instant? {
    if (value.isNullOrBlank()) return null
    return runCatching { Instant.parse(value) }
        .recoverCatching { OffsetDateTime.parse(value).toInstant() }
        .getOrNull()
}

private const val MINUTES_PER_DAY = 24 * 60
