import { beforeEach, expect, it, jest } from '@jest/globals';
import { stubModule } from '../../test/stubModule.js';

const stub = (specifier: string, overrides?: Record<string, unknown>) =>
  jest.unstable_mockModule(specifier, stubModule(new URL(specifier, import.meta.url), overrides));
const getAccount = jest.fn<(...args: unknown[]) => Promise<unknown>>();
stub('../../db/connection.js', { pool: { query: jest.fn() }, mudPool: { query: jest.fn() } });
stub('../accountService.js', { getAccount });
stub('../forumSettingsService.js', {
  getForumSettings: async () => ({
    min_level_immortal_forum: 57,
    min_level_god_forum: 59,
    min_level_to_moderate: 58,
    min_level_to_ban: 60,
    min_level_to_delete_any_post: 60,
    min_level_to_pin: 58,
    min_level_to_lock: 58,
  }),
});
stub('../adminPermissionService.js', { getUserPermissions: async () => new Set<string>() });
// Belt@2026-12-03: an account created by the end of that UTC day.
const CREATED_BY = Date.parse('2026-12-03T23:59:59Z') / 1000;
stub('../../config/environment.js', {
  getBackendConfiguration: () => ({ siteOwnerAccounts: [{ name: 'belt', createdBy: CREATED_BY }] }),
});
const { calculatePermissions } = await import('../permissionService.js');

const mortal = [
  {
    pid: 1,
    name: 'Fixture',
    level: 30,
    guild: '',
    race: '',
    classname: '',
    racewar: 1,
    active: true,
    money: 0,
  },
];

function account(overrides: Record<string, unknown> = {}) {
  return { isConfirmed: true, isBlocked: false, createdAt: CREATED_BY - 86_400, ...overrides };
}

beforeEach(() => {
  getAccount.mockReset().mockResolvedValue(account());
});

it('makes the configured account an Overlord on the website whatever their characters', async () => {
  const owner = await calculatePermissions('Belt', mortal);
  expect(owner).toMatchObject({ role: 'overlord', immortalLevel: 62, maxLevel: 62 });
  expect(owner.canBan).toBe(true);
  expect((await calculatePermissions('bELT', [])).role).toBe('overlord');
});

it('accepts an account imported before creation times were recorded', async () => {
  getAccount.mockResolvedValue(account({ createdAt: 0 }));
  expect((await calculatePermissions('Belt', mortal)).role).toBe('overlord');
});

it.each([
  ['created after the configured day (name taken again)', { createdAt: CREATED_BY + 1 }],
  ['blocked', { isBlocked: true }],
  ['not confirmed', { isConfirmed: false }],
])('refuses an account %s', async (_case, overrides) => {
  getAccount.mockResolvedValue(account(overrides));
  expect(await calculatePermissions('Belt', mortal)).toMatchObject({
    role: 'player',
    maxLevel: 30,
  });
});

it('refuses a configured name with no account', async () => {
  getAccount.mockResolvedValue(null);
  expect((await calculatePermissions('Belt', mortal)).role).toBe('player');
});

it('leaves other accounts at their characters level without looking them up', async () => {
  const player = await calculatePermissions('Someone', mortal);
  expect(player).toMatchObject({ role: 'player', immortalLevel: null, maxLevel: 30 });
  expect(getAccount).not.toHaveBeenCalled();
});
