import { retiredApiCacheNames } from '../../config/pwaRuntimeCaching'

/**
 * Delete service-worker caches that may still hold another session's API
 * responses. Safe to call repeatedly; never throws.
 */
export async function purgeRetiredApiCaches(): Promise<void> {
  if (typeof caches === 'undefined') return
  await Promise.allSettled(retiredApiCacheNames.map((name) => caches.delete(name)))
}
