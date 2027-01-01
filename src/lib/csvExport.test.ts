import { describe, expect, it } from 'vitest'
import type { Transaction } from '../types'
import { buildCsvContent } from './csvExport'

const row = (partial: Partial<Transaction>): Transaction => ({
  id: 'tx-1',
  date: '2026-07-13',
  description: 'Transaction',
  category: 'Other',
  ledgerCategory: 'Essentials',
  amount: -10,
  ...partial,
} as Transaction)

describe('buildCsvContent', () => {
  it('keeps internal movements out of cash-flow debit and credit columns', () => {
    const csv = buildCsvContent([
      row({ description: 'Salary', category: 'Salary', ledgerCategory: 'Income', amount: 1000 }),
      row({
        id: 'tx-1-split-Essentials',
        description: '[Split: Essentials] Salary',
        category: 'Transfer',
        ledgerCategory: 'Transfer:Income->Essentials',
        amount: 500,
      }),
    ])

    expect(csv).toContain('Ledger Allocation,Debit (Outflow),Credit (Inflow),Internal Movement')
    expect(csv).toContain('Salary,Salary,Income,,1000.00,')
    expect(csv).toContain('Transfer,Income -> Essentials,,,500.00')
  })

  it('classifies a lower-cased transfer as internal movement, as the server export does', () => {
    const csv = buildCsvContent([
      row({ description: 'Move', ledgerCategory: 'transfer:Essentials->Rewards', amount: -50 }),
    ])

    expect(csv).toContain('Essentials -> Rewards,,,50.00')
  })

  it('quotes a field containing a bare carriage return, as the server export does', () => {
    const csv = buildCsvContent([row({ description: 'Coffee\rBeans' })])

    expect(csv).toContain('"Coffee\rBeans"')
  })

  it('leaves the account column blank rather than writing an opaque account id', () => {
    const namedCsv = buildCsvContent(
      [row({ accountId: 'acc-1' })],
      [{ id: 'acc-1', name: 'Everyday' }],
    )
    expect(namedCsv.trim().endsWith('Everyday')).toBe(true)

    // Missing accounts stay blank, matching the server export.
    const unknownCsv = buildCsvContent([row({ accountId: 'acc-missing' })], [])
    expect(unknownCsv).not.toContain('acc-missing')
    expect(unknownCsv.trim().endsWith(',')).toBe(true)
  })

  it('includes both source and destination accounts for transfers and card payments', () => {
    const csv = buildCsvContent(
      [
        row({
          description: 'Pay Visa',
          category: 'Transfer',
          ledgerCategory: 'AccountMove',
          amount: 320,
          accountId: 'acc-bank',
          counterAccountId: 'acc-card',
        }),
        row({
          description: 'Save',
          category: 'Transfer',
          ledgerCategory: 'Transfer:Essentials->Growth',
          amount: 500,
          accountId: 'acc-bank',
          counterAccountId: 'acc-growth',
        }),
      ],
      [
        { id: 'acc-bank', name: 'Main Bank' },
        { id: 'acc-card', name: 'Visa Card' },
        { id: 'acc-growth', name: 'Broker Cash' },
      ],
    )

    expect(csv).toContain('2026-07-13,Pay Visa,Transfer,Between accounts,,,320.00,Main Bank -> Visa Card')
    expect(csv).toContain('2026-07-13,Save,Transfer,Essentials -> Growth,,,500.00,Main Bank -> Broker Cash')
  })

  it('matches server report transfer semantics, case-insensitive income splits, dates, and formula guards', () => {
    const csv = buildCsvContent(
      [
        row({
          date: '2026-07-13T12:00:00Z',
          description: 'Salary',
          category: 'Salary',
          ledgerCategory: 'incomesplit:50,25,15,10',
          amount: 4000,
        }),
        row({
          description: 'Manual move',
          category: 'transfer',
          ledgerCategory: 'Essentials',
          amount: -50,
          accountId: 'acc-1',
        }),
        row({
          description: ' =SUM(A1)',
          category: 'Food',
          ledgerCategory: '=BadBucket',
          amount: -8,
          accountId: 'acc-formula',
        }),
      ],
      [
        { id: 'acc-1', name: 'Everyday' },
        { id: 'acc-formula', name: '+Card' },
      ],
    )

    expect(csv).toContain('2026-07-13,Salary,Salary,Income,,4000.00,,')
    expect(csv).toContain('2026-07-13,Manual move,transfer,Essentials,,,50.00,Everyday')
    expect(csv).toContain("2026-07-13,' =SUM(A1),Food,'=BadBucket,8.00,,,'+Card")
  })
})
