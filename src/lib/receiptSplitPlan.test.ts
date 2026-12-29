import { describe, expect, it } from 'vitest'
import {
  clampPeople,
  convertedShare,
  evenShare,
  othersOwe,
  parseRate,
  selectedQuantity,
  shareLine,
  takeLine,
} from './receiptSplitPlan'

describe('selectedQuantity', () => {
  it('counts none, some or a shared part of a line', () => {
    expect(selectedQuantity({ kind: 'none' }, 3)).toBe(0)
    expect(selectedQuantity({ kind: 'mine', count: 2 }, 3)).toBe(2)
    expect(selectedQuantity({ kind: 'shared', people: 3 }, 1)).toBeCloseTo(1 / 3, 10)
    expect(selectedQuantity({ kind: 'shared', people: 2 }, 3)).toBe(1.5)
  })

  it('never takes more of a line than the receipt has', () => {
    expect(selectedQuantity({ kind: 'mine', count: 9 }, 3)).toBe(3)
    expect(selectedQuantity({ kind: 'mine', count: -1 }, 3)).toBe(0)
  })

  it('starts a taken line at one and a shared line between two', () => {
    expect(takeLine()).toEqual({ kind: 'mine', count: 1 })
    expect(shareLine()).toEqual({ kind: 'shared', people: 2 })
    expect(shareLine(99)).toEqual({ kind: 'shared', people: 30 })
  })
})

describe('evenShare', () => {
  it('splits a bill that divides exactly', () => {
    expect(evenShare(120, 4)).toEqual({ each: 30, leftover: 0 })
  })

  it('reports the cents a bill leaves over', () => {
    expect(evenShare(100, 3)).toEqual({ each: 33.33, leftover: 0.01 })
    expect(evenShare(23.2, 3)).toEqual({ each: 7.73, leftover: 0.01 })
  })

  it('keeps the number of people sensible', () => {
    expect(clampPeople(1)).toBe(2)
    expect(clampPeople(Number.NaN)).toBe(2)
    expect(evenShare(10, 1)).toEqual({ each: 5, leftover: 0 })
  })
})

describe('foreign receipts', () => {
  it('converts only with a usable rate', () => {
    expect(convertedShare(30, 3.32)).toBe(99.6)
    expect(convertedShare(30, null)).toBeNull()
    expect(convertedShare(30, 0)).toBeNull()
  })

  it('reads a rate as it is typed', () => {
    expect(parseRate('3.')).toBe(3)
    expect(parseRate('0.0312')).toBe(0.0312)
    expect(parseRate('')).toBeNull()
    expect(parseRate('.')).toBeNull()
    expect(parseRate('0')).toBeNull()
    expect(parseRate('1,5')).toBeNull()
  })
})

describe('othersOwe', () => {
  it('is the rest of the bill, never below zero', () => {
    expect(othersOwe(120, 30)).toBe(90)
    expect(othersOwe(23.2, 7.73)).toBe(15.47)
    expect(othersOwe(10, 12)).toBe(0)
  })
})
