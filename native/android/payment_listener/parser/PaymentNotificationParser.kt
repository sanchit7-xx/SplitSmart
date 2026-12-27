package com.splitsmart.notifications.parser

import com.splitsmart.notifications.model.Confidence
import com.splitsmart.notifications.model.NormalizedPaymentNotification
import com.splitsmart.notifications.model.ParseOutcome
import com.splitsmart.notifications.model.PaymentApp
import java.math.BigDecimal
import java.math.RoundingMode
import java.security.MessageDigest
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

interface PaymentNotificationParser {
    val app: PaymentApp
    fun parse(title: String, text: String, postedAtMillis: Long): NormalizedPaymentNotification
}

object ParserUtils {
    private val AMOUNT_REGEX = Regex(
        """(?:Rs\.?|INR|₹)\s*([0-9,]+(?:\.[0-9]{1,2})?)""",
        RegexOption.IGNORE_CASE
    )
    private val REF_REGEX = Regex(
        """(?:UPI\s*Ref(?:\s*No\.?)?|Ref(?:\s*No\.?|\s*ID)?|UTR|Txn(?:\s*ID)?|Order(?:\s*ID)?)[:\s#-]*([A-Za-z0-9\-]{5,})""",
        RegexOption.IGNORE_CASE
    )
    val GENERIC_MERCHANT_REGEX = Regex(
        """(?:at|to|towards)\s+([A-Za-z0-9\s*\-.&]+?)(?:\s+(?:on|via|Ref|UTR|dated|using|from|with|for)\b|[.,!]|$)""",
        RegexOption.IGNORE_CASE
    )

    private val PROMO_KEYWORDS = listOf(
        "cashback", "scratch card", "reward", "offer", "voucher",
        "win up to", "unlocked", "discount", "refer and earn",
        "reminder", "autopay reminder", "bill due"
    )
    private val FAILED_KEYWORDS = listOf(
        "failed", "declined", "unsuccessful", "could not be completed",
        "cancelled", "reversed", "debited amount will be refunded"
    )
    private val AMBIGUOUS_KEYWORDS = listOf(
        "pending", "processing", "awaiting", "in progress", "under review",
        "you received", "received from", "credited", "refund",
        "requested", "collect request", "requesting", "mandate"
    )
    private val DEBIT_KEYWORDS = listOf(
        "paid", "sent", "debited", "payment successful",
        "payment of", "spent", "transferred"
    )

    private val MINUTE_BUCKET_FORMATTER: DateTimeFormatter =
        DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm").withZone(ZoneOffset.UTC)

    fun extractAmount(input: String): String? {
        val raw = AMOUNT_REGEX.find(input)?.groupValues?.getOrNull(1) ?: return null
        return try {
            val decimal = BigDecimal(raw.replace(",", "")).setScale(2, RoundingMode.HALF_UP)
            if (decimal > BigDecimal.ZERO) decimal.toPlainString() else null
        } catch (_: NumberFormatException) {
            null
        }
    }

    fun extractReference(input: String): String? {
        return REF_REGEX.find(input)?.groupValues?.getOrNull(1)?.trim()?.takeIf { it.isNotEmpty() }
    }

    fun extractCurrency(input: String): String {
        val lowered = input.lowercase()
        return when {
            lowered.contains("₹") || lowered.contains("rs") || lowered.contains("inr") -> "INR"
            lowered.contains("$") || lowered.contains("usd") -> "USD"
            lowered.contains("£") || lowered.contains("gbp") -> "GBP"
            lowered.contains("€") || lowered.contains("eur") -> "EUR"
            else -> "INR"
        }
    }

    fun extractPaymentMethod(input: String): String {
        val lowered = input.lowercase()
        return when {
            lowered.contains("credit card") || lowered.contains("cc ") -> "Credit Card"
            lowered.contains("debit card") || lowered.contains("dc ") -> "Debit Card"
            lowered.contains("netbanking") || lowered.contains("neft") || lowered.contains("imps") -> "NetBanking"
            else -> "UPI"
        }
    }

    fun extractMerchant(input: String, patterns: List<Regex>): String? {
        val ignored = setOf("upi", "bank", "account", "your")
        for (regex in patterns) {
            val candidate = regex.find(input)?.groupValues?.getOrNull(1)?.trim(' ', '.', ',', '-', ':')
            if (!candidate.isNullOrBlank() && candidate.lowercase() !in ignored) {
                return candidate
            }
        }
        return null
    }

    fun fingerprint(
        packageName: String,
        title: String,
        text: String,
        referenceId: String?,
        postedAtMillis: Long
    ): String {
        val raw = if (!referenceId.isNullOrBlank()) {
            "$packageName|ref|${referenceId.trim().lowercase()}"
        } else {
            val bucket = MINUTE_BUCKET_FORMATTER.format(Instant.ofEpochMilli(postedAtMillis))
            val normTitle = title.trim().lowercase().replace(Regex("\\s+"), " ")
            val normText = text.trim().lowercase().replace(Regex("\\s+"), " ")
            "$packageName|$bucket|$normTitle|$normText"
        }
        val digest = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    fun classifyAndBuild(
        app: PaymentApp,
        title: String,
        text: String,
        postedAtMillis: Long,
        merchantPatterns: List<Regex>,
    ): NormalizedPaymentNotification {
        val combined = "$title $text".trim()
        val lowered = combined.lowercase()
        val isoTime = Instant.ofEpochMilli(postedAtMillis).toString()

        if (combined.isBlank()) {
            return NormalizedPaymentNotification(
                app = app,
                packageName = app.packageName,
                outcome = ParseOutcome.INCOMPLETE,
                confidence = Confidence.NONE,
                needsAttention = true,
                occurredAtIso = isoTime,
                rawTitle = title,
                rawText = text,
                reason = "Notification content is empty or redacted by the OS.",
                fingerprint = fingerprint(app.packageName, title, text, null, postedAtMillis),
            )
        }

        val hasDebitVerb = listOf("paid ", "debited", "payment successful").any { lowered.contains(it) }
        val refId = extractReference(combined)
        val fp = fingerprint(app.packageName, title, text, refId, postedAtMillis)

        if (PROMO_KEYWORDS.any { lowered.contains(it) } && !hasDebitVerb) {
            return NormalizedPaymentNotification(
                app = app,
                packageName = app.packageName,
                outcome = ParseOutcome.IGNORED,
                confidence = Confidence.NONE,
                needsAttention = false,
                occurredAtIso = isoTime,
                rawTitle = title,
                rawText = text,
                reason = "Non-payment promotional or reminder notification ignored.",
                fingerprint = fp,
            )
        }

        val amount = extractAmount(combined)
        val currency = extractCurrency(combined)
        val method = extractPaymentMethod(combined)
        val merchant = extractMerchant(combined, merchantPatterns)

        // Never treat failed/declined/reversed alerts as successful transactions
        if (FAILED_KEYWORDS.any { lowered.contains(it) }) {
            return NormalizedPaymentNotification(
                app = app,
                packageName = app.packageName,
                outcome = ParseOutcome.FAILED_PAYMENT,
                confidence = if (amount != null) Confidence.HIGH else Confidence.LOW,
                needsAttention = false,
                merchant = merchant,
                amount = amount,
                currency = currency,
                paymentMethod = method,
                referenceId = refId,
                occurredAtIso = isoTime,
                rawTitle = title,
                rawText = text,
                reason = "Payment failed, declined, or reversed. Not recorded as a successful transaction.",
                fingerprint = fp,
            )
        }

        // Pending, incoming, collect requests, or refunds need manual review
        if (AMBIGUOUS_KEYWORDS.any { lowered.contains(it) }) {
            return NormalizedPaymentNotification(
                app = app,
                packageName = app.packageName,
                outcome = ParseOutcome.AMBIGUOUS,
                confidence = Confidence.LOW,
                needsAttention = true,
                merchant = merchant,
                amount = amount,
                currency = currency,
                paymentMethod = method,
                referenceId = refId,
                occurredAtIso = isoTime,
                rawTitle = title,
                rawText = text,
                reason = "Payment is pending, incoming, or ambiguous. Review before recording.",
                fingerprint = fp,
            )
        }

        if (DEBIT_KEYWORDS.none { lowered.contains(it) }) {
            return NormalizedPaymentNotification(
                app = app,
                packageName = app.packageName,
                outcome = ParseOutcome.AMBIGUOUS,
                confidence = Confidence.LOW,
                needsAttention = amount != null,
                merchant = merchant,
                amount = amount,
                currency = currency,
                paymentMethod = method,
                referenceId = refId,
                occurredAtIso = isoTime,
                rawTitle = title,
                rawText = text,
                reason = "Could not confirm whether this notification is an outgoing payment.",
                fingerprint = fp,
            )
        }

        if (amount == null) {
            return NormalizedPaymentNotification(
                app = app,
                packageName = app.packageName,
                outcome = ParseOutcome.INCOMPLETE,
                confidence = Confidence.LOW,
                needsAttention = true,
                merchant = merchant,
                currency = currency,
                paymentMethod = method,
                referenceId = refId,
                occurredAtIso = isoTime,
                rawTitle = title,
                rawText = text,
                reason = "Amount missing from payment notification. Enter manually if needed.",
                fingerprint = fp,
            )
        }

        if (merchant.isNullOrBlank()) {
            return NormalizedPaymentNotification(
                app = app,
                packageName = app.packageName,
                outcome = ParseOutcome.INCOMPLETE,
                confidence = Confidence.MEDIUM,
                needsAttention = true,
                amount = amount,
                currency = currency,
                paymentMethod = method,
                referenceId = refId,
                occurredAtIso = isoTime,
                rawTitle = title,
                rawText = text,
                reason = "Merchant name missing from payment notification. Review or enter manually.",
                fingerprint = fp,
            )
        }

        return NormalizedPaymentNotification(
            app = app,
            packageName = app.packageName,
            outcome = ParseOutcome.PARSED,
            confidence = if (refId != null) Confidence.HIGH else Confidence.MEDIUM,
            needsAttention = false,
            merchant = merchant,
            amount = amount,
            currency = currency,
            paymentMethod = method,
            referenceId = refId,
            occurredAtIso = isoTime,
            rawTitle = title,
            rawText = text,
            fingerprint = fp,
        )
    }
}
