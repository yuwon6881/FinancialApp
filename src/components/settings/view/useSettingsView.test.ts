import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { DashboardData } from '../../../types'
import { useSettingsView } from './useSettingsView'

const saved = {
  targetStabilityFund: 15000, essentialsAlloc: 0.55, growthAlloc: 0.28, stabilityAlloc: 0.07, rewardsAlloc: 0.1,
  cycleDay: 28, currency: 'MYR', stabilityOverflowRedirect: 'Growth 100%', selectedMonth: 'Jun', selectedYear: 2026,
}
const open = () => {
  const onUpdateSettings = vi.fn()
  const { result, rerender } = renderHook(({ setting }) => useSettingsView({
    dashboardData: { setting } as unknown as DashboardData,
    categoriesList: [], darkMode: false, hideSensitive: false, onUpdateSettings, onAddCategory: vi.fn(), onDeleteCategory: vi.fn(), onToast: vi.fn(),
    loadCategoryUsage: false,
  }), { initialProps: { setting: saved } })
  const save = () => act(() => { result.current.handleSaveSettings({ preventDefault: () => {}, currentTarget: document.createElement('form') } as unknown as React.FormEvent<HTMLFormElement>) })
  return { result, rerender, save, onUpdateSettings }
}

describe('the budget settings form', () => {
  it('shows and saves each share without what the arithmetic adds', () => {
    const { result, save, onUpdateSettings } = open()
    expect([result.current.essentialsAllocInput, result.current.growthAllocInput, result.current.stabilityAllocInput]).toEqual(['55', '28', '7'])
    save()
    expect(onUpdateSettings).toHaveBeenCalledWith(expect.objectContaining({
      essentialsAlloc: 0.55, growthAlloc: 0.28, stabilityAlloc: 0.07, rewardsAlloc: 0.1,
    }))
  })

  it('keeps what is being edited when another setting changes on another device', () => {
    const { result, rerender, save, onUpdateSettings } = open()
    act(() => { result.current.setCycleDayInput('5') })
    act(() => { result.current.setTargetInput('20000') })
    rerender({ setting: { ...saved, currency: 'SGD' } })
    expect([result.current.cycleDayInput, result.current.targetInput, result.current.currencyInput]).toEqual(['5', '20000', 'SGD'])
    save()
    expect(onUpdateSettings).toHaveBeenCalledWith(expect.objectContaining({ cycleDay: 5, targetStabilityFund: 20000, currency: 'SGD' }))
  })
})
