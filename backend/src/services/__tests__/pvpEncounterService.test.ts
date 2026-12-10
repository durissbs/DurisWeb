import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import mysql, { type Connection } from 'mysql2/promise';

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
    [0, 60],
    [15, 60],
    [30, 60],
    [59, 60],
    [60, 60],
    [90, 90],
    [NaN, 60],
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
    getPvpDelayMinutes.mockResolvedValue(60);
    const id = 'a'.repeat(32);
    const date = '2026-12-01 00:00:00.000000';
    await listPvpEncounters(20, 'nonfatal', parseEncounterCursor(`${date}|${id}`));
    expect(query).toHaveBeenCalledWith(expect.stringContaining('e.id < UNHEX(?)'), [
      60,
      60,
      0,
      date,
      date,
      id,
      21,
    ]);
  });

  it('withholds malformed faction snapshots', async () => {
    getPvpDelayMinutes.mockResolvedValue(60);
    query.mockResolvedValue([
      [
        {
          id: 'a',
          closed_at: '2026-12-01 00:00:00.000000',
          duration_seconds: 45,
          room_name: 'Example',
          fatal: 0,
          participants: JSON.stringify([
            { name: 'A', side: 1, level: 40 },
            { name: 'B', side: 1, level: 41 },
          ]),
        },
      ],
    ]);
    await expect(listPvpEncounters(20, 'all')).rejects.toThrow('Invalid encounter factions');
  });
});

const fixturePort = Number(process.env.TEST_PVP_DB_PORT);
const databaseTests = fixturePort ? describe : describe.skip;
databaseTests('encounter publication on disposable MariaDB', () => {
  let connection: Connection;
  const database = `durisweb_encounter_${randomUUID().replaceAll('-', '')}`;
  let created = false;

  beforeAll(async () => {
    if (
      !Number.isInteger(fixturePort) ||
      fixturePort < 1024 ||
      [3306, 3307].includes(fixturePort)
    ) {
      throw new Error('TEST_PVP_DB_PORT must identify a disposable instance');
    }
    connection = await mysql.createConnection({
      host: '127.0.0.1',
      port: fixturePort,
      user: 'root',
      dateStrings: true,
    });
    await connection.query('CREATE DATABASE ??', [database]);
    created = true;
    await connection.changeUser({ database });
    await connection.query("SET time_zone = '+10:00'");
    await connection.query(
      'CREATE TABLE season_reset_state(state_id INT PRIMARY KEY, season_epoch INT, reset_status VARCHAR(16))',
    );
    await connection.query(
      'CREATE TABLE player_data(pid INT PRIMARY KEY, name VARCHAR(64), active INT)',
    );
    await connection.query(
      'CREATE TABLE pvp_encounter(id BINARY(16) PRIMARY KEY, season_epoch INT, closed_at DATETIME(6), committed_at DATETIME(6), duration_seconds INT, room_name VARCHAR(128), fatal INT, participant_count INT)',
    );
    await connection.query(
      'CREATE TABLE pvp_encounter_participant(encounter_id BINARY(16), pid INT, side INT, level INT, PRIMARY KEY(encounter_id,pid))',
    );
    await connection.query("INSERT INTO season_reset_state VALUES (1,2,'active')");
    await connection.query("INSERT INTO player_data VALUES (1,'A',1),(2,'B',1)");
  });

  afterAll(async () => {
    if (connection) {
      try {
        if (created) await connection.query('DROP DATABASE ??', [database]);
      } finally {
        await connection.end();
      }
    }
  });

  it('enforces both cutoffs and excludes old seasons and inactive identities', async () => {
    getPvpDelayMinutes.mockResolvedValue(0);
    query.mockImplementation(async (sql, params) => connection.query(sql, params));
    // Freeze the DB clock so the exact second boundary is deterministic.
    await connection.query('SET timestamp=1796860800');
    const add = async (id: string, season: number, closeAge: number, commitAge: number) => {
      await connection.query(
        'INSERT INTO pvp_encounter VALUES (UNHEX(?),?,DATE_SUB(UTC_TIMESTAMP(6),INTERVAL ? SECOND),DATE_SUB(UTC_TIMESTAMP(6),INTERVAL ? SECOND),45,?,0,2)',
        [id, season, closeAge, commitAge, id],
      );
      await connection.query(
        'INSERT INTO pvp_encounter_participant VALUES (UNHEX(?),1,1,40),(UNHEX(?),2,2,41)',
        [id, id],
      );
    };
    const released = 'a'.repeat(32);
    await add(released, 2, 3600, 3600);
    await add('b'.repeat(32), 2, 3599, 3600);
    await add('c'.repeat(32), 2, 3600, 3599);
    await add('d'.repeat(32), 1, 3600, 3600);
    const response = await listPvpEncounters(20, 'all');
    expect(response.data.map((entry) => entry.id)).toEqual([released]);
    await connection.query('UPDATE player_data SET active=0 WHERE pid=2');
    expect((await listPvpEncounters(20, 'all')).data).toEqual([]);
  });
});
