package com.splitsmart.notifications.parser

import com.splitsmart.notifications.model.NormalizedPaymentNotification
import com.splitsmart.notifications.model.PaymentApp

/**
 * Dedicated parser for Paytm (net.one97.paytm).
 */
class PaytmParser : PaymentNotificationParser {
    override val app: PaymentApp = PaymentApp.PAYTM

    private val merchantPatterns = listOf(
        Regex(
            """(?:paid|sent)\s+(?:₹|Rs\.?|INR)\s*[0-9,]+(?:\.[0-9]{1,2})?\s+(?:to|at)\s+([A-Za-z0-9\s*\-.&]+?)(?:\s+(?:via|from|on|Order|Ref|UTR|using|at)\b|[.,!]|$)""",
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
