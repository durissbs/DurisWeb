import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { createPool, type Pool } from 'mysql2/promise';

// Deliberate opt-in. Never read application credentials or connect to a
// production port. This database is created by the dedicated CI service.
const port = process.env.TEST_PLAYER_ACTIVITY_DB_PORT;
const suite = port === '23436' ? describe : describe.skip;
const cutoff = Date.parse('2026-10-17T00:00:00Z') / 1000;
let pool: Pool;
let app: express.Express;

jest.unstable_mockModule('../../db/connection.js', () => ({ mudPool: pool }));
jest.unstable_mockModule('../../db/redis.js', () => ({
  getCache: async () => null,
  setCache: async () => undefined,
}));
jest.unstable_mockModule('../../utils/logger.js', () => ({
  default: { error: jest.fn(), warn: jest.fn() },
}));

suite('player activity on disposable MariaDB', () => {
  beforeAll(async () => {
    pool = createPool({
      host: '127.0.0.1',
      port: 23436,
      user: 'activity_ci',
      password: 'disposable-ci-password',
      database: 'durisweb_player_activity_ci',
      timezone: 'Z',
      connectionLimit: 2,
    });
    // CREATE without IF NOT EXISTS: fail rather than overwrite any existing
    // data. The service database must be empty at start.
    await pool.query(`CREATE TABLE statistics (
      date BIGINT NOT NULL PRIMARY KEY,
      goods_count INT NOT NULL, evils_count INT NOT NULL,
      undeads_count INT NOT NULL, illithids_count INT
    )`);
    await pool.query(`CREATE TABLE session_audit_outcome (
      operation_id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      event_type TINYINT NOT NULL, occurred_at TIMESTAMP NOT NULL,
      account_name VARCHAR(50) COLLATE utf8mb4_unicode_ci,
      is_staff TINYINT NULL, KEY activity_time (event_type, occurred_at)
    )`);
    await pool.query(
      'INSERT INTO statistics VALUES (?, 8, 1, 0, 1), (?, 2, 9, 1, 0), (?, 100, 100, 0, 0), (?, 50, 50, 0, 0)',
      [cutoff - 3599, cutoff - 3500, cutoff, cutoff + 3600],
    );
    const logins: [number, number, string | null, number | null][] = [
      [1, Date.parse('2026-09-28T18:00:00Z') / 1000, 'Earlier', 0],
      [1, cutoff - 2 * 86400 + 60, 'Alpha', 0],
      [1, cutoff - 86400 + 60, 'alpha', 0],
      [1, cutoff - 86400 + 120, 'ALPHA', 0],
      [1, cutoff - 86400 + 180, 'Beta', 0],
      [1, cutoff - 86400 + 240, 'Staff', 1],
      [1, cutoff - 86400 + 300, 'Unknown', null],
      [1, cutoff - 86400 + 360, null, 0],
      [2, cutoff - 86400 + 420, 'LogoutOnly', 0],
      [1, cutoff, 'Hidden', 0],
      [1, cutoff + 3600, 'HiddenLater', 0],
    ];
    for (const [event, time, account, staff] of logins) {
      await pool.query(
        'INSERT INTO session_audit_outcome (event_type, occurred_at, account_name, is_staff) VALUES (?, FROM_UNIXTIME(?), ?, ?)',
        [event, time, account, staff],
      );
    }
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-10-18T11:00:00Z'));
    const { default: routes } = await import('../publicStatistics.js');
    app = express();
    app.use('/statistics', routes);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await pool?.end();
    // The CI runner destroys the entire isolated service; do not drop tables
    // on a possibly misconfigured developer database.
  });

  it('deduplicates across days and case, excludes staff and future data, and uses simultaneous peaks', async () => {
    const response = await request(app).get('/statistics/player-activity?days=30');
    expect(response.status).toBe(200);
    expect(response.body.publishedBefore).toBe('2026-10-17T00:00:00.000Z');
    expect(response.body.hours).toEqual([
      {
        timestamp: cutoff - 3600,
        samples: 2,
        totalPeak: 12,
        totalAverage: 11,
        goodsAverage: 5,
        evilsAverage: 5,
        neutralsAverage: 0.5,
        undeadsAverage: 0.5,
      },
    ]);
    expect(response.body.accounts).toEqual({
      daily: [
        { period: '2026-09-28', uniqueAccounts: 1, partial: true },
        { period: '2026-10-15', uniqueAccounts: 1, partial: true },
        { period: '2026-10-16', uniqueAccounts: 2, partial: true },
      ],
      monthly: [
        { period: '2026-09', uniqueAccounts: 1, partial: true },
        { period: '2026-10', uniqueAccounts: 2, partial: true },
      ],
    });
    expect(JSON.stringify(response.body)).not.toMatch(
      /Alpha|Beta|Staff|Hidden|Unknown|LogoutOnly|Earlier/i,
    );
  });
});
