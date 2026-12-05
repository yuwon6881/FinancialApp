import { MAX_MONEY_AMOUNT } from './moneyLimits'

export function validPayment(raw: string) {
  return /^\d+(?:\.\d{0,2})?$/.test(raw) && Number(raw) > 0 && Number(raw) <= MAX_MONEY_AMOUNT
}
