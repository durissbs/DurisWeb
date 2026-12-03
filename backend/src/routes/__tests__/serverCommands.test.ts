import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const listServerCommandDays = jest.fn<(directory: string) => Promise<string[]>>();
const readServerCommandHead = jest.fn<(directory: string) => Promise<unknown>>();
const readServerCommandDay =
  jest.fn<(directory: string, date: string, query: unknown) => Promise<unknown>>();
let directory: string | undefined;
jest.unstable_mockModule('../../services/serverCommandLog.js', () => ({
  listServerCommandDays,
  readServerCommandHead,
  readServerCommandDay,
  MAX_PAGE_ENTRIES: 500,
  isServerCommandKind: (value: unknown) => ['login', 'command', 'notice'].includes(String(value)),
}));
jest.unstable_mockModule('../../config/environment.js', () => ({
  getBackendConfiguration: () => ({ serverCommandLogDirectory: directory }),
}));
// Sign-in stand-in: the x-test-permissions header lists the account's permissions;
// no header means not signed in.
const requiredPermissions: string[] = [];
jest.unstable_mockModule('../../middleware/auth.js', () => ({
  requireAuth: (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const header = req.headers['x-test-permissions'];
    if (typeof header !== 'string')
      return void res.status(401).json({ error: 'Not authenticated' });
    (req as unknown as { granted: string[] }).granted = header.split(',');
    next();
  },
  requirePermission: (key: string) => {
    requiredPermissions.push(key);
    return (req: express.Request, res: express.Response, next: express.NextFunction) =>
      (req as unknown as { granted: string[] }).granted.includes(key)
        ? next()
        : void res.status(403).json({ error: `Permission denied: ${key} required` });
  },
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
  app.use('/api/admin/server-commands', (req, _res, next) => {
    if (req.headers['x-test-permissions'] === undefined && !req.headers['x-test-signed-out'])
      req.headers['x-test-permissions'] = 'view_server_commands';
    next();
  });
  app.use('/api/admin/server-commands', routes);
});

describe('server command access', () => {
  it.each(['/api/admin/server-commands', '/api/admin/server-commands/2026-11-30'])(
    'refuses %s to visitors who are not signed in or lack the permission',
    async (url) => {
      directory = '/var/audit-log';
      expect((await request(app).get(url).set('x-test-signed-out', '1')).status).toBe(401);
      expect(
        (await request(app).get(url).set('x-test-permissions', 'view_git_history')).status,
      ).toBe(403);
      expect(requiredPermissions).toContain('view_server_commands');
      expect(listServerCommandDays).not.toHaveBeenCalled();
      expect(readServerCommandDay).not.toHaveBeenCalled();
    },
  );
});

describe('server command routes', () => {
  it('lists days and the chain head without caching', async () => {
    listServerCommandDays.mockResolvedValue(['2026-11-30']);
    readServerCommandHead.mockResolvedValue({ seq: 9, hash: 'a'.repeat(64), time: 't' });
    const response = await request(app).get('/api/admin/server-commands');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      days: ['2026-11-30'],
      head: { seq: 9, hash: 'a'.repeat(64), time: 't' },
    });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(listServerCommandDays).toHaveBeenCalledWith('/var/audit-log');
  });

  it('returns one page with the default limit', async () => {
    const page = { date: '2026-11-30', entries: [], total: 0 };
    readServerCommandDay.mockResolvedValue(page);
    const response = await request(app).get('/api/admin/server-commands/2026-11-30');
    expect(response.status).toBe(200);
    expect(response.body).toEqual(page);
    expect(readServerCommandDay).toHaveBeenCalledWith('/var/audit-log', '2026-11-30', {
      before: undefined,
      limit: 200,
      text: undefined,
      account: undefined,
      key: undefined,
      kind: undefined,
    });
  });

  it('passes paging and filters through', async () => {
    readServerCommandDay.mockResolvedValue({});
    await request(app).get(
      '/api/admin/server-commands/2026-11-30?before=120&limit=50&q=git%20pull&account=adamr&key=aibot&kind=command',
    );
    expect(readServerCommandDay).toHaveBeenCalledWith('/var/audit-log', '2026-11-30', {
      before: 120,
      limit: 50,
      text: 'git pull',
      account: 'adamr',
      key: 'aibot',
      kind: 'command',
    });
  });

  it.each([
    'limit=0',
    'limit=501',
    'before=-1',
    'before=1.5',
    'kind=everything',
    `q=${'x'.repeat(201)}`,
    'account=a&account=b',
  ])('rejects %s', async (query) => {
    const response = await request(app).get(`/api/admin/server-commands/2026-11-30?${query}`);
    expect(response.status).toBe(400);
    expect(readServerCommandDay).not.toHaveBeenCalled();
  });

  it.each(['2026-02-31', '2026-13-01', 'yesterday', '..%2Fetc'])(
    'rejects %s as a date',
    async (date) => {
      const response = await request(app).get(`/api/admin/server-commands/${date}`);
      expect(response.status).toBe(400);
      expect(readServerCommandDay).not.toHaveBeenCalled();
    },
  );

  it.each(['/api/admin/server-commands', '/api/admin/server-commands/2026-11-30'])(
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
    const response = await request(app).get('/api/admin/server-commands/2026-11-30');
    expect(response.status).toBe(500);
    expect(response.body.error).toBe('Failed to read server commands');
    expect(JSON.stringify(response.body)).not.toContain('EACCES');
  });
});
