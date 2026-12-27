package com.splitsmart.notifications.storage

import android.content.Context
import android.content.SharedPreferences
import com.splitsmart.notifications.model.NormalizedPaymentNotification
import org.json.JSONArray
import org.json.JSONObject

/**
 * Local ring-buffer store and fingerprint deduplication cache.
 * Backend credentials are only stored inside MODE_PRIVATE app preferences
 * and never logged or exposed to other apps.
 */
object NotificationEventStore {
    private const val PREFS_NAME = "splitsmart_payment_listener"
    private const val KEY_BASE_URL = "backend_base_url"
    private const val KEY_ACCESS_TOKEN = "backend_access_token"
    private const val KEY_FINGERPRINTS = "seen_fingerprints"
    private const val KEY_EVENTS = "recent_events"
    private const val MAX_EVENTS = 50
    private const val MAX_FINGERPRINTS = 200

    private fun prefs(context: Context): SharedPreferences =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun configureBackend(context: Context, baseUrl: String, accessToken: String) {
        prefs(context).edit()
            .putString(KEY_BASE_URL, baseUrl.trimEnd('/'))
            .putString(KEY_ACCESS_TOKEN, accessToken)
            .apply()
    }

    fun getBaseUrl(context: Context): String? =
        prefs(context).getString(KEY_BASE_URL, null)?.takeIf { it.isNotBlank() }

    fun getAccessToken(context: Context): String? =
        prefs(context).getString(KEY_ACCESS_TOKEN, null)?.takeIf { it.isNotBlank() }

    @Synchronized
    fun isDuplicateFingerprint(context: Context, fingerprint: String): Boolean {
        val raw = prefs(context).getString(KEY_FINGERPRINTS, "[]") ?: "[]"
        val arr = JSONArray(raw)
        for (i in 0 until arr.length()) {
            if (arr.optString(i) == fingerprint) return true
        }
        return false
    }

    @Synchronized
    fun recordFingerprint(context: Context, fingerprint: String) {
        val raw = prefs(context).getString(KEY_FINGERPRINTS, "[]") ?: "[]"
        val arr = JSONArray(raw)
        val next = JSONArray()
        next.put(fingerprint)
        for (i in 0 until arr.length()) {
            if (next.length() >= MAX_FINGERPRINTS) break
            val item = arr.optString(i)
            if (item != fingerprint) next.put(item)
        }
        prefs(context).edit().putString(KEY_FINGERPRINTS, next.toString()).apply()
    }

    @Synchronized
    fun saveEvent(context: Context, event: NormalizedPaymentNotification) {
        val json = JSONObject().apply {
            put("app", event.app.code)
            put("package_name", event.packageName)
            put("parser_version", event.parserVersion)
            put("outcome", event.outcome.wireName)
            put("confidence", event.confidence.wireName)
            put("needs_attention", event.needsAttention)
            put("merchant", event.merchant ?: JSONObject.NULL)
            put("amount", event.amount ?: JSONObject.NULL)
            put("currency", event.currency)
            put("payment_method", event.paymentMethod)
            put("reference_id", event.referenceId ?: JSONObject.NULL)
            put("occurred_at", event.occurredAtIso)
            put("title", event.rawTitle)
            put("text", event.rawText)
            put("reason", event.reason ?: JSONObject.NULL)
            put("fingerprint", event.fingerprint)
        }
        val raw = prefs(context).getString(KEY_EVENTS, "[]") ?: "[]"
        val arr = JSONArray(raw)
        val next = JSONArray()
        next.put(json)
        for (i in 0 until arr.length()) {
            if (next.length() >= MAX_EVENTS) break
            next.put(arr.get(i))
        }
        prefs(context).edit().putString(KEY_EVENTS, next.toString()).apply()
    }

    fun getEventsJson(context: Context): String =
        prefs(context).getString(KEY_EVENTS, "[]") ?: "[]"

    fun clearEvents(context: Context) {
        prefs(context).edit().remove(KEY_EVENTS).apply()
    }
}
