package com.splitsmart.notifications.parser

import com.splitsmart.notifications.model.NormalizedPaymentNotification
import com.splitsmart.notifications.model.PaymentApp

/**
 * Dedicated parser for PhonePe (com.phonepe.app).
 */
class PhonePeParser : PaymentNotificationParser {
    override val app: PaymentApp = PaymentApp.PHONEPE

    private val merchantPatterns = listOf(
        Regex(
            """(?:paid|sent)\s+(?:₹|Rs\.?|INR)\s*[0-9,]+(?:\.[0-9]{1,2})?\s+to\s+([A-Za-z0-9\s*\-.&]+?)(?:\s+(?:from|via|on|UPI|Ref|UTR|using)\b|[.,!]|$)""",
            RegexOption.IGNORE_CASE
        ),
        Regex(
            """payment\s+of\s+(?:₹|Rs\.?|INR)\s*[0-9,]+(?:\.[0-9]{1,2})?\s+to\s+([A-Za-z0-9\s*\-.&]+?)(?:\s+(?:is|was|successful|via|on|UPI|Ref|UTR)\b|[.,!]|$)""",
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
