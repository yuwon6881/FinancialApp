import type { LedgerAccount, Transaction } from '../types'
import { isReportTransfer } from './transactionReportSemantics'
import { displayLedgerCategory } from './utils'
import { Capacitor } from '@capacitor/core'

/** Excel reads a BOM-less UTF-8 CSV as the system codepage; the server export writes one too. */
const UTF8_BOM = '\ufeff'

const DOWNLOAD_URL_LIFETIME_MS = 60_000

function escapeCsvField(val: string | number): string {
  const str = String(val)
  // A bare \r is a record break to spreadsheet readers, so it needs quoting like \n.
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

// User-editable text fields (description, category names, account names) can start with a
// formula-trigger character; spreadsheet apps (Excel/Sheets/LibreOffice) evaluate a leading
// =, +, -, or @ as a formula (CSV injection), including after leading spaces. Prefix with an
// apostrophe to force it to render as literal text.
const FORMULA_TRIGGER = /^[=+\-@\t\r]/
const LEADING_SPACE_FORMULA = /^ +[=+\-@]/
function escapeCsvTextField(val: string): string {
  return escapeCsvField(FORMULA_TRIGGER.test(val) || LEADING_SPACE_FORMULA.test(val) ? `'${val}` : val)
}

function displayCsvLedgerAllocation(ledgerCategory: string): string {
  const lower = ledgerCategory.toLowerCase()
  if (lower === 'accountmove') return 'Between accounts'
  if (lower.startsWith('incomesplit:')) return 'Income'
  if (lower.startsWith('transfer:')) {
    return ledgerCategory.substring('Transfer:'.length).replace('->', ' -> ')
  }
  return displayLedgerCategory(ledgerCategory)
}

function formatCsvAccount(accountName?: string, counterAccountName?: string): string {
  if (accountName && counterAccountName) return `${accountName} -> ${counterAccountName}`
  return accountName || counterAccountName || ''
}

export function toFilename(value: string): string {
  return value
    .replace(/[<>:"/\\|?*]+/g, '')
    .replace(/~/g, '-')
    .replace(/[,\s]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/_+$/g, '')
}

export function buildCsvContent(rows: Transaction[], accounts: ReadonlyArray<Pick<LedgerAccount, 'id' | 'name'>> = []): string {
  const accountNames = new Map(accounts.map(account => [account.id, account.name]))
  const headers = ['Date', 'Description', 'Category', 'Ledger Allocation', 'Debit (Outflow)', 'Credit (Inflow)', 'Internal Movement', 'Account']
  const dataRows = rows.map(t => {
    const isOutflow = t.amount < 0
    const ledgerCategory = t.ledgerCategory || ''
    // Shared transfer semantics matching the server export, `ledgerTotals`, and `txType=transfer`.
    const isTransfer = isReportTransfer(t)
    const ledgerAllocation = displayCsvLedgerAllocation(ledgerCategory)
    const accountName = t.accountId ? accountNames.get(t.accountId) : undefined
    const counterAccountName = t.counterAccountId ? accountNames.get(t.counterAccountId) : undefined
    return [
      escapeCsvField((t.date || '').slice(0, 10)),
      escapeCsvTextField(t.description),
      escapeCsvTextField(t.category),
      escapeCsvTextField(ledgerAllocation),
      !isTransfer && isOutflow ? escapeCsvField(Math.abs(t.amount).toFixed(2)) : '',
      !isTransfer && !isOutflow ? escapeCsvField(t.amount.toFixed(2)) : '',
      isTransfer ? escapeCsvField(Math.abs(t.amount).toFixed(2)) : '',
      // The name or nothing — never the id. Missing accounts stay blank just as the server export does,
      // and transfers / account moves name both source and destination accounts.
      escapeCsvTextField(formatCsvAccount(accountName, counterAccountName)),
    ]
  })
  return [headers.join(','), ...dataRows.map(e => e.join(','))].join('\n')
}

export async function downloadCsvBlob(blob: Blob, filename: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const { shareBlobAsNativeFile } = await import('./native/shareFile')
    await shareBlobAsNativeFile(blob, filename)
    return
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.setAttribute('href', url)
  link.setAttribute('download', filename)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  // The browser reads the URL after the click returns. Revoked straight away, Safari and Firefox
  // could find it already gone and save nothing, which showed up on larger archives.
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS)
}

export async function downloadCsvRows(rows: Transaction[], filename: string, accounts: ReadonlyArray<Pick<LedgerAccount, 'id' | 'name'>> = []): Promise<void> {
  const csvContent = buildCsvContent(rows, accounts)
  // Byte-order mark, as the server export writes: without it Excel reads the UTF-8 bytes as the
  // system codepage, so a page exported from here mangled non-ASCII text that the full export kept.
  const csvBlob = new Blob([UTF8_BOM, csvContent], { type: 'text/csv;charset=utf-8;' })
  await downloadCsvBlob(csvBlob, filename)
}
