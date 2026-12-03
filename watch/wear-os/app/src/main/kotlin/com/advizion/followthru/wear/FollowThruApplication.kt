package com.advizion.followthru.wear

import android.app.Application
import android.os.Build
import com.advizion.followthru.wear.data.ApiClient
import com.advizion.followthru.wear.data.TokenStore

class FollowThruApplication : Application() {
    val container: AppContainer by lazy { AppContainer(this) }
}

class AppContainer(application: Application) {

    val tokenStore = TokenStore(application)

    /** Sent as `deviceName` on `pair/start` so the phone can list this watch. */
    val deviceName: String = Build.MODEL.orEmpty().trim().ifEmpty { "Wear OS watch" }.take(60)

    val apiClient = ApiClient(
        baseUrl = BuildConfig.API_BASE_URL,
        tokenProvider = { tokenStore.token() },
        userAgent = asciiHeaderValue(
            "FollowThru-WearOS/${BuildConfig.VERSION_NAME} " +
                "(Android ${Build.VERSION.RELEASE}; ${Build.MODEL})",
        ),
    )

    // OkHttp rejects header values outside printable ASCII; device model names are not guaranteed
    // to stay within it.
    private fun asciiHeaderValue(value: String): String = value.filter { it in ' '..'~' }
}
