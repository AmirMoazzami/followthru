package com.advizion.followthru.wear.data

sealed class ApiException(message: String, cause: Throwable? = null) : Exception(message, cause) {

    /** `401`: the watch token is missing, invalid or revoked. Delete it and pair again. */
    class Unauthorized(message: String) : ApiException(message)

    /** Any other non-2xx response; [message] is the server's human readable `error`. */
    class Http(val code: Int, message: String) : ApiException(message)

    /** No response at all: offline, DNS failure, timeout, TLS error. Safe to retry. */
    class Network(cause: Throwable) : ApiException(cause.message ?: "Network error", cause)

    /** The build points at a URL the app is not allowed to call (bad URL, blocked cleartext). */
    class Misconfigured(message: String, cause: Throwable? = null) : ApiException(message, cause)

    /** A 2xx response whose body does not match the contract. */
    class InvalidResponse(cause: Throwable) :
        ApiException("Unexpected response from the server", cause)
}

internal object ApiErrors {

    /** Extracts `error` from a `{ "error": "..." }` body, falling back to the status code. */
    fun messageFrom(code: Int, body: String?): String {
        val parsed = body
            ?.takeIf { it.isNotBlank() }
            ?.let { runCatching { FollowThruJson.decodeFromString(ErrorBody.serializer(), it) }.getOrNull() }
        return parsed?.error?.trim()?.takeIf { it.isNotEmpty() } ?: "Request failed (HTTP $code)"
    }

    fun forStatus(code: Int, body: String?): ApiException {
        val message = messageFrom(code, body)
        return if (code == 401) ApiException.Unauthorized(message) else ApiException.Http(code, message)
    }
}
