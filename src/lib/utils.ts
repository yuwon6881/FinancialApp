import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"
import { formatAmountParts } from "./amountFormat"

/**
 * The semantic scales in `src/index.css` are invisible to a stock tailwind-merge, and it does not
 * fail safe. `text-eyebrow` looks like a `text-*` colour to it, so `cn('text-eyebrow', 'text-muted-foreground')`
 * resolved the two as one conflict and **deleted the role**, silently dropping the size and weight
 * from any label whose colour arrived in a different argument. `rounded-control` and `rounded-panel`
 * had the mirror-image problem: unrecognised, so neither could override the other and stylesheet
 * order decided which radius a composed surface got.
 *
 * Declaring the scales fixes both — a role now conflicts only with another size or another radius,
 * exactly as a built-in would.
 */
const twMerge = extendTailwindMerge({
    extend: {
        classGroups: {
            'font-size': [{
                text: ['micro', 'eyebrow', 'caption', 'label', 'body', 'callout', 'subsection', 'section', 'title', 'display', 'hero', 'jumbo'],
            }],
            rounded: [{ rounded: ['control', 'panel', 'overlay', 'sheet'] }],
        },
    },
})

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs))
}

export const SENSITIVE_AMOUNT_MASK = '......'

/**
 * Capitalize the first letter of each whitespace-separated word, leaving the
 * remaining characters untouched so existing casing/acronyms (e.g. "HDMI") are
 * preserved. Used to tidy free-text names/descriptions from the AI assistant's
 * add actions, e.g. "nasi lemak" → "Nasi Lemak", "bills" → "Bills".
 */
export const capitalizeWords = (value: string): string =>
  value.replace(/(^|\s)(\p{L})/gu, (_match, boundary, letter) => boundary + letter.toUpperCase())

export const formatCurrencyVal = (val: number, currencyCode: string = 'USD') => {
  const code = currencyCode.toUpperCase()
  const isoCode = code === 'RM' ? 'MYR' : code
  
  let locale = 'en-US'
  if (isoCode === 'MYR') locale = 'en-MY'
  else if (isoCode === 'CNY') locale = 'zh-CN'
  else if (isoCode === 'EUR') locale = 'en-IE'
  else if (isoCode === 'GBP') locale = 'en-GB'
  else if (isoCode === 'SGD') locale = 'en-SG'
  
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: isoCode
    }).format(val)
  } catch {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD'
    }).format(val)
  }
}

export const maskCurrencyInput = (rawVal: string, currentValue: string): string => {
  if (!rawVal) return ''

  // Replace standard operators with nice symbols, and allow them in the regex
  let val = rawVal.replace(/\*/g, '×').replace(/\//g, '÷')
  val = val.replace(/[^0-9+\-×÷.]/g, '')

  // Split by operators, capturing them so they are preserved in the array
  const tokens = val.split(/([+\-×÷])/)
  const currentTokens = currentValue ? currentValue.split(/([+\-×÷])/) : []

  const followsMultiplierOrDivisor = (index: number) => {
    const operator = tokens[index - 1]
    if (operator === '×' || operator === '÷') return true

    // Keep a unary sign attached to the scalar operand: `12÷-2` should divide
    // by negative two, not by negative two cents.
    return (operator === '+' || operator === '-')
      && tokens[index - 2] === ''
      && (tokens[index - 3] === '×' || tokens[index - 3] === '÷')
  }

  const formattedTokens = tokens.map((token, index) => {
    // If the token is an operator, keep it as is
    if (/[+\-×÷]/.test(token)) return token
    if (!token) return ''

    // Apply ATM formatting to this specific number token
    const digits = token.replace(/\D/g, '')

    // Multiplication and division operands are counts or factors more often
    // than money, so enter whole numbers by default. A typed decimal point is
    // explicit and switches just that operand to normal decimal entry.
    if (followsMultiplierOrDivisor(index)) {
      const decimalIndex = token.indexOf('.')
      if (decimalIndex >= 0) {
        const wholeDigits = token.slice(0, decimalIndex).replace(/\D/g, '')
        const fractionDigits = token.slice(decimalIndex + 1).replace(/\D/g, '')
        const whole = wholeDigits ? String(parseInt(wholeDigits, 10)) : '0'
        return `${whole}.${fractionDigits}`
      }
      if (!digits) return ''
      return String(parseInt(digits, 10))
    }

    if (!digits) return ''

    const parsed = parseInt(digits, 10)
    if (parsed === 0) {
      const prevToken = currentTokens[index] || ''
      if ((prevToken === '0.00' || prevToken === '0') && token.length < prevToken.length) {
        return ''
      }
      return '0.00'
    }

    return (parsed / 100).toFixed(2)
  })

  return formattedTokens.join('')
}



/** For an optional amount whose absence means zero (fees, taxes): the field can never be blank. */
export const maskCurrencyInputWithZeroFloor = (rawVal: string, currentValue: string): string =>
  maskCurrencyInput(rawVal, currentValue) || '0.00'

export const getCurrencySymbol =(currencyCode: string = 'USD') => {
  const code = currencyCode.toUpperCase()
  if (code === 'RM' || code === 'MYR') return 'RM'
  // Read next to "$" amounts from the investments pages, so it keeps its country letter.
  if (code === 'SGD') return 'S$'
  // The marker the amounts themselves are written with, for every other currency.
  return formatAmountParts(0, code).currency
}

// Maps a raw ledgerCategory value (which may carry an encoded split/transfer
// spec, e.g. "IncomeSplit:50,25,15,10" or "Transfer:Growth-Stability") to the
// label a user should see.
export const displayLedgerCategory = (cat: string) => {
  const lower = cat.toLowerCase()
  if (lower === 'accountmove') return 'Between accounts'
  if (lower.startsWith('incomesplit:')) return 'Income'
  if (lower.startsWith('transfer:income->')) return cat.slice(17)
  if (lower.startsWith('transfer:')) return 'Transfer'
  return cat
}
