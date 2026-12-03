package com.advizion.followthru.wear.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import androidx.datastore.core.DataStore
import androidx.datastore.core.handlers.ReplaceFileCorruptionHandler
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

private val Context.watchSessionStore: DataStore<Preferences> by preferencesDataStore(
    name = "followthru_watch_session",
    corruptionHandler = ReplaceFileCorruptionHandler { emptyPreferences() },
)

data class StoredSession(val token: String, val userName: String?)

/**
 * Persists the watch token returned by `pair/poll`. The token is encrypted with an Android
 * Keystore key before it is written to DataStore; the file is also excluded from backups
 * (`res/xml/data_extraction_rules.xml`) because a token belongs to one physical watch.
 */
class TokenStore(context: Context) {

    private val dataStore = context.applicationContext.watchSessionStore
    private val cipher = KeystoreCipher(KEY_ALIAS)
    private val mutex = Mutex()

    @Volatile
    private var cached: StoredSession? = null

    @Volatile
    private var loaded = false

    suspend fun session(): StoredSession? {
        if (loaded) return cached
        return mutex.withLock {
            if (!loaded) {
                cached = readFromDisk()
                loaded = true
            }
            cached
        }
    }

    suspend fun token(): String? = session()?.token

    suspend fun save(token: String, userName: String?) = mutex.withLock {
        val stored = seal(token)
        dataStore.edit { prefs ->
            prefs[KEY_TOKEN] = stored
            prefs.remove(KEY_PENDING_PAIRING)
            if (userName.isNullOrBlank()) prefs.remove(KEY_USER_NAME) else prefs[KEY_USER_NAME] = userName
        }
        cached = StoredSession(token, userName?.takeIf { it.isNotBlank() })
        loaded = true
    }

    /**
     * The code currently shown on the watch, kept so that closing the app while the user types
     * it on the phone does not orphan the pairing: the next launch resumes polling it.
     */
    suspend fun pendingPairing(): PairStartResponse? {
        val stored = try {
            dataStore.data.first()[KEY_PENDING_PAIRING]
        } catch (e: IOException) {
            null
        } ?: return null
        val json = unseal(stored) ?: return null
        return runCatching { FollowThruJson.decodeFromString(PairStartResponse.serializer(), json) }.getOrNull()
    }

    suspend fun savePendingPairing(pairing: PairStartResponse) {
        val stored = seal(FollowThruJson.encodeToString(PairStartResponse.serializer(), pairing))
        try {
            dataStore.edit { it[KEY_PENDING_PAIRING] = stored }
        } catch (e: IOException) {
            // Only costs a fresh code if the app is closed mid-pairing.
        }
    }

    suspend fun clearPendingPairing() {
        try {
            dataStore.edit { it.remove(KEY_PENDING_PAIRING) }
        } catch (e: IOException) {
        }
    }

    suspend fun updateUserName(userName: String) = mutex.withLock {
        val current = cached ?: return@withLock
        if (userName.isBlank() || current.userName == userName) return@withLock
        dataStore.edit { it[KEY_USER_NAME] = userName }
        cached = current.copy(userName = userName)
    }

    suspend fun clear() = mutex.withLock {
        try {
            dataStore.edit { it.clear() }
        } catch (e: IOException) {
            // Still treat the watch as signed out for this process.
        }
        cached = null
        loaded = true
    }

    private suspend fun readFromDisk(): StoredSession? {
        val prefs = try {
            dataStore.data.first()
        } catch (e: IOException) {
            return null
        }
        val stored = prefs[KEY_TOKEN] ?: return null
        val token = unseal(stored)
        if (token.isNullOrEmpty()) {
            // Undecryptable (e.g. the Keystore key was wiped): pairing again is the only fix.
            try {
                dataStore.edit { it.remove(KEY_TOKEN) }
            } catch (e: IOException) {
            }
            return null
        }
        return StoredSession(token, prefs[KEY_USER_NAME])
    }

    private suspend fun seal(value: String): String = withContext(Dispatchers.IO) {
        cipher.encrypt(value)?.let { ENCRYPTED_PREFIX + it } ?: (PLAIN_PREFIX + value)
    }

    private suspend fun unseal(stored: String): String? = withContext(Dispatchers.IO) {
        when {
            stored.startsWith(ENCRYPTED_PREFIX) -> cipher.decrypt(stored.removePrefix(ENCRYPTED_PREFIX))
            stored.startsWith(PLAIN_PREFIX) -> stored.removePrefix(PLAIN_PREFIX)
            else -> null
        }
    }

    private companion object {
        const val KEY_ALIAS = "followthru_watch_token_key"
        const val ENCRYPTED_PREFIX = "k1:"
        // Only used if the Keystore is unusable on a device; the file is still app-private.
        const val PLAIN_PREFIX = "p1:"
        val KEY_TOKEN = stringPreferencesKey("watch_token")
        val KEY_USER_NAME = stringPreferencesKey("user_name")
        val KEY_PENDING_PAIRING = stringPreferencesKey("pending_pairing")
    }
}

/** AES-256-GCM with a non-exportable key held by the Android Keystore. */
private class KeystoreCipher(private val alias: String) {

    fun encrypt(plainText: String): String? = try {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val sealed = cipher.iv + cipher.doFinal(plainText.toByteArray(Charsets.UTF_8))
        Base64.getEncoder().encodeToString(sealed)
    } catch (e: GeneralSecurityException) {
        null
    } catch (e: IllegalStateException) {
        null
    }

    fun decrypt(encoded: String): String? = try {
        val sealed = Base64.getDecoder().decode(encoded)
        if (sealed.size <= IV_LENGTH) {
            null
        } else {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(
                Cipher.DECRYPT_MODE,
                getOrCreateKey(),
                GCMParameterSpec(TAG_LENGTH_BITS, sealed, 0, IV_LENGTH),
            )
            String(cipher.doFinal(sealed, IV_LENGTH, sealed.size - IV_LENGTH), Charsets.UTF_8)
        }
    } catch (e: GeneralSecurityException) {
        null
    } catch (e: IllegalArgumentException) {
        null
    } catch (e: IllegalStateException) {
        null
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (keyStore.getEntry(alias, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    private companion object {
        const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_LENGTH = 12
        const val TAG_LENGTH_BITS = 128
    }
}
