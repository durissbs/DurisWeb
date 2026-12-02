import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const listStaffActionDays = jest.fn<(directory: string, until: string) => Promise<string[]>>();
const readStaffActionHead = jest.fn<(directory: string, until: string) => Promise<unknown>>();
const readStaffActionDay =
  jest.fn<(directory: string, date: string, until: string, query: unknown) => Promise<unknown>>();
let directory: string | undefined;
jest.unstable_mockModule('../../services/staffActionLog.js', () => ({
  listStaffActionDays,
  readStaffActionHead,
  readStaffActionDay,
  MAX_PAGE_ENTRIES: 500,
  publishedUntil: (now: Date, hours: number) =>
    new Date(now.getTime() - hours * 3_600_000).toISOString().slice(0, 19) + 'Z',
  isStaffActionCategory: (value: unknown) =>
    ['lookup', 'watch', 'change', 'move', 'admin', 'other'].includes(String(value)),
}));
jest.unstable_mockModule('../../config/environment.js', () => ({
  getBackendConfiguration: () => ({
    staffActionLogDirectory: directory,
    staffActionDelayHours: 24,
  }),
}));
jest.unstable_mockModule('../../utils/logger.js', () => ({
  default: { error: jest.fn(), warn: jest.fn() },
  isErrorWithCode: () => false,
}));

let app: express.Express;
beforeEach(async () => {
  jest.resetModules();
  jest.resetAllMocks();
  directory = '/home/duris/logs/staff-actions';
  const { default: routes } = await import('../staffActions.js');
  app = express();
  app.use('/api/public/staff-actions', routes);
});

function dayAgo(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString().slice(0, 10);
}

describe('public staff action routes', () => {
  it('lists published days, the head and the delay, cut off 24 hours ago', async () => {
    listStaffActionDays.mockResolvedValue(['2026-11-30']);
    readStaffActionHead.mockResolvedValue(null);
    const response = await request(app).get('/api/public/staff-actions');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ days: ['2026-11-30'], head: null, delayHours: 24 });
    expect(response.headers['cache-control']).toBe('no-store');
    const until = listStaffActionDays.mock.calls[0][1];
    expect(Math.abs(Date.parse(until) - (Date.now() - 24 * 3_600_000))).toBeLessThan(5_000);
  });

  it('passes paging and filters through', async () => {
    readStaffActionDay.mockResolvedValue({});
    const date = dayAgo(48);
    await request(app).get(
      `/api/public/staff-actions/${date}?before=9&limit=20&staff=Zusuk&target=Bob&category=lookup`,
    );
    expect(readStaffActionDay).toHaveBeenCalledWith(
      '/home/duris/logs/staff-actions',
      date,
      expect.any(String),
      { before: 9, limit: 20, staff: 'Zusuk', target: 'Bob', category: 'lookup' },
    );
  });

  it('does not serve a day that is still inside the delay', async () => {
    const response = await request(app).get(`/api/public/staff-actions/${dayAgo(0)}`);
    expect(response.status).toBe(404);
    expect(readStaffActionDay).not.toHaveBeenCalled();
  });

  it.each(['limit=0', 'category=everything', `target=${'x'.repeat(41)}`, 'staff=a&staff=b'])(
    'rejects %s',
    async (query) => {
      const response = await request(app).get(`/api/public/staff-actions/${dayAgo(48)}?${query}`);
      expect(response.status).toBe(400);
      expect(readStaffActionDay).not.toHaveBeenCalled();
    },
  );

  it.each(['/api/public/staff-actions', '/api/public/staff-actions/2026-11-30'])(
    'answers 503 from %s when the log is not configured',
    async (url) => {
      directory = undefined;
      const response = await request(app).get(url);
      expect(response.status).toBe(503);
      expect(response.body).toEqual({ error: 'The staff action log is not available' });
    },
  );
});
