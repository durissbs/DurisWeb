import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { blockLegacyLoginExport } from '../blockLegacyLoginExport.js';

describe('legacy login export publication guard', () => {
  let directory: string;
  const app = express();
  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'duris-public-stats-'));
    await mkdir(path.join(directory, 'stats'));
    for (const file of ['latest.json', 'history.json', 'latest.json.tmp']) {
      await writeFile(path.join(directory, 'stats', file), 'unpublished login counts');
    }
    await writeFile(path.join(directory, 'map.txt'), 'public map');
    app.use(blockLegacyLoginExport);
    app.use(express.static(directory));
    app.use((_req, res) => {
      res.send('SPA fallback');
    });
  });
  afterAll(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it.each([
    '/stats/latest.json',
    '/stats/history.json',
    '/stats/latest.json.tmp',
    '/%73tats/latest.json',
    '/stats%2flatest.json',
    '/%2fstats/latest.json',
    '/other/..%2fstats/latest.json',
    '/stats',
    '/stats/history.json?cache=1',
  ])('blocks %s before static and SPA handlers', async (url) => {
    const response = await request(app).get(url);
    expect(response.status).toBe(404);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.text).not.toContain('unpublished');
  });

  it('keeps other static files available', async () => {
    expect((await request(app).get('/map.txt')).text).toBe('public map');
  });
});
