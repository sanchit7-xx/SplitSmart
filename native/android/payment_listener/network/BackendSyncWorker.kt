package com.splitsmart.notifications.network

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.splitsmart.notifications.model.NormalizedPaymentNotification
import com.splitsmart.notifications.notifications.SplitSmartNotifier
import com.splitsmart.notifications.storage.NotificationEventStore
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/**
 * Background uploader using Android WorkManager to respect Doze / background limits.
 * Never posts Splitwise expenses automatically.
 */
class BackendSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters,
) : Worker(appContext, workerParams) {

    override fun doWork(): Result {
        val baseUrl = NotificationEventStore.getBaseUrl(applicationContext) ?: return Result.success()
        val token = NotificationEventStore.getAccessToken(applicationContext) ?: return Result.success()

        val payload = JSONObject().apply {
            put("package_name", inputData.getString(KEY_PACKAGE).orEmpty())
            put("title", inputData.getString(KEY_TITLE).orEmpty())
            put("text", inputData.getString(KEY_TEXT).orEmpty())
            put("posted_at", inputData.getString(KEY_POSTED_AT).orEmpty())
            put("external_reference", inputData.getString(KEY_REFERENCE).orEmpty())
            put("fingerprint", inputData.getString(KEY_FINGERPRINT).orEmpty())
        }

        return try {
            val endpoint = URL("$baseUrl/detection/android-notification/")
            val conn = (endpoint.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 10000
                readTimeout = 10000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Authorization", "Bearer $token")
            }

            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(payload.toString())
            }

            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            conn.disconnect()

            if (code in 200..299) {
                handleServerResponse(body)
                Result.success()
            } else if (code in 500..599) {
                Result.retry()
            } else {
                Result.failure()
            }
        } catch (_: Exception) {
            Result.retry()
        }
    }

    private fun handleServerResponse(body: String) {
        if (body.isBlank()) return
        val json = JSONObject(body)
        val action = json.optJSONObject("action_notification") ?: return
        val title = action.optString("title")
        val text = action.optString("body")
        val deepLink = action.optString("deep_link")
        if (title.isNotBlank()) {
            SplitSmartNotifier.showActionableNotification(
                context = applicationContext,
                title = title,
                body = text,
                deepLink = deepLink,
            )
        }
    }

    companion object {
        private const val KEY_PACKAGE = "package_name"
        private const val KEY_TITLE = "title"
        private const val KEY_TEXT = "text"
        private const val KEY_POSTED_AT = "posted_at"
        private const val KEY_REFERENCE = "external_reference"
        private const val KEY_FINGERPRINT = "fingerprint"

        fun enqueue(context: Context, event: NormalizedPaymentNotification) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val data = Data.Builder()
                .putString(KEY_PACKAGE, event.packageName)
                .putString(KEY_TITLE, event.rawTitle)
                .putString(KEY_TEXT, event.rawText)
                .putString(KEY_POSTED_AT, event.occurredAtIso)
                .putString(KEY_REFERENCE, event.referenceId.orEmpty())
                .putString(KEY_FINGERPRINT, event.fingerprint)
                .build()

            val request = OneTimeWorkRequestBuilder<BackendSyncWorker>()
                .setConstraints(constraints)
                .setInputData(data)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context).enqueue(request)
        }
    }
}
