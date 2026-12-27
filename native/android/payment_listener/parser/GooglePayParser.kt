package com.splitsmart.notifications.parser

import com.splitsmart.notifications.model.NormalizedPaymentNotification
import com.splitsmart.notifications.model.PaymentApp

/**
 * Dedicated parser for Google Pay India (com.google.android.apps.nbu.paisa.user).
 */
class GooglePayParser : PaymentNotificationParser {
    override val app: PaymentApp = PaymentApp.GOOGLE_PAY

    private val merchantPatterns = listOf(
        Regex(
            """paid\s+(?:₹|Rs\.?|INR)\s*[0-9,]+(?:\.[0-9]{1,2})?\s+to\s+([A-Za-z0-9\s*\-.&]+?)(?:\s+(?:using|via|on|UPI|Ref|UTR|from)\b|[.,!]|$)""",
            RegexOption.IGNORE_CASE
        ),
        Regex(
            """sent\s+(?:₹|Rs\.?|INR)\s*[0-9,]+(?:\.[0-9]{1,2})?\s+to\s+([A-Za-z0-9\s*\-.&]+?)(?:\s+(?:using|via|on|UPI|Ref|UTR|from)\b|[.,!]|$)""",
            RegexOption.IGNORE_CASE
        ),
        ParserUtils.GENERIC_MERCHANT_REGEX,
    )

    override fun parse(title: String, text: String, postedAtMillis: Long): NormalizedPaymentNotification {
        return ParserUtils.classifyAndBuild(
            app = app,
            title = title,
            text = text,
            postedAtMillis = postedAtMillis,
            merchantPatterns = merchantPatterns,
        )
    }
}
