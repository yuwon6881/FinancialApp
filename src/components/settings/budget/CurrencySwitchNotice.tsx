/**
 * What changing the app currency does, said before it happens. Ledger amounts are only relabelled.
 * Investments are kept in each fund's own currency and read at today's rate, so nothing about them
 * is recalculated -- only their totals wait, briefly, for a rate that has not been fetched yet.
 */
export function CurrencySwitchNotice({ from, to }: { from: string; to: string }) {
  return (
    <ul className="list-disc space-y-1.5 pl-4">
      <li>Your amounts keep their numbers. Only the label changes from {from} to {to}; nothing is converted.</li>
      <li>Investments are not recalculated. Their totals use today&apos;s {to} rate.</li>
      <li>Until that rate arrives, investment totals show as unavailable, never as zero.</li>
    </ul>
  )
}
