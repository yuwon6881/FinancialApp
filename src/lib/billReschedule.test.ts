import { describe, expect, it } from 'vitest'
import type { RecurringPayment } from '../types'
import { applyOpsToList, enqueue } from './outbox'
import { dateAfterNext, dateLeftOnOldDay, rescheduleBill, toggledBillDates } from './billReschedule'

const bill = (overrides: Partial<RecurringPayment> = {}): RecurringPayment => ({
  id: 'rec-1', name: 'Internet', amount: -100, frequency: 'Monthly', category: 'Bills', ledgerCategory: 'Essentials',
  accountId: 'acc', nextDueDate: '2026-09-05', trackedFrom: '2026-07-25', dueDate: 5, startDate: '2025-08-05',
  active: true, paymentMode: 'Manual', ...overrides,
})

/** The form has one date for this: the bill's start, whose day is its due day. */
const moved = (start: string, of: RecurringPayment = bill()) => ({ ...of, startDate: start, dueDate: Number(start.slice(8)) })

const move = (of: RecurringPayment, start: string, today: string) => rescheduleBill(of, moved(start, of), today)

describe('rescheduleBill', () => {
  it.each([
    ['paid, then moved later in the month', bill(), '2026-08-20', '2026-08-10', '2026-09-20', '2026-09-01'],
    ['paid early, then moved later', bill(), '2026-08-20', '2026-08-03', '2026-09-20', '2026-09-01'],
    ['paid early, then moved earlier', bill(), '2026-08-04', '2026-08-03', '2026-09-04', '2026-09-01'],
    ['paid two months ahead', bill({ nextDueDate: '2026-10-05' }), '2026-08-20', '2026-08-03', '2026-10-20', '2026-10-01'],
    ['paid, then moved to an earlier day', bill(), '2026-08-02', '2026-08-10', '2026-09-02', '2026-09-01'],
    ['paid, then moved to another month', bill(), '2026-10-15', '2026-08-10', '2026-10-15', '2026-09-01'],
    ['not due yet', bill({ nextDueDate: '2026-08-05' }), '2026-08-20', '2026-08-03', '2026-08-20', '2026-08-04'],
    ['added after its day this month', bill({ trackedFrom: '2026-08-10' }), '2026-08-20', '2026-08-12', '2026-08-20', '2026-08-13'],
    ['starting later, then moved sooner', bill({ nextDueDate: '2026-10-05', startDate: '2026-10-05', trackedFrom: '2026-10-05' }),
      '2026-08-20', '2026-08-10', '2026-08-20', '2026-08-11'],
    ['paid in December', bill({ nextDueDate: '2027-01-05' }), '2026-12-20', '2026-12-10', '2027-01-20', '2027-01-01'],
    ['read from a server that does not say when it is tracked from', bill({ trackedFrom: undefined }),
      '2026-08-20', '2026-08-10', '2026-09-20', '2026-09-01'],
  ])('%s', (_name, of, start, today, nextDueDate, trackedFrom) => {
    expect(move(of, start, today)).toEqual({ nextDueDate, trackedFrom })
  })

  it('keeps the month answered through further changes', () => {
    let current = bill()
    for (const start of ['2026-08-20', '2026-08-25']) current = { ...moved(start, current), ...move(current, start, '2026-08-10') }
    expect(current).toMatchObject({ nextDueDate: '2026-09-25', trackedFrom: '2026-09-01' })

    expect(rescheduleBill(current, { ...current }, '2026-08-11')).toEqual({ nextDueDate: '2026-09-25', trackedFrom: '2026-09-01' })
  })

  it('leaves the date alone when only something else is edited', () => {
    const paidAhead = bill({ nextDueDate: '2026-10-05' })
    expect(rescheduleBill(paidAhead, paidAhead, '2026-08-10').nextDueDate).toBe('2026-10-05')
  })

  it('keeps a bill due today or part paid on its own date', () => {
    expect(move(bill({ nextDueDate: '2026-08-05' }), '2026-08-20', '2026-08-05'))
      .toEqual({ nextDueDate: '2026-08-05', trackedFrom: '2026-09-01' })
    expect(move(bill({ nextDueDate: '2026-08-05', nextPaidAmount: 40 }), '2026-08-20', '2026-08-03'))
      .toEqual({ nextDueDate: '2026-08-05', trackedFrom: '2026-09-01' })
  })

  it('counts a date that passed while the app had no connection', () => {
    expect(move(bill({ nextDueDate: '2026-08-05' }), '2026-08-20', '2026-08-10').nextDueDate).toBe('2026-09-20')
  })

  it('still asks for a month left open before one already paid', () => {
    // September was paid ahead, then the payment for August was deleted.
    const open = bill({ nextDueDate: '2026-08-05', trackedFrom: '2026-10-01', startDate: '2026-07-05' })
    expect(move(open, '2026-07-20', '2026-08-03')).toEqual({ nextDueDate: '2026-08-20', trackedFrom: '2026-10-01' })
    expect(dateAfterNext({ ...open, ...moved('2026-07-20', open), nextDueDate: '2026-08-20' })).toBe('2026-10-20')
  })

  describe('with this month still to come and a new day that has passed', () => {
    const owed = bill({ nextDueDate: '2026-08-20', startDate: '2025-08-20', dueDate: 20 })

    it.each(['2026-08-05', '2025-08-05', '2026-09-05'])('stays on its old day this month when it starts on %s', start => {
      expect(move(owed, start, '2026-08-10')).toEqual({ nextDueDate: '2026-08-20', trackedFrom: '2026-09-01' })
      const after = { ...moved(start, owed), nextDueDate: '2026-08-20', trackedFrom: '2026-09-01' }
      expect(dateAfterNext(after)).toBe('2026-09-05')
      // Through a rename, and until it is moved to a day still to come.
      expect(rescheduleBill(after, after, '2026-08-11')).toEqual({ nextDueDate: '2026-08-20', trackedFrom: '2026-09-01' })
      expect(move(after, '2026-08-25', '2026-08-11').nextDueDate).toBe('2026-08-25')
      expect(move(after, '2025-08-20', '2026-08-11').nextDueDate).toBe('2026-08-20')
    })

    it('is not asked for when the bill ends before it, or was only about to begin', () => {
      expect(rescheduleBill(owed, { ...moved('2025-08-05', owed), endDate: '2026-08-12' }, '2026-08-10').nextDueDate).toBeNull()
      expect(move(bill({ ...owed, startDate: '2026-08-20', trackedFrom: '2026-08-10' }), '2026-09-05', '2026-08-10').nextDueDate)
        .toBe('2026-09-05')
    })

    it('stays for a yearly bill unless its new day is later this year', () => {
      const yearly = bill({ ...owed, frequency: 'Annually' })
      expect(move(yearly, '2026-03-05', '2026-08-10').nextDueDate).toBe('2026-08-20')
      expect(move(yearly, '2026-10-05', '2026-08-10').nextDueDate).toBe('2026-10-05')
      expect(rescheduleBill(owed, { ...moved('2026-08-05', owed), frequency: 'Annually' }, '2026-08-10').nextDueDate).toBe('2026-08-20')
      expect(rescheduleBill(owed, { ...moved('2026-11-05', owed), frequency: 'Annually' }, '2026-08-10').nextDueDate).toBe('2026-11-05')
    })

    it('says so only when the date isn’t one of the new schedule', () => {
      expect(dateLeftOnOldDay(owed, moved('2026-08-05', owed), '2026-08-10')).toBe('2026-08-20')
      expect(dateLeftOnOldDay(owed, moved('2026-08-25', owed), '2026-08-10')).toBeNull()
      expect(dateLeftOnOldDay(owed, owed, '2026-08-10')).toBeNull()
      expect(dateLeftOnOldDay(bill({ ...owed, active: false }), moved('2026-08-05', owed), '2026-08-10')).toBeNull()
    })
  })

  it('asks for a yearly bill again only in another month', () => {
    const yearly = bill({ frequency: 'Annually', nextDueDate: '2027-08-05' })
    expect(move(yearly, '2026-08-20', '2026-08-10').nextDueDate).toBe('2027-08-20')
    expect(move(yearly, '2026-10-20', '2026-08-10').nextDueDate).toBe('2026-10-20')
  })

  it('starts a bill made yearly from its first date, and one made monthly after the month paid', () => {
    expect(rescheduleBill(bill(), { ...moved('2026-08-20'), frequency: 'Annually' }, '2026-08-10').nextDueDate).toBe('2026-08-20')
    const yearly = bill({ frequency: 'Annually', nextDueDate: '2027-08-05' })
    expect(rescheduleBill(yearly, { ...moved('2026-08-20', yearly), frequency: 'Monthly' }, '2026-08-10').nextDueDate)
      .toBe('2026-09-20')
  })

  it('never asks for a paused bill, nor past the end of one', () => {
    expect(move(bill({ active: false, nextDueDate: null }), '2026-08-20', '2026-08-10'))
      .toEqual({ nextDueDate: null, trackedFrom: '2026-08-11' })
    expect(move(bill({ endDate: '2026-09-10' }), '2026-08-20', '2026-08-10').nextDueDate).toBeNull()
  })
})

describe('toggledBillDates', () => {
  it('does not bring back a month already paid when a moved bill is paused and resumed', () => {
    const current = { ...moved('2026-08-20'), nextDueDate: '2026-09-20', trackedFrom: '2026-09-01' }
    const paused = { ...current, active: false, ...toggledBillDates(current, false, '2026-08-10') }
    expect(paused).toMatchObject({ nextDueDate: null, trackedFrom: '2026-09-01' })
    expect(toggledBillDates(paused, true, '2026-08-12')).toEqual({ nextDueDate: '2026-09-20', trackedFrom: '2026-09-01' })
  })

  it('counts the month as paid when the bill is paused after it, moved and resumed', () => {
    const paused = { ...bill(), active: false, ...toggledBillDates(bill(), false, '2026-08-10') }
    const elsewhere = { ...moved('2026-08-20', paused), ...move(paused, '2026-08-20', '2026-08-11') }
    expect(toggledBillDates(elsewhere, true, '2026-08-12').nextDueDate).toBe('2026-09-20')
  })

  it('asks from the day it is resumed when nothing was paid', () => {
    const paused = bill({ active: false, nextDueDate: null, trackedFrom: '2026-08-04' })
    expect(toggledBillDates(paused, true, '2026-08-05')).toEqual({ nextDueDate: '2026-08-05', trackedFrom: '2026-08-05' })
  })
})

describe('a moved bill waiting in the queue', () => {
  const onScreen = (queue: ReturnType<typeof enqueue>, saved: RecurringPayment[] = [bill()]) =>
    applyOpsToList(saved, queue, 'recurringPayment')[0]

  it('stays due next month while it is moved, paused and resumed with no connection', () => {
    let queue = enqueue([], 'recurringPayment', 'update', 'rec-1', { ...moved('2026-08-20'), ...move(bill(), '2026-08-20', '2026-08-10') })
    expect(onScreen(queue)).toMatchObject({ dueDate: 20, nextDueDate: '2026-09-20' })
    for (const active of [false, true]) {
      queue = enqueue(queue, 'recurringPayment', 'toggle', 'rec-1', { active, ...toggledBillDates(onScreen(queue), active, '2026-08-11') })
    }
    expect(onScreen(queue)).toMatchObject({ active: true, nextDueDate: '2026-09-20' })
  })

  it('is due on its new day this month when it was only just added', () => {
    const added = bill({ trackedFrom: '2026-08-10' })
    let queue = enqueue([], 'recurringPayment', 'add', 'rec-1', { ...added })
    queue = enqueue(queue, 'recurringPayment', 'toggle', 'rec-1', { active: false, ...toggledBillDates(added, false, '2026-08-10') })
    queue = enqueue(queue, 'recurringPayment', 'toggle', 'rec-1', { active: true, ...toggledBillDates(onScreen(queue, []), true, '2026-08-10') })
    expect(move(onScreen(queue, []), '2026-08-20', '2026-08-12').nextDueDate).toBe('2026-08-20')
  })
})
