package com.financialapp.app;

/**
 * When a new capture is likely the same payment as one already waiting. A likely repeat is still captured, but it
 * never rings and its review says so, because a payment counted twice is worse than one the reviewer discards.
 */
final class PurchaseDuplicateRule {
    static final long SAME_AMOUNT_WINDOW = 2L * 60 * 1000;
    static final long SAME_TEXT_WINDOW = 10L * 60 * 1000;

    private PurchaseDuplicateRule() {}

    /**
     * @param completed the earlier capture was saved or discarded, so only its identity and text fingerprint remain
     * @param apart milliseconds between the two alerts
     */
    static boolean likelySame(boolean sameSource, boolean sameText, boolean completed, long apart,
                              String amount, String currency, String earlierAmount, String earlierCurrency) {
        // A re-posted alert (same text) is flagged even after the first copy was saved.
        if (sameSource && sameText && apart < SAME_TEXT_WINDOW) return true;
        if (completed || amount == null || earlierAmount == null || apart >= SAME_AMOUNT_WINDOW) return false;
        if (currency != null && earlierCurrency != null && !currency.equals(earlierCurrency)) return false;
        // Any selected app: a card charged by a wallet and the wallet's own receipt are one payment told twice,
        // and the two rarely name the payee the same way, so the amount and the moment are what they share.
        try { return new java.math.BigDecimal(amount).compareTo(new java.math.BigDecimal(earlierAmount)) == 0; }
        catch (NumberFormatException unreadable) { return amount.equals(earlierAmount); }
    }
}
