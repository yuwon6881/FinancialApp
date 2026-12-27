# App permissions

The native apps gather every permission FinancialApp can use into one sheet, **App permissions**.

## When it appears

- Once per installation, unprompted, shortly after the first signed-in screen paints. By then sign-in, the
  new-account security questions and the account setup gate have all finished, because the sheet lives
  inside the signed-in shell. It also waits while the app is locked or the privacy check is pending,
  and while a cycle summary, pending bills, failed syncs, search, Ask AI, quick add, the transaction
  form or the reveal prompt is open.
- Closing it any way (Not now, Close, Done, Escape, swipe) records the first showing in
  `localStorage` (`financialapp.permissionSetup.v1`), so it is not offered unprompted again on that
  installation, whichever account signs in next.
- Any time from **Settings → App permissions → Manage permissions**.
- The web app has no sheet; the browser asks for each permission at the moment a feature needs it.

## Rows

| Row | Platform | What Allow does |
| --- | --- | --- |
| Notifications | Android, iOS | Asks for the system notification permission and enrols this installation for bill reminders and category spending alerts. Blocked: opens the app's notification settings (Android). Also reads Blocked when Android silences one of the two kinds, or, on Android 12 and older, when the app's own switch is off. |
| Camera | Android, iOS | Asks for the camera permission. Android reports Allowed without asking: the manifest declares no `CAMERA` permission, so receipt photos go through the system camera app. |
| Transaction detection | Android | Shows the existing consent sheet, then opens Android's notification-access page, then the source-app picker. Requires financial data to be revealed, as in Settings. |
| Keep detection running | Android | Optional, shown once detection is on. Opens App info for the Unrestricted battery setting. |

**Allow all** runs the system dialogs for every row still to allow, then stops at the detection consent
for the user to read; it never agrees on their behalf. Rows return to their real state whenever the app
comes back from system settings.

## How notifications differ by platform

| | Android app | Browser |
| --- | --- | --- |
| Permission | System dialog on Android 13 and later; the app's own switch on older versions. A refusal points at Android settings, with a button that opens them. | The browser's prompt. A refusal points at browser settings; a prompt closed without an answer can simply be asked again. |
| Categories | One each for **Bill reminders** and **Spending alerts** (`src/lib/push/nativeMessaging.ts`, ids shared with the API), so sound, pop-ups and the lock screen can differ. They start from how loud the earlier shared category was. | None. The browser decides sound and pop-ups per site. |
| App on screen | Goes to the notification shade like any other, with no second copy inside the app. | A notice inside the app with **View**. If the visible tab is locked, signed out or still starting, the service worker shows a system notification instead. |
| App closed | Delivered by the system. | Delivered while the browser is running. |
| Tapping | Opens the bill or the category limits once the app is unlocked. | Reuses the most recent tab, or opens a new one when that tab can't be steered. |
| Small icon | `ic_stat_financialapp` | `public/badge-96.png` (`scripts/generate-icons.mjs`) |

Bill reminders go out at 09:00 Malaysia time and expire at the end of that day; spending alerts are sent as the
amount is reached. Two alerts about the same bill date, or the same cycle's spending, replace each other.
