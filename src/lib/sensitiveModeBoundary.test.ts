import { describe, expect, it, vi } from 'vitest'
import { DISPATCH } from './outboxDispatch'
import { createSensitiveMutationQueue, isSensitiveMutationAllowed } from './sensitiveModeBoundary'

describe('sensitiveModeBoundary', () => {
  describe('isSensitiveMutationAllowed', () => {
    it('fails closed while the server-backed preference is pending and opens only when resolved or unavailable with hideSensitive false', () => {
      expect(isSensitiveMutationAllowed(false, 'pending')).toBe(false)
      expect(isSensitiveMutationAllowed(true, 'pending')).toBe(false)
      expect(isSensitiveMutationAllowed(true, 'resolved')).toBe(false)
      expect(isSensitiveMutationAllowed(false, 'resolved')).toBe(true)
      expect(isSensitiveMutationAllowed(true, 'unavailable')).toBe(false)
      expect(isSensitiveMutationAllowed(false, 'unavailable')).toBe(true)
    })
  })

  describe('createSensitiveMutationQueue', () => {
    it('keeps every outbox mutation entry point behind the execution-time guard', () => {
      const guardSensitive = vi.fn().mockReturnValue(false)
      const enqueue = vi.fn()
      const queue = createSensitiveMutationQueue(guardSensitive, enqueue)

      for (const key of Object.keys(DISPATCH)) {
        const [entity, type] = key.split(':')
        const allowed = queue(entity as never, type as never, 'sensitive-' + key)
        expect(allowed, 'must be refused while sensitive mode is active: ' + key).toBe(false)
      }

      expect(guardSensitive).toHaveBeenCalledTimes(Object.keys(DISPATCH).length)
      expect(enqueue).not.toHaveBeenCalled()
    })

    it('calls enqueue and returns true when guardSensitive returns true', () => {
      const guardSensitive = vi.fn().mockReturnValue(true)
      const enqueue = vi.fn()
      const queue = createSensitiveMutationQueue(guardSensitive, enqueue)

      const payload = { amount: 100 }
      const allowed = queue('transaction', 'add', 'tx-1', payload, false)
      expect(allowed).toBe(true)
      expect(guardSensitive).toHaveBeenCalled()
      expect(enqueue).toHaveBeenCalledWith('transaction', 'add', 'tx-1', payload, false)
    })
  })
})
