import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InvestmentActivity, InvestmentPortfolio } from '../../types'
import { AccountForm, ActivityForm, CashForm, InstrumentForm } from './InvestmentForms'

const recorded = vi.hoisted(() => ({ activity: vi.fn(), cash: vi.fn() }))
vi.mock('../../lib/api', async importOriginal => ({
  ...await importOriginal<typeof import('../../lib/api')>(),
  fetchInvestmentActivity: recorded.activity,
  fetchInvestmentCashFlows: recorded.cash,
}))
beforeEach(() => {
  recorded.activity.mockReset().mockResolvedValue({ items: [] })
  recorded.cash.mockReset().mockResolvedValue({ items: [] })
})

const portfolio = (appCurrency?: string): InvestmentPortfolio => ({
  appCurrency: appCurrency as string,
  summary: { growthLedgerBalance: 0 },
  accounts: [{ id: 'account', name: 'Broker', baseCurrency: 'GBP', isArchived: false, createdAt: '', updatedAt: '' }],
  instruments: [{ id: 'instrument', symbol: 'FUND', name: 'Fund', type: 'ETF', currency: 'EUR', isCustom: false, isArchived: false }],
  holdings: [{
    accountId: 'account', accountName: 'Broker', instrumentId: 'instrument', symbol: 'FUND', name: 'Fund',
    type: 'ETF', currency: 'EUR', units: 4, averageCostNative: 100, fxIncomplete: false,
  }],
  activity: [],
  chart: [],
  cashBalances: [{ accountId: 'account', accountName: 'Broker', currency: 'EUR', amount: 500 }],
  cashFlows: [],
  insights: [],
  warnings: [],
  marketDataConfigured: false,
  allocation: {
    status: 'NotStarted', appCurrency: appCurrency as string,
    plan: { usEquityTarget: 66, internationalExUsTarget: 10, bondsTarget: 24, watchDrift: 3, alertDrift: 5 },
    assignments: [], sleeves: [], recommendations: [], incompleteReasons: [],
    freshness: { isStale: false, hasMissingData: false, maxAgeMinutes: 60, staleInputs: [] },
    availableCash: 0,
  },
} as unknown as InvestmentPortfolio)

const noop = () => undefined
const inputFor = (label: string) => screen.getByText(label).parentElement!.querySelector('input') as HTMLInputElement
const chooseOption = (selectLabel: string, optionLabel: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: selectLabel }))
  fireEvent.click(screen.getByRole('option', { name: optionLabel }))
}

describe('investment forms', () => {
  it('requires an explicitly selected account currency instead of accepting an empty fallback', () => {
    const onSave = vi.fn().mockResolvedValue(true)
    render(<AccountForm busy={false} onCancel={noop} onSave={onSave} />)

    fireEvent.change(screen.getByLabelText(/Account name/), { target: { value: 'Broker' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add account' }))

    expect(screen.getByText('Choose a base currency.')).toBeTruthy()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('uses the selected instrument currency when the cached app currency is incomplete', () => {
    render(
      <ActivityForm
        portfolio={portfolio(undefined)}
        initial={null}
        pendingActivities={[]}
        busy={false}
        onCancel={noop}
        onSave={vi.fn().mockResolvedValue(true)}
        onNeedAccount={noop}
        onNeedInstrument={noop}
      />,
    )

    expect(screen.getByLabelText('Unit price (EUR)')).toBeTruthy()
    expect(screen.getByLabelText('Gross amount (EUR)')).toBeTruthy()
    expect(inputFor('Units').type).toBe('number')
    expect(inputFor('Unit price (EUR)').type).toBe('text')
    expect(inputFor('Gross amount (EUR)').type).toBe('text')
    expect(inputFor('Fees (EUR)').type).toBe('text')
    expect(inputFor('Taxes (EUR)').type).toBe('text')
  })

  it('uses the account currency for cash entry when the app currency is unavailable', () => {
    render(
      <CashForm
        portfolio={portfolio(undefined)}
        busy={false}
        onCancel={noop}
        onSave={vi.fn().mockResolvedValue(true)}
        onNeedAccount={noop}
      />,
    )

    expect(inputFor('Amount (GBP)').type).toBe('text')
    expect(screen.getByRole('button', { name: /Currency/ }).textContent).toContain('GBP')
  })

  it('prefills scanned fees and taxes on the first activity review render', () => {
    render(
      <ActivityForm
        portfolio={portfolio('USD')}
        initial={null}
        pendingActivities={[]}
        busy={false}
        onCancel={noop}
        onSave={vi.fn().mockResolvedValue(true)}
        onNeedAccount={noop}
        onNeedInstrument={noop}
        scanDraft={{
          jobId: 'trade-with-costs',
          result: {
            type: 'Buy',
            accountId: 'account',
            instrumentId: 'instrument',
            tradeDate: '2026-01-01',
            units: 2,
            unitPrice: 100,
            cashAmount: 200,
            fees: 1.25,
            taxes: 0.75,
            currency: 'EUR',
            confidence: 0.9,
          },
        }}
      />,
    )

    expect(inputFor('Fees (EUR)').value).toBe('1.25')
    expect(inputFor('Taxes (EUR)').value).toBe('0.75')
  })

  // Units and unit price belong to Buy/Sell only. A scanned dividend that also reported a
  // holding size must not save numbers into fields this activity type never shows.
  it('does not save units or unit price a scanned dividend hides', () => {
    const onSave = vi.fn().mockResolvedValue(true)
    render(
      <ActivityForm
        portfolio={portfolio('USD')}
        initial={null}
        pendingActivities={[]}
        busy={false}
        onCancel={noop}
        onSave={onSave}
        onNeedAccount={noop}
        onNeedInstrument={noop}
        scanDraft={{
          jobId: 'dividend-with-units',
          result: {
            type: 'Dividend',
            accountId: 'account',
            instrumentId: 'instrument',
            tradeDate: '2026-01-01',
            units: 40,
            unitPrice: 2,
            cashAmount: 80,
            fees: null,
            taxes: null,
            currency: 'EUR',
            confidence: 0.9,
          },
        }}
      />,
    )

    expect(screen.queryByLabelText('Units')).toBeNull()
    expect(screen.queryByLabelText('Unit price (EUR)')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Save activity' }))
    expect(onSave).toHaveBeenCalledOnce()
    expect(onSave.mock.calls[0][0]).toMatchObject({ type: 'Dividend', cashAmount: 80 })
    expect(onSave.mock.calls[0][0].units).toBeUndefined()
    expect(onSave.mock.calls[0][0].unitPrice).toBeUndefined()
  })

  // Switching activity type is the only way to reach a field set from another type. Values
  // left behind in the hidden inputs would be saved without ever having been visible.
  it('drops units and unit price when the activity type stops showing them', () => {
    const onSave = vi.fn().mockResolvedValue(true)
    render(
      <ActivityForm
        portfolio={portfolio('USD')}
        initial={null}
        pendingActivities={[]}
        busy={false}
        onCancel={noop}
        onSave={onSave}
        onNeedAccount={noop}
        onNeedInstrument={noop}
      />,
    )

    fireEvent.change(screen.getByLabelText('Units'), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText('Unit price (EUR)'), { target: { value: '10.00' } })
    chooseOption('Activity type', 'Dividend')
    fireEvent.change(inputFor('Gross dividend (EUR)'), { target: { value: '12.00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save activity' }))

    expect(onSave).toHaveBeenCalledOnce()
    expect(onSave.mock.calls[0][0].units).toBeUndefined()
    expect(onSave.mock.calls[0][0].unitPrice).toBeUndefined()
  })

  it('records a stock split as its ratio alone and explains it before saving', () => {
    const onSave = vi.fn().mockResolvedValue(true)
    render(
      <ActivityForm
        portfolio={portfolio('USD')}
        initial={null}
        pendingActivities={[]}
        busy={false}
        onCancel={noop}
        onSave={onSave}
        onNeedAccount={noop}
        onNeedInstrument={noop}
      />,
    )

    fireEvent.change(screen.getByLabelText('Units'), { target: { value: '3' } })
    chooseOption('Activity type', 'Split')
    // A split moves no money: no units, price, amount, fees, or taxes to fill in.
    expect(screen.queryByLabelText('Units')).toBeNull()
    expect(screen.queryByText(/Gross amount/)).toBeNull()
    expect(screen.queryByText(/^Fees/)).toBeNull()
    expect(screen.getByText('Split date')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Save activity' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByText('Enter how many units became how many.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText(/Units before/), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText(/Units after/), { target: { value: '4' } })
    expect(screen.getByText('4-for-1 split.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save activity' }))

    expect(onSave).toHaveBeenCalledOnce()
    expect(onSave.mock.calls[0][0]).toMatchObject({ type: 'Split', splitFrom: 1, splitTo: 4, fees: 0, taxes: 0 })
    expect(onSave.mock.calls[0][0].units).toBeUndefined()
    expect(onSave.mock.calls[0][0].cashAmount).toBeUndefined()
  })

  // The conversion legs are the Conversion type's own fields. A scanned deposit must not
  // pre-load them, or switching to Conversion later offers a rate nobody read off anything.
  it('leaves the conversion legs alone for a scanned deposit', () => {
    render(
      <CashForm
        portfolio={portfolio('USD')}
        busy={false}
        onCancel={noop}
        onSave={vi.fn().mockResolvedValue(true)}
        onNeedAccount={noop}
        scanDraft={{
          jobId: 'deposit-with-legs',
          result: {
            type: 'Deposit',
            accountId: 'account',
            instrumentId: null,
            tradeDate: '2026-01-01',
            units: null,
            unitPrice: null,
            cashAmount: 250,
            fees: null,
            taxes: null,
            currency: 'GBP',
            toCurrency: 'JPY',
            toAmount: 48000,
            confidence: 0.9,
          },
        }}
      />,
    )

    chooseOption('Cash movement type', 'Convert currency')
    expect(inputFor('To amount').value).toBe('')
    expect(screen.getByRole('button', { name: /To currency/ }).textContent).not.toContain('JPY')
  })

  it('allows an investment execution to temporarily overdraw broker cash', () => {
    const onSave = vi.fn().mockResolvedValue(true)
    render(
      <ActivityForm
        portfolio={portfolio('USD')}
        initial={null}
        pendingActivities={[{
          id: 'edited', accountId: 'account', instrumentId: 'instrument', type: 'Buy', tradeDate: '2026-01-01',
          units: 1, unitPrice: 400, cashAmount: 400, fees: 0, taxes: 0, createdAt: '', isPendingSync: true,
          pendingOriginal: {
            id: 'edited', accountId: 'account', instrumentId: 'instrument', type: 'Buy', tradeDate: '2025-01-01',
            units: 3, unitPrice: 333.33, cashAmount: 1000, fees: 0, taxes: 0, createdAt: '',
          },
        }]}
        busy={false}
        onCancel={noop}
        onSave={onSave}
        onNeedAccount={noop}
        onNeedInstrument={noop}
      />,
    )
    fireEvent.change(screen.getByLabelText('Units'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Unit price (EUR)'), { target: { value: '1101.00' } })
    fireEvent.change(screen.getByLabelText('Gross amount (EUR)'), { target: { value: '1101.00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save activity' }))

    expect(document.body.textContent).not.toMatch(/Only .* available in Broker/)
    expect(onSave).toHaveBeenCalledOnce()
  })

  it('stops scanning spinner and shows redirect message when scan on CashForm is a trade', () => {
    render(
      <CashForm
        portfolio={portfolio('USD')}
        busy={false}
        onCancel={noop}
        onSave={vi.fn().mockResolvedValue(true)}
        onNeedAccount={noop}
        scanDraft={{
          jobId: 'trade-scan',
          result: {
            type: 'Buy',
            accountId: 'account',
            instrumentId: 'instrument',
            tradeDate: '2026-01-01',
            units: 10,
            unitPrice: 100,
            cashAmount: 1000,
            fees: 0,
            taxes: 0,
            confidence: 0.9,
          },
        }}
      />,
    )

    expect(screen.getByText('This looks like a trade, not a cash movement — record it under Activity')).toBeTruthy()
  })

  it('stops scanning spinner and shows redirect message when scan on ActivityForm is a cash flow', () => {
    render(
      <ActivityForm
        portfolio={portfolio('USD')}
        initial={null}
        pendingActivities={[]}
        busy={false}
        onCancel={noop}
        onSave={vi.fn().mockResolvedValue(true)}
        onNeedAccount={noop}
        onNeedInstrument={noop}
        scanDraft={{
          jobId: 'cash-scan',
          result: {
            type: 'Deposit' as any,
            accountId: 'account',
            instrumentId: null,
            tradeDate: '2026-01-01',
            units: null,
            unitPrice: null,
            cashAmount: 500,
            fees: null,
            taxes: null,
            currency: 'USD',
            confidence: 0.9,
          },
        }}
      />,
    )

    expect(screen.getByText('This looks like a cash movement, not a trade — record it under Cash')).toBeTruthy()
  })

  it('rejects same-currency conversion in CashForm', () => {
    const onSave = vi.fn().mockResolvedValue(true)
    render(
      <CashForm
        portfolio={portfolio('USD')}
        busy={false}
        onCancel={noop}
        onSave={onSave}
        onNeedAccount={noop}
        initial={{
          id: 'cf-1',
          accountId: 'account',
          type: 'Conversion',
          currency: 'USD',
          amount: 100,
          toCurrency: 'USD',
          toAmount: 100,
          date: '2026-01-01',
          createdAt: '',
        }}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(screen.getByText('Choose a different currency to receive.')).toBeTruthy()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('restores the 0.00 default in fees and taxes on blur when left empty', () => {
    render(
      <ActivityForm
        portfolio={portfolio('USD')}
        initial={null}
        pendingActivities={[]}
        busy={false}
        onCancel={noop}
        onSave={vi.fn().mockResolvedValue(true)}
        onNeedAccount={noop}
        onNeedInstrument={noop}
      />,
    )
    for (const label of ['Fees (EUR)', 'Taxes (EUR)']) {
      const input = inputFor(label)
      expect(input.value).toBe('0.00')
      fireEvent.change(input, { target: { value: '' } })
      fireEvent.blur(input)
      expect(input.value).toBe('0.00')
      fireEvent.change(input, { target: { value: '12.50' } })
      expect(input.value).toBe('12.50')
      fireEvent.change(input, { target: { value: '' } })
      fireEvent.blur(input)
      expect(input.value).toBe('0.00')
    }
  })

  it('uses direct decimal entry consistently across ActivityForm and CashForm currency inputs', () => {
    render(
      <ActivityForm
        portfolio={portfolio('USD')}
        initial={null}
        pendingActivities={[]}
        busy={false}
        onCancel={noop}
        onSave={vi.fn().mockResolvedValue(true)}
        onNeedAccount={noop}
        onNeedInstrument={noop}
      />,
    )
    const unitPriceInput = screen.getByLabelText('Unit price (EUR)') as HTMLInputElement
    fireEvent.change(unitPriceInput, { target: { value: '5' } })
    expect(unitPriceInput.value).toBe('5')
    fireEvent.change(unitPriceInput, { target: { value: '5.25' } })
    expect(unitPriceInput.value).toBe('5.25')

    const cashForm = render(
      <CashForm
        portfolio={portfolio('USD')}
        busy={false}
        onCancel={noop}
        onSave={vi.fn().mockResolvedValue(true)}
        onNeedAccount={noop}
      />,
    )
    const amountInput = cashForm.container.querySelector('input[type="text"]') as HTMLInputElement
    fireEvent.change(amountInput, { target: { value: '2' } })
    expect(amountInput.value).toBe('2')
    fireEvent.change(amountInput, { target: { value: '250.75' } })
    expect(amountInput.value).toBe('250.75')
  })

  it('makes the worked out trade field uneditable until one field is cleared', () => {
    render(
      <ActivityForm
        portfolio={portfolio(undefined)}
        initial={null}
        pendingActivities={[]}
        busy={false}
        onCancel={noop}
        onSave={vi.fn().mockResolvedValue(true)}
        onNeedAccount={noop}
        onNeedInstrument={noop}
      />,
    )
    const units = screen.getByLabelText('Units') as HTMLInputElement
    const price = screen.getByLabelText('Unit price (EUR)') as HTMLInputElement
    const gross = screen.getByLabelText('Gross amount (EUR)') as HTMLInputElement

    expect(units.readOnly).toBe(false)
    expect(price.readOnly).toBe(false)
    expect(gross.readOnly).toBe(false)

    // Filling units and price works out gross and marks gross uneditable
    fireEvent.change(units, { target: { value: '10' } })
    fireEvent.change(price, { target: { value: '5.00' } })
    expect(gross.value).toBe('50.00')
    expect(gross.readOnly).toBe(true)
    expect(units.readOnly).toBe(false)
    expect(price.readOnly).toBe(false)

    // Clearing units clears gross and restores editability to all fields
    fireEvent.change(units, { target: { value: '' } })
    expect(gross.value).toBe('')
    expect(gross.readOnly).toBe(false)
    expect(price.value).toBe('5.00')

    // Filling gross now works out units and marks units uneditable
    fireEvent.change(gross, { target: { value: '100.00' } })
    expect(units.value).toBe('20')
    expect(units.readOnly).toBe(true)
    expect(price.readOnly).toBe(false)
    expect(gross.readOnly).toBe(false)
  })
})

describe('the figures of a trade', () => {
  const open = (initial: Partial<InvestmentActivity> | null = null) => {
    const onSave = vi.fn().mockResolvedValue(true)
    render(<ActivityForm portfolio={portfolio('MYR')} initial={initial as InvestmentActivity | null} pendingActivities={[]} busy={false}
      onCancel={noop} onSave={onSave} onNeedAccount={noop} onNeedInstrument={noop} />)
    return { onSave, save: () => fireEvent.click(screen.getByRole('button', { name: 'Save activity' })) }
  }

  it('saves the price per unit that was typed, not one rounded to the cent', () => {
    const { onSave, save } = open()
    fireEvent.change(inputFor('Units'), { target: { value: '1000' } })
    const price = inputFor('Unit price (EUR)')
    fireEvent.focus(price)
    fireEvent.change(price, { target: { value: '0.485' } })
    fireEvent.blur(price)
    expect([price.value, inputFor('Gross amount (EUR)').value]).toEqual(['0.485', '485.00'])
    save()
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ units: 1000, unitPrice: 0.485, cashAmount: 485 }))
  })

  it('leaves the figures of a saved trade as they are when only its fee is corrected', () => {
    const { onSave, save } = open({
      id: 'a', accountId: 'account', instrumentId: 'instrument', type: 'Buy', tradeDate: '2026-08-01',
      units: 3.3333, unitPrice: 12.3456, cashAmount: 41.15158848, fees: 0.125, taxes: 0,
    })
    for (const label of ['Unit price (EUR)', 'Gross amount (EUR)', 'Taxes (EUR)']) {
      fireEvent.focus(inputFor(label))
      fireEvent.blur(inputFor(label))
    }
    // Save is tapped with the sum still in the field, as a phone leaves it.
    fireEvent.change(inputFor('Fees (EUR)'), { target: { value: '1+0.5' } })
    save()
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ units: 3.3333, unitPrice: 12.3456, cashAmount: 41.15158848, fees: 1.5, taxes: 0 }))
  })
})

describe('reviewing a scan', () => {
  const twoOfEach = () => {
    const value = portfolio('USD')
    value.accounts = [...value.accounts, { ...value.accounts[0], id: 'second', name: 'IBKR' }]
    value.instruments = [...value.instruments, { ...value.instruments[0], id: 'other', symbol: 'VOO', name: 'Vanguard S&P 500', currency: 'USD' }]
    return value
  }
  const trade = {
    type: 'Buy' as const, accountId: 'account', instrumentId: null, tradeDate: '2026-08-20', units: 15.2731, unitPrice: 65.47, cashAmount: 999.95,
    fees: 1, taxes: 0, currency: 'USD', symbol: 'VT', instrumentName: 'Vanguard Total World', confidence: 0.9,
  }
  const renderActivity = (result: object = {}, props: object = {}) => {
    const onSave = vi.fn().mockResolvedValue(true)
    const onNeedInstrument = vi.fn()
    render(<ActivityForm portfolio={twoOfEach()} initial={null} pendingActivities={[]} busy={false} onCancel={noop} onSave={onSave}
      onNeedAccount={noop} onNeedInstrument={onNeedInstrument} scanDraft={{ jobId: 'scan', result: { ...trade, ...result } }} {...props} />)
    return { onSave, onNeedInstrument }
  }

  it('asks which investment an unknown fund is instead of filing it under the first one', () => {
    const { onSave, onNeedInstrument } = renderActivity()
    expect(screen.getByRole('combobox', { name: 'Investment' }).textContent).toContain('Choose an investment')
    expect(screen.queryByText(/undefined/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Save activity' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByText('Choose the investment.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Add VT' }))
    expect(onNeedInstrument).toHaveBeenCalledWith({ symbol: 'VT', name: 'Vanguard Total World', currency: 'USD' }, expect.objectContaining({ units: '15.2731', cashAmount: '999.95' }))

    chooseOption('Investment', 'VOO · Vanguard S&P 500')
    expect(screen.queryByRole('button', { name: 'Add VT' })).toBeNull()
    expect(screen.getByText('Compare it with your record, then save.')).toBeTruthy()
  })

  it('saves a broker price printed to the cent as the price actually paid', () => {
    const { onSave } = renderActivity({ instrumentId: 'other' })
    fireEvent.click(screen.getByRole('button', { name: 'Save activity' }))
    const saved = onSave.mock.calls[0][0]
    expect(saved.cashAmount).toBe(999.95)
    expect(Math.abs(saved.units * saved.unitPrice - saved.cashAmount)).toBeLessThan(0.000001)
  })

  it('chooses the investment just added when the form reopens on the same scan', () => {
    renderActivity({}, { resume: {
      type: 'Buy', accountId: 'second', instrumentId: 'other', tradeDate: '2026-08-19', units: '7', unitPrice: '', cashAmount: '70.00', fees: '3.00', taxes: '0.00', workedOut: null,
    } })
    expect(screen.getByRole('combobox', { name: 'Investment' }).textContent).toContain('VOO')
    // What was typed before leaving to add it wins over the scan it started from.
    expect(screen.getByRole('combobox', { name: 'Account' }).textContent).toContain('IBKR')
    expect((screen.getByRole('spinbutton', { name: 'Units' }) as HTMLInputElement).value).toBe('7')
    expect((screen.getByLabelText(/^Fees/) as HTMLInputElement).value).toBe('3.00')
  })

  it('says when the same activity is already recorded', async () => {
    recorded.activity.mockResolvedValue({ items: [{
      id: 'saved', accountId: 'account', instrumentId: 'other', type: 'Buy', tradeDate: '2026-08-20', units: 15.2731, cashAmount: 999.95, fees: 0, taxes: 0, createdAt: '',
    }] })
    renderActivity({ instrumentId: 'other' })
    expect(await screen.findByText(/already recorded for this date/)).toBeTruthy()
    expect(recorded.activity).toHaveBeenCalledWith(expect.objectContaining({ from: '2026-08-20', to: '2026-08-20', type: 'Buy' }), expect.anything())
  })

  it('asks which account a cash movement belongs to when the image does not match one', () => {
    const onSave = vi.fn().mockResolvedValue(true)
    render(<CashForm portfolio={twoOfEach()} busy={false} onCancel={noop} onSave={onSave} onNeedAccount={noop}
      scanDraft={{ jobId: 'cash', result: { ...trade, type: 'Deposit', accountId: null, accountName: 'Moomoo', currency: 'MYR', cashAmount: 500 } }} />)
    expect(screen.getByText(/“Moomoo” does not match one of your accounts/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Record deposit' }))
    expect(screen.getByText('Choose the account.')).toBeTruthy()

    // The currency was read off the image, so choosing the account must not swap in its own.
    chooseOption('Account', 'IBKR')
    fireEvent.click(screen.getByRole('button', { name: 'Record deposit' }))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'second', currency: 'MYR', amount: 500 }))
  })

  it('starts a manual entry from what the image prints', () => {
    render(<InstrumentForm busy={false} offline suggestion={{ symbol: 'VT', name: 'Vanguard Total World', currency: 'USD' }} onCancel={noop} onSave={vi.fn()} />)
    expect((screen.getByRole('textbox', { name: /Symbol or company/ }) as HTMLInputElement).value).toBe('Vanguard Total World')
    fireEvent.click(screen.getByRole('button', { name: 'Add it manually' }))
    expect((screen.getByRole('textbox', { name: /^Symbol/ }) as HTMLInputElement).value).toBe('VT')
  })
})

describe('adding an investment without market search', () => {
  it('saves a manual investment when search is offline or unconfigured', async () => {
    // A new user with no market-data provider (or no connection) had no way to add any investment:
    // Save stayed disabled until a search result was picked, though the server accepts isCustom.
    localStorage.setItem('financial-app:currency-catalog:v1', JSON.stringify([
      { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM' },
      { code: 'USD', name: 'US Dollar', symbol: '$' },
    ]))
    const onSave = vi.fn().mockResolvedValue(true)
    render(<InstrumentForm busy={false} offline existingInstruments={[]} onCancel={noop} onSave={onSave} />)

    fireEvent.click(screen.getByRole('button', { name: 'Add it manually' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save investment' }))
    expect(screen.getByText('Symbol is required.')).toBeTruthy()
    expect(onSave).not.toHaveBeenCalled()

    fireEvent.change(inputFor('Symbol'), { target: { value: 'asnb' } })
    fireEvent.change(inputFor('Name'), { target: { value: 'ASNB Amanah Saham' } })
    chooseOption('Investment type', 'Mutual fund')
    fireEvent.click(screen.getByRole('button', { name: /^Currency/ }))
    fireEvent.click(screen.getByRole('option', { name: /MYR/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Save investment' }))

    expect(onSave).toHaveBeenCalledWith({
      symbol: 'ASNB', name: 'ASNB Amanah Saham', type: 'MutualFund', currency: 'MYR', isCustom: true,
    })
  })

  it('refuses a manual symbol that is already saved', () => {
    render(<InstrumentForm busy={false} offline={false} existingInstruments={[{ symbol: 'ASNB' }]} onCancel={noop} onSave={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: 'Add it manually' }))
    fireEvent.change(inputFor('Symbol'), { target: { value: 'asnb' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save investment' }))

    expect(screen.getByText('An investment with this symbol is already saved.')).toBeTruthy()
  })
})
