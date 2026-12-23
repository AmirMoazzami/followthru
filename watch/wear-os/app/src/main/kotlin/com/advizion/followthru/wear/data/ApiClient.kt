package com.advizion.followthru.wear.data

import java.io.IOException
import java.net.UnknownServiceException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.SerializationStrategy
import kotlinx.serialization.json.Json
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response

/**
 * Client for the FollowThru Watch API (`docs/watch-api.md`).
 *
 * Every function throws [ApiException]; authenticated calls throw [ApiException.Unauthorized] on a
 * `401` (or when no token is stored), which callers handle by deleting the token and re-pairing.
 */
class ApiClient(
    baseUrl: String,
    private val tokenProvider: suspend () -> String?,
    private val userAgent: String,
    private val httpClient: OkHttpClient = defaultHttpClient(),
    private val json: Json = FollowThruJson,
) {
    private val baseUrl = baseUrl.trim().trimEnd('/')

    suspend fun pairStart(deviceName: String): PairStartResponse = post(
        path = "/api/watch/pair/start",
        body = PairStartRequest(platform = PLATFORM_WEAR_OS, deviceName = deviceName.take(60)),
        requestSerializer = PairStartRequest.serializer(),
        responseDeserializer = PairStartResponse.serializer(),
        authenticated = false,
    )

    /** `404` and `410` both mean the code is gone, so both map to [PairStatus.EXPIRED]. */
    suspend fun pairPoll(pairingId: String, pollSecret: String): PairPollResponse {
        val body = json.encodeToString(
            PairPollRequest.serializer(),
            PairPollRequest(pairingId = pairingId, pollSecret = pollSecret),
        )
        val response = execute(jsonPost("/api/watch/pair/poll", body, token = null))
        return when {
            response.code == 404 || response.code == 410 -> PairPollResponse(status = PairStatus.EXPIRED)
            response.isSuccessful -> decode(response.body, PairPollResponse.serializer())
            else -> throw ApiErrors.forStatus(response.code, response.body)
        }
    }

    suspend fun today(): TodayPayload = get("/api/watch/today", TodayPayload.serializer())

    suspend fun checkIn(challengeId: String, taskId: String): CheckInResponse = post(
        path = "/api/watch/checkin",
        body = CheckInRequest(challengeId = challengeId, taskId = taskId),
        requestSerializer = CheckInRequest.serializer(),
        responseDeserializer = CheckInResponse.serializer(),
    )

    suspend fun coach(message: String, checkin: Boolean = true): CoachResponse = post(
        path = "/api/watch/coach",
        body = CoachRequest(message = message, checkin = checkin),
        requestSerializer = CoachRequest.serializer(),
        responseDeserializer = CoachResponse.serializer(),
    )

    suspend fun options(): WatchOptions = get("/api/watch/options", WatchOptions.serializer())

    suspend fun quickBet(request: QuickBetRequest): QuickBetResponse = post(
        path = "/api/watch/quick-bet",
        body = request,
        requestSerializer = QuickBetRequest.serializer(),
        responseDeserializer = QuickBetResponse.serializer(),
    )

    suspend fun day(): WatchDay = get("/api/watch/day", WatchDay.serializer())

    suspend fun startDay(): WatchDay {
        val response = execute(jsonPost("/api/watch/day/start", "{}", requireToken()))
        if (!response.isSuccessful) throw ApiErrors.forStatus(response.code, response.body)
        return decode(response.body, WatchDay.serializer())
    }

    suspend fun answerTodo(todoId: String, answer: DayAnswer): WatchDay = post(
        path = "/api/watch/day/answer",
        body = DayAnswerRequest(todoId, answer),
        requestSerializer = DayAnswerRequest.serializer(),
        responseDeserializer = WatchDay.serializer(),
    )

    suspend fun talk(text: String): WatchDay = post(
        path = "/api/watch/day/talk",
        body = DayTalkRequest(text),
        requestSerializer = DayTalkRequest.serializer(),
        responseDeserializer = WatchDay.serializer(),
    )

    suspend fun unpair(): UnpairResponse {
        val response = execute(jsonPost("/api/watch/unpair", "{}", requireToken()))
        if (!response.isSuccessful) throw ApiErrors.forStatus(response.code, response.body)
        return decode(response.body, UnpairResponse.serializer())
    }

    private suspend fun <T> get(path: String, deserializer: DeserializationStrategy<T>): T {
        val request = newRequest(path, requireToken()).get().build()
        val response = execute(request)
        if (!response.isSuccessful) throw ApiErrors.forStatus(response.code, response.body)
        return decode(response.body, deserializer)
    }

    private suspend fun <Req, Res> post(
        path: String,
        body: Req,
        requestSerializer: SerializationStrategy<Req>,
        responseDeserializer: DeserializationStrategy<Res>,
        authenticated: Boolean = true,
    ): Res {
        val token = if (authenticated) requireToken() else null
        val response = execute(jsonPost(path, json.encodeToString(requestSerializer, body), token))
        if (!response.isSuccessful) throw ApiErrors.forStatus(response.code, response.body)
        return decode(response.body, responseDeserializer)
    }

    private suspend fun requireToken(): String =
        tokenProvider() ?: throw ApiException.Unauthorized("This watch is not paired")

    private fun jsonPost(path: String, json: String, token: String?): Request =
        newRequest(path, token).post(json.toRequestBody(JSON_MEDIA_TYPE)).build()

    private fun newRequest(path: String, token: String?): Request.Builder {
        val url = "$baseUrl$path".toHttpUrlOrNull()
            ?: throw ApiException.Misconfigured("Invalid API base URL: $baseUrl")
        return Request.Builder()
            .url(url)
            .header("Accept", "application/json")
            .header("User-Agent", userAgent)
            .apply { if (token != null) header("Authorization", "Bearer $token") }
    }

    private suspend fun execute(request: Request): RawResponse = try {
        httpClient.newCall(request).await()
    } catch (e: UnknownServiceException) {
        // OkHttp's signal that the network security config forbids cleartext to this host.
        throw ApiException.Misconfigured(
            "Cleartext HTTP to ${request.url.host} is blocked. Use HTTPS, or 10.0.2.2 / " +
                "localhost in a debug build.",
            e,
        )
    } catch (e: IOException) {
        throw ApiException.Network(e)
    }

    private fun <T> decode(body: String, deserializer: DeserializationStrategy<T>): T = try {
        json.decodeFromString(deserializer, body)
    } catch (e: IllegalArgumentException) {
        // kotlinx.serialization.SerializationException is an IllegalArgumentException.
        throw ApiException.InvalidResponse(e)
    }

    private class RawResponse(val code: Int, val body: String) {
        val isSuccessful: Boolean get() = code in 200..299
    }

    private suspend fun Call.await(): RawResponse = suspendCancellableCoroutine { continuation ->
        continuation.invokeOnCancellation { cancel() }
        enqueue(
            object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    continuation.resumeWithException(e)
                }

                override fun onResponse(call: Call, response: Response) {
                    val raw = try {
                        response.use { RawResponse(it.code, it.body.string()) }
                    } catch (e: IOException) {
                        continuation.resumeWithException(e)
                        return
                    }
                    continuation.resume(raw)
                }
            },
        )
    }

    companion object {
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()

        fun defaultHttpClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            // The coach endpoint waits for an AI reply.
            .readTimeout(45, TimeUnit.SECONDS)
            .callTimeout(60, TimeUnit.SECONDS)
            .build()
    }
}
