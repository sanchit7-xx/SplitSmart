package com.splitsmart.notifications.parser

import com.splitsmart.notifications.model.Confidence
import com.splitsmart.notifications.model.NormalizedPaymentNotification
import com.splitsmart.notifications.model.ParseOutcome
import com.splitsmart.notifications.model.PaymentApp
import java.time.Instant

object NotificationParserRegistry {
    private val parsers: Map<PaymentApp, PaymentNotificationParser> = mapOf(
        PaymentApp.GOOGLE_PAY to GooglePayParser(),
        PaymentApp.PHONEPE to PhonePeParser(),
        PaymentApp.PAYTM to PaytmParser(),
    )

    val supportedPackages: Set<String> = parsers.keys.map { it.packageName }.toSet()

    fun isSupportedPackage(packageName: String?): Boolean {
        return !packageName.isNullOrBlank() && packageName in supportedPackages
    }

    fun parseSafely(
        packageName: String?,
        title: String,
        text: String,
        postedAtMillis: Long = System.currentTimeMillis(),
    ): NormalizedPaymentNotification {
        val pkg = packageName.orEmpty().trim()
        val app = PaymentApp.fromPackage(pkg)
        val parser = parsers[app]

        if (parser == null) {
            return NormalizedPaymentNotification(
                app = PaymentApp.UNSUPPORTED,
                packageName = pkg,
                outcome = ParseOutcome.UNSUPPORTED,
                confidence = Confidence.NONE,
                needsAttention = false,
                occurredAtIso = Instant.ofEpochMilli(postedAtMillis).toString(),
                rawTitle = "",
                rawText = "",
                reason = "Package '$pkg' is not a supported Indian payment application.",
                fingerprint = ParserUtils.fingerprint(pkg, "", "", null, postedAtMillis),
            )
        }

        return try {
            parser.parse(title, text, postedAtMillis)
        } catch (ex: Exception) {
            NormalizedPaymentNotification(
                app = app,
                packageName = pkg,
                outcome = ParseOutcome.PARSE_ERROR,
                confidence = Confidence.NONE,
                needsAttention = true,
                occurredAtIso = Instant.ofEpochMilli(postedAtMillis).toString(),
                rawTitle = title,
                rawText = text,
                reason = "Parser failure (${NormalizedPaymentNotification.PARSER_VERSION}): ${ex.message}",
                fingerprint = ParserUtils.fingerprint(pkg, title, text, null, postedAtMillis),
            )
        }
    }
}
