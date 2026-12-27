package com.splitsmart.notifications.model

enum class PaymentApp(val code: String, val packageName: String, val displayName: String) {
    GOOGLE_PAY("gpay", "com.google.android.apps.nbu.paisa.user", "Google Pay"),
    PHONEPE("phonepe", "com.phonepe.app", "PhonePe"),
    PAYTM("paytm", "net.one97.paytm", "Paytm"),
    UNSUPPORTED("unknown", "", "Unsupported App");

    companion object {
        fun fromPackage(packageName: String?): PaymentApp {
            if (packageName.isNullOrBlank()) return UNSUPPORTED
            return entries.firstOrNull { it.packageName == packageName } ?: UNSUPPORTED
        }
    }
}

enum class ParseOutcome(val wireName: String) {
    PARSED("parsed"),
    FAILED_PAYMENT("failed_payment"),
    AMBIGUOUS("ambiguous"),
    INCOMPLETE("incomplete"),
    IGNORED("ignored"),
    UNSUPPORTED("unsupported"),
    PARSE_ERROR("failed"),
}

enum class Confidence(val wireName: String) {
    HIGH("high"),
    MEDIUM("medium"),
    LOW("low"),
    NONE("none"),
}

data class NormalizedPaymentNotification(
    val app: PaymentApp,
    val packageName: String,
    val parserVersion: String = PARSER_VERSION,
    val outcome: ParseOutcome,
    val confidence: Confidence,
    val needsAttention: Boolean,
    val merchant: String? = null,
    val amount: String? = null,
    val currency: String = "INR",
    val paymentMethod: String = "UPI",
    val referenceId: String? = null,
    val occurredAtIso: String,
    val rawTitle: String,
    val rawText: String,
    val reason: String? = null,
    val fingerprint: String,
) {
    companion object {
        const val PARSER_VERSION = "1.0.0"
    }
}
