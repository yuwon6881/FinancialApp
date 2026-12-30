import { describe, expect, it } from 'vitest'
import { BILL_FIELD_GROUPS, withNewestCopy } from './newestCopy'

const opened = { name: 'Internet', amount: 120, ledgerCategory: 'Essentials', accountId: 'maybank', endDate: null as string | null }

describe('withNewestCopy', () => {
  it('keeps what the form changed and takes the rest from the record as it is now', () => {
    const edited = { ...opened, name: 'Unifi' }
    const newest = { ...opened, name: 'Home internet', amount: 139, endDate: '2027-01-01' }

    expect(withNewestCopy(edited, opened, newest)).toEqual({ ...newest, name: 'Unifi' })
  })

  it('keeps fields that belong together as one', () => {
    const edited = { ...opened, accountId: 'cimb' }
    const newest = { ...opened, ledgerCategory: 'Rewards', accountId: 'tng' }

    expect(withNewestCopy(edited, opened, newest, BILL_FIELD_GROUPS)).toMatchObject({ ledgerCategory: 'Essentials', accountId: 'cimb' })
    expect(withNewestCopy({ ...opened, name: 'Unifi' }, opened, newest, BILL_FIELD_GROUPS))
      .toMatchObject({ ledgerCategory: 'Rewards', accountId: 'tng' })
  })

  it('reads a blank as the same answer as nothing', () => {
    const edited = { ...opened, endDate: '' }

    expect(withNewestCopy(edited, opened, { ...opened, endDate: '2027-01-01' }).endDate).toBe('2027-01-01')
  })

  it('leaves the edit as it is without a copy to compare with', () => {
    expect(withNewestCopy(opened, undefined, { ...opened, amount: 1 })).toBe(opened)
    expect(withNewestCopy(opened, opened, undefined)).toBe(opened)
  })
})
