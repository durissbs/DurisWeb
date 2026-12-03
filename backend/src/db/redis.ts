import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { getBackendConfiguration } from '../config/environment.js';
import logger from '../utils/logger.js';

const environment = getBackendConfiguration();
const cache = environment.cacheRedis;

// General DurisWeb cache. This is intentionally separate from the scoped MUD
// Redis identities used for presence and donation integration.
const redis = new Redis({
  host: cache.host,
  port: cache.port,
  db: cache.database,
  username: cache.username,
  password: cache.password,
  tls: cache.tls
    ? {
        ca: fs.readFileSync(cache.caCertificatePath!, 'utf8'),
        servername: cache.tlsServerName,
      }
    : undefined,
  maxRetriesPerRequest: 3,
  retryStrategy(times) {
    const delay = Math.min(times * 50, 2000);
    return delay;
  },
});

redis.on('connect', () => {
  logger.info('Redis connected');
});

redis.on('error', () => {
  logRedisFailure('connection_failure');
});

function logRedisFailure(
  category:
    | 'connection_failure'
    | 'health_check_failure'
    | 'close_failure'
    | 'cache_get_failure'
    | 'cache_set_failure'
    | 'cache_delete_failure',
): void {
  // Redis errors may carry commands, keys, values, and connection credentials.
  logger.error('Redis operation failed', { category, operationId: randomUUID() });
}

export async function checkRedisConnection(): Promise<boolean> {
  try {
    return (await redis.ping()) === 'PONG';
  } catch {
    logRedisFailure('health_check_failure');
    return false;
  }
}

/**
 * Close Redis connection gracefully
 */
export async function closeRedisConnection(): Promise<void> {
  try {
    await redis.quit();
    logger.info('Redis connection closed');
  } catch {
    logRedisFailure('close_failure');
  }
}

export default redis;

// Cache helper functions
export async function getCache<T>(key: string): Promise<T | null> {
  try {
    const data = await redis.get(key);
    if (data) {
      return JSON.parse(data) as T;
    }
    return null;
  } catch {
    logRedisFailure('cache_get_failure');
    return null;
  }
}

export async function setCache(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  try {
    await redis.setex(key, ttlSeconds, JSON.stringify(value));
  } catch {
    logRedisFailure('cache_set_failure');
  }
}

/** Like deleteCache, but fails when Redis cannot delete: for caches that grant access. */
export async function deleteCacheOrThrow(pattern: string): Promise<void> {
  const keys = await redis.keys(pattern);
  if (keys.length > 0) await redis.del(...keys);
}

export async function deleteCache(pattern: string): Promise<void> {
  try {
    const keys = await redis.keys(pattern);
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  } catch {
    logRedisFailure('cache_delete_failure');
  }
}

// Map serialization helpers for Redis storage
// JavaScript Maps don't serialize to JSON natively, so we convert to/from objects

/**
 * Convert a Map to a plain object for Redis storage
 */
export function mapToObject<V>(map: Map<string | number, V>): Record<string, V> {
  const obj: Record<string, V> = {};
  for (const [key, value] of map) {
    obj[String(key)] = value;
  }
  return obj;
}

/**
 * Convert a plain object back to a Map after Redis retrieval
 */
export function objectToMap<V>(obj: Record<string, V>): Map<string, V> {
  return new Map(Object.entries(obj));
}

/**
 * Convert a plain object back to a Map with numeric keys
 */
export function objectToMapNumeric<V>(obj: Record<string, V>): Map<number, V> {
  const map = new Map<number, V>();
  for (const [key, value] of Object.entries(obj)) {
    map.set(Number(key), value);
  }
  return map;
}

/**
 * Generic cached data fetcher - checks Redis first, falls back to fetch function
 * Reduces boilerplate in services
 */
export async function getCachedOrFetch<T>(
  key: string,
  ttlSeconds: number,
  fetchFn: () => Promise<T>,
): Promise<T> {
  const cached = await getCache<T>(key);
  if (cached !== null) {
    return cached;
  }

  const data = await fetchFn();
  await setCache(key, data, ttlSeconds);
  return data;
}
