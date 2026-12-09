import { beforeEach, describe, expect, it, vi } from 'vitest';

const query = vi.hoisted(() => vi.fn());
const getPvpDelayMinutes = vi.hoisted(() => vi.fn());
vi.mock('../../db/connection.js', () => ({ pool: { query } }));
vi.mock('../pvpVisibility.js', () => ({ getPvpDelayMinutes }));

import { listPvpEncounters } from '../pvpEncounterService.js';

describe('non-fatal PvP publication', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    query.mockResolvedValue([[]]);
  });

  it.each([
    [0, 30],
    [15, 30],
    [30, 30],
    [60, 60],
    [NaN, 30],
  ])('enforces minimum release delay for setting %s', async (setting, expected) => {
    getPvpDelayMinutes.mockResolvedValue(setting);
    await listPvpEncounters(1, 20);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('closed_at <= DATE_SUB(UTC_TIMESTAMP(6), INTERVAL ? MINUTE)'),
      [expected, 21, 0],
    );
  });

  it('publishes only allowed snapshot fields', async () => {
    getPvpDelayMinutes.mockResolvedValue(30);
    query.mockResolvedValue([
      [{
        id: 'a',
        closed_at: '2026-12-01T00:00:00.000000Z',
        duration_seconds: 45,
        room_name: 'Example',
        participants: JSON.stringify([
          { name: 'A', side: 1, level: 40, log: 'private' },
          { name: 'B', side: 2, level: 41, account: 'private' },
        ]),
      }],
    ]);
    const result = await listPvpEncounters(1, 20);
    expect(result.data[0]?.participants).toEqual([
      { name: 'A', side: 1, level: 40 },
      { name: 'B', side: 2, level: 41 },
    ]);
  });
});
