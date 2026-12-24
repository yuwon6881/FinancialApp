import { afterAll, afterEach, beforeEach } from 'vitest'
import { server } from './server'
import { resetBackend } from './backend'

// Loaded only by the `integration` Vitest project so the ~390+ unit/component
// test files never pay MSW startup, handler registration, or per-test reset cost.
server.listen({ onUnhandledRequest: 'bypass' })

beforeEach(() => {
  resetBackend()
})

afterEach(() => {
  server.resetHandlers()
})

afterAll(() => {
  server.close()
})
