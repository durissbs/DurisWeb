import { afterEach, describe, expect, it, vi } from 'vitest'
import { pwaRuntimeCaching, retiredApiCacheNames } from '../../../config/pwaRuntimeCaching'
import { purgeRetiredApiCaches } from '../retiredApiCaches'

afterEach(() => vi.unstubAllGlobals())

const origin = 'https://playduris.com'
const sessionDependentGets = [
  '/api/forum/notifications?page=1&limit=20',
  '/api/forum/notifications/unread-count',
  '/api/forum/subscriptions',
  '/api/forum/categories',
  '/api/forum/categories/7',
  '/api/forum/threads/42',
  '/api/forum/activity/latest',
  '/api/forum/users/Bob/profile',
]

function cachingRulesFor(path: string) {
  const url = new URL(path, origin)
  return pwaRuntimeCaching.filter(
    (rule) =>
      rule.urlPattern instanceof RegExp &&
      rule.urlPattern.test(url.href) &&
      rule.handler !== 'NetworkOnly',
  )
}

describe('service-worker runtime caching', () => {
  it.each(sessionDependentGets)('never caches the session-dependent response %s', (path) => {
    expect(cachingRulesFor(path)).toEqual([])
  })

  it('no longer writes to a retired API cache', () => {
    const cacheNames = pwaRuntimeCaching.map((rule) => rule.options?.cacheName)
    for (const retired of retiredApiCacheNames) expect(cacheNames).not.toContain(retired)
  })
})

describe('purgeRetiredApiCaches', () => {
  it('deletes every retired API cache', async () => {
    const remove = vi.fn(async (_name: string) => true)
    vi.stubGlobal('caches', { delete: remove })
    await purgeRetiredApiCaches()
    expect(remove.mock.calls.map(([name]) => name)).toEqual([...retiredApiCacheNames])
  })

  it('does nothing where Cache Storage is unavailable', async () => {
    vi.stubGlobal('caches', undefined)
    await expect(purgeRetiredApiCaches()).resolves.toBeUndefined()
  })

  it('never throws when deletion fails', async () => {
    vi.stubGlobal('caches', { delete: vi.fn(async () => Promise.reject(new Error('denied'))) })
    await expect(purgeRetiredApiCaches()).resolves.toBeUndefined()
  })
})
