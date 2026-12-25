import type { ComponentType } from 'react'
import { ArrowLeftRight, ChartPie, ChartSpline, House, Landmark } from 'lucide-react'
import type { AppTab } from '../../types'
import { insightsSectionOf, isLoansLocation, isRewardsLocation } from '../../lib/appLocation'

/**
 * The five Lumen destinations. Every tab belongs to exactly one, except Settings, which is a
 * utility reached from the profile menu and the sidebar footer rather than a place you browse.
 */
export type DestinationId = 'today' | 'activity' | 'plan' | 'wealth' | 'insights'

export interface HubSection {
  id: string
  label: string
  tab: AppTab
  /** Extra search the section is addressed by (Loans shares the Recurring tab). */
  search?: Record<string, string | null>
}

/** Sections that share one entry in the row, told apart by a switch beside it. */
export interface SectionGroup {
  id: string
  label: string
  sectionIds: readonly string[]
}

export interface Destination {
  id: DestinationId
  label: string
  Icon: ComponentType<{ className?: string; strokeWidth?: number }>
  tabs: readonly AppTab[]
  /** Sub-sections shown as a segmented row at the top of the destination. */
  sections?: readonly HubSection[]
  groups?: readonly SectionGroup[]
}

export const DESTINATIONS: readonly Destination[] = [
  { id: 'today', label: 'Today', Icon: House, tabs: ['dashboard'] },
  {
    id: 'activity',
    label: 'Activity',
    Icon: ArrowLeftRight,
    tabs: ['ledger', 'drafts'],
    sections: [
      { id: 'transactions', label: 'Transactions', tab: 'ledger' },
      { id: 'review', label: 'Review', tab: 'drafts' },
    ],
  },
  {
    id: 'plan',
    label: 'Plan',
    Icon: ChartPie,
    tabs: ['budget', 'recurring', 'stability', 'wishlist'],
    sections: [
      { id: 'budget', label: 'Budget', tab: 'budget' },
      { id: 'bills', label: 'Bills', tab: 'recurring', search: { section: 'recurring', loan: null } },
      { id: 'loans', label: 'Loans', tab: 'recurring', search: { section: 'loans', subscription: null } },
      { id: 'emergency-fund', label: 'Stability fund', tab: 'stability' },
      { id: 'commitments', label: 'Commitments', tab: 'wishlist', search: { section: 'commitments', reward: null } },
      { id: 'rewards', label: 'Rewards', tab: 'wishlist', search: { section: 'rewards', commitment: null } },
    ],
    // What money is spent on, what is owed, and what is kept. Six entries overflowed a phone.
    groups: [
      { id: 'bills', label: 'Bills', sectionIds: ['bills', 'loans'] },
      { id: 'savings', label: 'Savings', sectionIds: ['emergency-fund', 'commitments', 'rewards'] },
    ],
  },
  {
    id: 'wealth',
    label: 'Wealth',
    Icon: Landmark,
    tabs: ['accounts', 'investments', 'documents'],
    sections: [
      { id: 'accounts', label: 'Accounts', tab: 'accounts' },
      { id: 'investments', label: 'Investments', tab: 'investments' },
      { id: 'vault', label: 'Vault', tab: 'documents' },
    ],
  },
  {
    id: 'insights',
    label: 'Insights',
    Icon: ChartSpline,
    tabs: ['reports'],
    sections: [
      { id: 'overview', label: 'Overview', tab: 'reports', search: { section: null, focus: null, focusCategory: null } },
      { id: 'spending', label: 'Spending', tab: 'reports', search: { section: 'spending', focus: null, focusCategory: null } },
      { id: 'trends', label: 'Trends', tab: 'reports', search: { section: 'trends', focus: null, focusCategory: null } },
    ],
  },
] as const

export function destinationForTab(tab: AppTab): Destination | null {
  return DESTINATIONS.find(destination => destination.tabs.includes(tab)) ?? null
}

/** Which sub-section of a destination the current address shows. */
export function activeSectionId(destination: Destination, tab: AppTab, pathname: string, search: string): string | null {
  const sections = destination.sections
  if (!sections) return null
  if (tab === 'recurring') return isLoansLocation(pathname, search) ? 'loans' : 'bills'
  if (tab === 'wishlist') return isRewardsLocation(pathname, search) ? 'rewards' : 'commitments'
  if (tab === 'reports') return insightsSectionOf(search)
  return sections.find(section => section.tab === tab)?.id ?? null
}

/** The tab a destination opens on: the last section visited this session, else its first. */
const LAST_SECTION_KEY = 'lumen:last-section:'

const groupKey = (destination: DestinationId, groupId: string) => `${LAST_SECTION_KEY}${destination}:${groupId}`

export function rememberSection(destination: DestinationId, sectionId: string) {
  const group = DESTINATIONS.find(item => item.id === destination)?.groups?.find(item => item.sectionIds.includes(sectionId))
  try {
    sessionStorage.setItem(LAST_SECTION_KEY + destination, sectionId)
    if (group) sessionStorage.setItem(groupKey(destination, group.id), sectionId)
  } catch {
    // Storage can be unavailable; the destination then opens on its first section.
  }
}

export interface HubEntry {
  id: string
  label: string
  sections: readonly HubSection[]
}

/** The row's entries: a group stands where its first section would, and the rest stand alone. */
export function hubEntries(destination: Destination, hidden: readonly string[] = []): HubEntry[] {
  const entries: HubEntry[] = []
  for (const section of destination.sections ?? []) {
    if (hidden.includes(section.id)) continue
    const group = destination.groups?.find(item => item.sectionIds.includes(section.id))
    if (!group) entries.push({ id: section.id, label: section.label, sections: [section] })
    else if (!entries.some(entry => entry.id === group.id)) {
      const sections = destination.sections!.filter(item => group.sectionIds.includes(item.id) && !hidden.includes(item.id))
      entries.push({ id: group.id, label: group.label, sections })
    }
  }
  return entries
}

/** The section an entry opens on: the one last visited in it, else its first. */
export function landingInEntry(destination: DestinationId, entry: HubEntry): HubSection {
  let remembered: string | null = null
  try {
    remembered = sessionStorage.getItem(groupKey(destination, entry.id))
  } catch {
    remembered = null
  }
  return entry.sections.find(section => section.id === remembered) ?? entry.sections[0]
}

export function landingSection(destination: Destination): HubSection | null {
  if (!destination.sections) return null
  let remembered: string | null = null
  try {
    remembered = sessionStorage.getItem(LAST_SECTION_KEY + destination.id)
  } catch {
    remembered = null
  }
  return destination.sections.find(section => section.id === remembered) ?? destination.sections[0]
}
