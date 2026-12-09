import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const query = jest.fn<(sql: string, params?: unknown[]) => Promise<unknown>>();
const getPvpDelayMinutes = jest.fn<() => Promise<number>>();
jest.unstable_mockModule('../../db/connection.js', () => ({ pool: { query } }));
jest.unstable_mockModule('../pvpVisibility.js', () => ({ getPvpDelayMinutes }));

const { listPvpEncounters, parseEncounterCursor } = await import('../pvpEncounterService.js');

describe('PvP encounter publication', () => {
  beforeEach(() => {
    query.mockReset();
    getPvpDelayMinutes.mockReset();
    query.mockResolvedValue([[]]);
  });

  it.each([
    [0, 30],
    [15, 30],
    [30, 30],
    [60, 60],
    [NaN, 30],
  ])('enforces both closure and commit delay for setting %s', async (setting, expected) => {
    getPvpDelayMinutes.mockResolvedValue(setting);
    await listPvpEncounters(20, 'all');
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('closed_at <= DATE_SUB(UTC_TIMESTAMP(6), INTERVAL ? MINUTE)'),
      [expected, expected, 21],
    );
    expect(query.mock.calls[0]?.[0]).toContain(
      'committed_at <= DATE_SUB(UTC_TIMESTAMP(6), INTERVAL ? MINUTE)',
    );
    expect(query.mock.calls[0]?.[0]).toContain("s.reset_status='active'");
  });

  it('rejects malformed cursors before issuing SQL', () => {
    expect(() => parseEncounterCursor('invalid')).toThrow();
    expect(() => parseEncounterCursor(['bad'])).toThrow();
  });

  it('uses a bounded keyset rather than offset', async () => {
    getPvpDelayMinutes.mockResolvedValue(30);
    const id = 'a'.repeat(32);
    const date = '2026-12-01 00:00:00.000000';
    await listPvpEncounters(20, 'nonfatal', parseEncounterCursor(`${date}|${id}`));
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('e.id < UNHEX(?)'),
      [30, 30, 0, date, date, id, 21],
    );
  });

  it('withholds malformed faction snapshots', async () => {
    getPvpDelayMinutes.mockResolvedValue(30);
    query.mockResolvedValue([[{
      id: 'a',
      closed_at: '2026-12-01 00:00:00.000000',
      duration_seconds: 45,
      room_name: 'Example',
      fatal: 0,
      participants: JSON.stringify([
        { name: 'A', side: 1, level: 40 },
        { name: 'B', side: 1, level: 41 },
      ]),
    }]]);
    await expect(listPvpEncounters(20, 'all')).rejects.toThrow('Invalid encounter factions');
  });
});
