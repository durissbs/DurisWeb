import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const listServerCommandDays = jest.fn<(directory: string) => Promise<string[]>>();
const readServerCommandDay = jest.fn<(directory: string, date: string) => Promise<unknown>>();
let directory: string | undefined;
jest.unstable_mockModule('../../services/serverCommandLog.js', () => ({
  listServerCommandDays,
  readServerCommandDay,
}));
jest.unstable_mockModule('../../config/environment.js', () => ({
  getBackendConfiguration: () => ({ serverCommandLogDirectory: directory }),
}));
jest.unstable_mockModule('../../utils/logger.js', () => ({
  default: { error: jest.fn(), warn: jest.fn() },
  isErrorWithCode: () => false,
}));

let app: express.Express;
beforeEach(async () => {
  jest.resetModules();
  jest.resetAllMocks();
  directory = '/var/audit-log';
  const { default: routes } = await import('../serverCommands.js');
  app = express();
  app.use('/api/public/server-commands', routes);
});

describe('public server command routes', () => {
  it('lists days from the configured directory without caching', async () => {
    listServerCommandDays.mockResolvedValue(['2026-11-30']);
    const response = await request(app).get('/api/public/server-commands');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ days: ['2026-11-30'] });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(listServerCommandDays).toHaveBeenCalledWith('/var/audit-log');
  });

  it('returns one day', async () => {
    const day = { date: '2026-11-30', entries: [], total: 0, chain: { intact: true } };
    readServerCommandDay.mockResolvedValue(day);
    const response = await request(app).get('/api/public/server-commands/2026-11-30');
    expect(response.status).toBe(200);
    expect(response.body).toEqual(day);
    expect(readServerCommandDay).toHaveBeenCalledWith('/var/audit-log', '2026-11-30');
  });

  it.each(['2026-02-31', '2026-13-01', 'yesterday', '..%2Fetc'])(
    'rejects %s as a date',
    async (date) => {
      const response = await request(app).get(`/api/public/server-commands/${date}`);
      expect(response.status).toBe(400);
      expect(readServerCommandDay).not.toHaveBeenCalled();
    },
  );

  it.each(['/api/public/server-commands', '/api/public/server-commands/2026-11-30'])(
    'answers 503 from %s when the log is not configured',
    async (url) => {
      directory = undefined;
      const response = await request(app).get(url);
      expect(response.status).toBe(503);
      expect(response.body).toEqual({ error: 'The server command log is not available' });
      expect(listServerCommandDays).not.toHaveBeenCalled();
      expect(readServerCommandDay).not.toHaveBeenCalled();
    },
  );

  it('hides unexpected failures behind a reference', async () => {
    readServerCommandDay.mockRejectedValue(new Error('EACCES /var/audit-log'));
    const response = await request(app).get('/api/public/server-commands/2026-11-30');
    expect(response.status).toBe(500);
    expect(response.body.error).toBe('Failed to read server commands');
    expect(JSON.stringify(response.body)).not.toContain('EACCES');
  });
});
