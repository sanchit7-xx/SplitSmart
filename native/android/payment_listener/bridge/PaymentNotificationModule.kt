package com.splitsmart.notifications.bridge

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.splitsmart.notifications.model.PaymentApp
import com.splitsmart.notifications.parser.NotificationParserRegistry
import com.splitsmart.notifications.service.PaymentNotificationListenerService
import com.splitsmart.notifications.storage.NotificationEventStore

class PaymentNotificationModule(
    private val reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "PaymentNotificationModule"

    @ReactMethod
    fun isAccessEnabled(promise: Promise) {
        promise.resolve(PaymentNotificationListenerService.isNotificationAccessEnabled(reactContext))
    }

    @ReactMethod
    fun openAccessSettings(promise: Promise) {
        try {
            PaymentNotificationListenerService.openNotificationAccessSettings(reactContext)
            promise.resolve(true)
        } catch (ex: Exception) {
            promise.reject("SETTINGS_ERROR", ex.message, ex)
        }
    }

    @ReactMethod
    fun getSupportedApps(promise: Promise) {
        val list = Arguments.createArray()
        listOf(PaymentApp.GOOGLE_PAY, PaymentApp.PHONEPE, PaymentApp.PAYTM).forEach { app ->
            val map = Arguments.createMap().apply {
                putString("code", app.code)
                putString("displayName", app.displayName)
                putString("packageName", app.packageName)
            }
            list.pushMap(map)
        }
        promise.resolve(list)
    }

    @ReactMethod
    fun configureBackend(baseUrl: String, accessToken: String, promise: Promise) {
        NotificationEventStore.configureBackend(reactContext, baseUrl, accessToken)
        promise.resolve(true)
    }

    @ReactMethod
    fun getLocalEvents(promise: Promise) {
        promise.resolve(NotificationEventStore.getEventsJson(reactContext))
    }

    @ReactMethod
    fun clearLocalEvents(promise: Promise) {
        NotificationEventStore.clearEvents(reactContext)
        promise.resolve(true)
    }

    @ReactMethod
    fun testParseNotification(packageName: String, title: String, text: String, promise: Promise) {
        val parsed = NotificationParserRegistry.parseSafely(packageName, title, text)
        val result = Arguments.createMap().apply {
            putString("app", parsed.app.code)
            putString("packageName", parsed.packageName)
            putString("parserVersion", parsed.parserVersion)
            putString("outcome", parsed.outcome.wireName)
            putString("confidence", parsed.confidence.wireName)
            putBoolean("needsAttention", parsed.needsAttention)
            putString("merchant", parsed.merchant)
            putString("amount", parsed.amount)
            putString("currency", parsed.currency)
            putString("paymentMethod", parsed.paymentMethod)
            putString("referenceId", parsed.referenceId)
            putString("reason", parsed.reason)
            putString("fingerprint", parsed.fingerprint)
        }
        promise.resolve(result)
    }
}
