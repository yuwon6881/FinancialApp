import type { InvestmentAccount, InvestmentActivity, InvestmentCashFlow, InvestmentInstrument, LedgerAccount, Loan, RecurringPayment, SavingsGoal, TaxReliefCategoryDefinition, TaxReliefSharedCap, Transaction, TransactionCategory, VaultDocument, WishlistItem } from '../types'
import type { EntityKind } from './outbox'

// The records as they were before an edit, kept from the moment it is made. Building the Undo itself
// waits for the change to be sent, so it lives in `undo.ts` and arrives with the sender.

/**
 * Note this union does NOT police which entities have undo support: its loosest member only
 * requires `{ id: string, name: string }`, so almost any domain record is structurally assignable
 * and a missing entity type-checks silently. `Loan` was absent here for as long as it was absent
 * from `buildUndoAction`, and `tsc` never flagged either. The switch below is the real registry --
 * adding a member here buys documentation, not enforcement.
 */
export type UndoSnapshot = (Transaction | RecurringPayment | TransactionCategory | WishlistItem | SavingsGoal | LedgerAccount | Loan | InvestmentAccount | InvestmentInstrument | InvestmentActivity | InvestmentCashFlow | TaxReliefCategoryDefinition | TaxReliefSharedCap | VaultDocument) & {
  isPendingSync?: boolean
  isPendingDelete?: boolean
}

export type RequestSensitiveReveal = () => void

export const snapshotKey = (entity: EntityKind, targetId: string) => `${entity}:${targetId}`

export function snapshotForUndo(
  snapshots: Map<string, UndoSnapshot>,
  entity: EntityKind,
  targetId: string,
  value: UndoSnapshot | undefined,
): void {
  if (!value) return
  const key = snapshotKey(entity, targetId)
  if (snapshots.has(key)) return
  const clean = { ...value }
  delete clean.isPendingSync
  delete clean.isPendingDelete
  snapshots.set(key, clean)
}

/**
 * Drop a captured snapshot without building an undo from it. `buildUndoAction` consumes the map on
 * the success path only, so every terminal failure has to release its own key: capture is
 * first-write-wins, and a snapshot left behind by a failed op would be handed to the *next* edit of
 * the same row, whose Undo would then revert past the edit the user actually kept.
 */
export function releaseUndoSnapshot(
  snapshots: Map<string, UndoSnapshot>,
  entity: EntityKind,
  targetId: string,
): void {
  snapshots.delete(snapshotKey(entity, targetId))
}

/**
 * Follow a server-assigned id onto the snapshot map. The queue remaps `targetId` when an add
 * resolves, and these keys are built from that same id, so without this the snapshot for an
 * in-flight edit becomes unreachable and the row silently loses its Undo.
 */
export function remapUndoSnapshotTarget(
  snapshots: Map<string, UndoSnapshot>,
  entity: EntityKind,
  fromTargetId: string,
  toTargetId: string,
): void {
  if (fromTargetId === toTargetId) return
  const from = snapshotKey(entity, fromTargetId)
  const existing = snapshots.get(from)
  if (!existing) return
  snapshots.delete(from)
  const to = snapshotKey(entity, toTargetId)
  if (!snapshots.has(to)) snapshots.set(to, existing)
}
