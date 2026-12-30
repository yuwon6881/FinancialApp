package com.financialapp.app;

import org.junit.Test;
import static org.junit.Assert.*;

public class PurchaseDuplicateRuleTest {
    private static final long MINUTE = 60L * 1000;

    @Test public void flagsTheSameAlertRepostedWithinTenMinutesEvenAfterItWasSaved() {
        assertTrue(PurchaseDuplicateRule.likelySame(true, true, true, 9 * MINUTE, "12.50", "MYR", null, null));
        assertFalse(PurchaseDuplicateRule.likelySame(true, true, true, 11 * MINUTE, "12.50", "MYR", null, null));
        // Same text from another app is a different alert, judged by its amount.
        assertFalse(PurchaseDuplicateRule.likelySame(false, true, true, MINUTE, "12.50", "MYR", null, null));
    }

    @Test public void flagsTheSameAmountFromAnySelectedAppWithinTwoMinutes() {
        // The card's alert and the wallet's receipt for one payment rarely name the payee alike.
        assertTrue(PurchaseDuplicateRule.likelySame(false, false, false, MINUTE, "50.00", "MYR", "50", "MYR"));
        assertTrue(PurchaseDuplicateRule.likelySame(true, false, false, MINUTE, "50.00", null, "50.00", "MYR"));
        assertFalse(PurchaseDuplicateRule.likelySame(false, false, false, 3 * MINUTE, "50.00", "MYR", "50.00", "MYR"));
    }

    @Test public void keepsDifferentAmountsCurrenciesAndSavedCapturesApart() {
        assertFalse(PurchaseDuplicateRule.likelySame(true, false, false, MINUTE, "50.00", "MYR", "50.10", "MYR"));
        assertFalse(PurchaseDuplicateRule.likelySame(true, false, false, MINUTE, "50.00", "MYR", "50.00", "SGD"));
        assertFalse(PurchaseDuplicateRule.likelySame(true, false, true, MINUTE, "50.00", "MYR", "50.00", "MYR"));
        assertFalse(PurchaseDuplicateRule.likelySame(true, false, false, MINUTE, null, null, "50.00", "MYR"));
    }
}
