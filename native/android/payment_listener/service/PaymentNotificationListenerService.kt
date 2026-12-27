package com.splitsmart.notifications.service

import android.app.Notification
import android.content.Context
import android.content.Intent
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationManagerCompat
import com.splitsmart.notifications.model.ParseOutcome
import com.splitsmart.notifications.network.BackendSyncWorker
import com.splitsmart.notifications.notifications.SplitSmartNotifier
import com.splitsmart.notifications.parser.NotificationParserRegistry
import com.splitsmart.notifications.storage.NotificationEventStore

/**
 * Android NotificationListenerService scoped strictly to supported Indian payment apps
 * (Google Pay, PhonePe, Paytm). Arbitrary private notifications from other apps are
 * dropped before reading any notification extras.
 */
class PaymentNotificationListenerService : NotificationListenerService() {

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        sbn ?: return

        // Privacy-first filter: exit immediately for unsupported apps without reading text
        if (!NotificationParserRegistry.isSupportedPackage(sbn.packageName)) {
            return
        }

        val notification = sbn.notification ?: return
        // Skip ongoing or group summary notifications
        if ((notification.flags and Notification.FLAG_ONGOING_EVENT) != 0 ||
            (notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0
        ) {
            return
        }

        val extras = notification.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
        val text = bigText ?: extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()

        val parsed = NotificationParserRegistry.parseSafely(
            packageName = sbn.packageName,
            title = title,
            text = text,
            postedAtMillis = sbn.postTime,
        )

        // Ignore promotional / non-payment notifications without spamming user or backend
        if (parsed.outcome == ParseOutcome.IGNORED || parsed.outcome == ParseOutcome.UNSUPPORTED) {
            return
        }

        // Duplicate prevention via SHA-256 fingerprint
        if (NotificationEventStore.isDuplicateFingerprint(applicationContext, parsed.fingerprint)) {
            return
        }
        NotificationEventStore.recordFingerprint(applicationContext, parsed.fingerprint)
        NotificationEventStore.saveEvent(applicationContext, parsed)

        // Upload asynchronously via WorkManager (respects Doze / background limits)
        if (!NotificationEventStore.getBaseUrl(applicationContext).isNullOrBlank()) {
            BackendSyncWorker.enqueue(applicationContext, parsed)
        } else if (parsed.needsAttention) {
            SplitSmartNotifier.showActionableNotification(
                context = applicationContext,
                title = "Review ${parsed.app.displayName} notification",
                body = parsed.reason ?: "Some payment details were incomplete. Tap to add manually.",
                deepLink = "splitsmart://manual-transaction",
            )
        } else if (parsed.outcome == ParseOutcome.PARSED && parsed.amount != null && parsed.merchant != null) {
            SplitSmartNotifier.showActionableNotification(
                context = applicationContext,
                title = "Split ${parsed.currency} ${parsed.amount} at ${parsed.merchant}?",
                body = "Tap to review in SplitSmart. No Splitwise expense is created automatically.",
                deepLink = "splitsmart://transactions",
            )
        }
    }

    companion object {
        fun isNotificationAccessEnabled(context: Context): Boolean {
            return NotificationManagerCompat.getEnabledListenerPackages(context)
                .contains(context.packageName)
        }

        fun openNotificationAccessSettings(context: Context) {
            val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        }
    }
}
