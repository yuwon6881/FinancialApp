import { activeSectionId, destinationForTab, hubEntries, type Destination } from '../components/nav/navModel'
import type { AppTab } from '../types'

export interface PageBarState {
  destination: Destination | null
  sectionId: string | null
  hiddenSections: readonly string[] | undefined
  showSections: boolean
  /** The open section is one of several pages in its group, which get a row of their own. */
  showPages: boolean
  /** Whether the page's figures follow the selected cycle rather than today. */
  showCyclePicker: boolean
}

/**
 * What stands above a page: the sections of its destination, and the cycle picker. The start-up
 * screen and the page itself both read it here, so one holds the exact place of the other.
 */
export function pageBarState(tab: AppTab, location: string, draftCount: number): PageBarState {
  const destination = destinationForTab(tab)
  const queryStart = location.indexOf('?')
  const sectionId = destination
    ? activeSectionId(
        destination,
        tab,
        queryStart < 0 ? location : location.slice(0, queryStart),
        queryStart < 0 ? '' : location.slice(queryStart),
      )
    : null
  // Review only appears while drafts wait, so Activity alone has a single section and no row.
  const hiddenSections = draftCount > 0 ? undefined : ['review']
  const entries = destination ? hubEntries(destination, hiddenSections) : []
  const showSections = entries.length > 1
  return {
    destination,
    sectionId,
    hiddenSections,
    showSections,
    showPages: showSections && entries.some(entry => entry.sections.length > 1 && entry.sections.some(section => section.id === sectionId)),
    showCyclePicker: tab === 'ledger' || tab === 'reports' || sectionId === 'bills',
  }
}
