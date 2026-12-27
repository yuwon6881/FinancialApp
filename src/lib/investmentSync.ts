/**
 * Asks every mounted investment surface to read itself again, and resolves once they all have.
 * Rejects when one of them could not, so a caller that must not lose work can try again later.
 */
export async function reconcileInvestmentViews(operations?: string[]): Promise<void> {
  const reconciliations: Promise<void>[] = []
  window.dispatchEvent(new CustomEvent('investment-sync', {
    detail: { operations, acknowledge: (work: Promise<void>) => { reconciliations.push(work) } },
  }))
  await Promise.all(reconciliations)
}
