import { useEffect, useRef, useState } from 'react'
import type { LedgerAccount } from '../../../../types'
import { SAVINGS_GOAL_FUNDING_BUCKETS } from '../../../../lib/ledgerCategories'
import { useHighlightedElement } from '../../../ui/useHighlightedElement'

/** A link can name the whole page rather than one account on it. */
const PAGE_TARGET = '1'
const findBucket = (target: string) =>
  SAVINGS_GOAL_FUNDING_BUCKETS.find(bucket => bucket.toLowerCase() === target.toLowerCase())

/**
 * Which account is open in the panel, and where a link to this page leads: to an account, which
 * opens, or to a bucket or the page, which are only pointed at.
 */
export function useOpenAccount({ accounts, linkedId, onLinkArrived }: {
  accounts: LedgerAccount[]
  linkedId?: string | null
  /** Called once a link is taken over from the address, which should forget it. */
  onLinkArrived: () => void
}) {
  const [openAccountId, setOpenAccountId] = useState<string | null>(null)
  // Read from the live list, so an open panel follows its account.
  const openAccount = openAccountId ? accounts.find(account => account.id === openAccountId) ?? null : null

  // Once its account goes, the panel is done with it: a delete the server refuses brings the
  // account back to the list, not the panel back over whatever is being done by then.
  const shownId = useRef<string | null>(null)
  useEffect(() => {
    if (openAccount) shownId.current = openAccount.id
    else if (openAccountId !== null && shownId.current === openAccountId) setOpenAccountId(null)
  }, [openAccount, openAccountId])

  // The address forgets the account before the panel opens. The panel adds a step to Back, and an
  // address still naming the account would open it again each time Back closed it.
  const [linkTarget, setLinkTarget] = useState<string | null>(null)
  const onLinkArrivedRef = useRef(onLinkArrived)
  useEffect(() => { onLinkArrivedRef.current = onLinkArrived })
  useEffect(() => {
    if (!linkedId) return
    setLinkTarget(linkedId)
    if (linkedId !== PAGE_TARGET && !findBucket(linkedId)) setOpenAccountId(linkedId)
    onLinkArrivedRef.current()
  }, [linkedId])

  const linkedBucket = linkTarget ? findBucket(linkTarget) : undefined
  const elementId = linkedBucket
    ? `bucket-account-group-${linkedBucket}`
    : linkTarget === PAGE_TARGET ? 'settings-panel-accounts' : `account-row-${linkTarget}`
  useHighlightedElement(linkTarget === null ? null : elementId, () => setLinkTarget(null))

  return { openAccount, setOpenAccountId, linkTarget }
}
