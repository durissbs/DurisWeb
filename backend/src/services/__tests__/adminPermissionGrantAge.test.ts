import { beforeEach, expect, it, jest } from '@jest/globals';
import { stubModule } from '../../test/stubModule.js';

const query = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const getCache = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const setCache = jest.fn<(...args: unknown[]) => Promise<void>>();
const deleteCacheOrThrow = jest.fn<(...args: unknown[]) => Promise<void>>();
const getAccount = jest.fn<(...args: unknown[]) => Promise<unknown>>();
jest.unstable_mockModule('../../db/connection.js', () => ({ pool: { query }, mudPool: { query } }));
jest.unstable_mockModule('../../db/redis.js', () => ({
  getCache,
  setCache,
  deleteCache: jest.fn(),
  deleteCacheOrThrow,
}));
jest.unstable_mockModule(
  '../accountService.js',
  stubModule(new URL('../accountService.js', import.meta.url), { getAccount }),
);
const { getUserPermissions, invalidatePermissionCache } = await import(
  '../adminPermissionService.js'
);
const { accountAllowsToken } = await import('../../middleware/auth.js');

const CREATED = Date.parse('2026-12-03T05:00:00Z') / 1000;

beforeEach(() => {
  jest.clearAllMocks();
  getCache.mockResolvedValue(null);
  getAccount.mockResolvedValue({ createdAt: CREATED });
  query.mockResolvedValue([[{ permission_key: 'view_server_commands' }]]);
});

it('counts only grants made since the current account was created', async () => {
  expect(await getUserPermissions('Belt')).toEqual(new Set(['view_server_commands']));
  for (const call of query.mock.calls) {
    expect(call[0]).toContain('COALESCE');
    expect(call[1]).toEqual(['Belt', new Date(CREATED * 1000)]);
  }
  // Cached under the lowercased name and the account's creation time.
  expect(setCache).toHaveBeenCalledWith(
    `perm:admin:belt:${CREATED}`,
    ['view_server_commands'],
    300,
  );
});

it('gives an account that no longer exists no permissions', async () => {
  getAccount.mockResolvedValue(null);
  expect(await getUserPermissions('Gone')).toEqual(new Set());
  expect(query).not.toHaveBeenCalled();
});

it('invalidates every cached entry for the name however it was typed, and fails loudly', async () => {
  await invalidatePermissionCache('BELT');
  expect(deleteCacheOrThrow).toHaveBeenCalledWith('perm:admin:belt:*');
  deleteCacheOrThrow.mockRejectedValueOnce(new Error('synthetic redis down'));
  await expect(invalidatePermissionCache('Belt')).rejects.toThrow('synthetic redis down');
});

it('refuses tokens for blocked accounts and tokens older than the account', () => {
  expect(accountAllowsToken({ isBlocked: false, createdAt: CREATED }, { iat: CREATED })).toBe(true);
  expect(accountAllowsToken({ isBlocked: false, createdAt: CREATED }, { iat: CREATED - 1 })).toBe(
    false,
  );
  expect(accountAllowsToken({ isBlocked: true, createdAt: 0 }, { iat: CREATED })).toBe(false);
  expect(accountAllowsToken({ isBlocked: false, createdAt: 0 }, { iat: 1 })).toBe(true);
});
