import { expect, it, jest } from '@jest/globals';
import { stubModule } from '../../test/stubModule.js';

const stub = (specifier: string, overrides?: Record<string, unknown>) =>
  jest.unstable_mockModule(specifier, stubModule(new URL(specifier, import.meta.url), overrides));
stub('../../db/connection.js', { pool: { query: jest.fn() }, mudPool: { query: jest.fn() } });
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
stub('../../config/environment.js', {
  getBackendConfiguration: () => ({ siteOwnerAccounts: ['belt'] }),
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

it('makes a site owner an Overlord on the website whatever their characters', async () => {
  const owner = await calculatePermissions('Belt', mortal);
  expect(owner).toMatchObject({ role: 'overlord', immortalLevel: 62, maxLevel: 62 });
  expect(owner.canBan).toBe(true);
  expect((await calculatePermissions('belt', [])).role).toBe('overlord');
});

it('leaves other accounts at their characters level', async () => {
  const player = await calculatePermissions('Someone', mortal);
  expect(player).toMatchObject({ role: 'player', immortalLevel: null, maxLevel: 30 });
  expect(player.canBan).toBe(false);
});
