import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import {
  listStaffActionDays,
  parseStaffActionEntry,
  publishedUntil,
  readStaffActionDay,
  readStaffActionHead,
  resetStaffActionCacheForTests,
  staffActionEntryHash,
} from '../staffActionLog.js';

// Written by the game's src/cmd/staff_action_log.c (tests/async/staff_action_log_harness.cpp),
// so these hashes prove the two sides compute the same canonical JSON. The last
// entry was written after the clock stepped back, so it sits in the later file.
const DAY_ONE = [
  '{"args":"","category":"lookup","command":"where","hash":"eaeffb28aa547a4504f12591d29471b63aaadbcd9c765a5c9a2348d82c4b51a6","prev":"0000000000000000000000000000000000000000000000000000000000000000","reason":"","seq":1,"staff":"Zusuk","target":"Bob","time":"2026-11-30T00:53:20Z","v":1}',
  '{"args":"obj 1234 \\"quoted\\" \\\\","category":"change","command":"load","hash":"dde11cade40493135122f2eb6e63dba6a3397e6e827277dba2b3a5c39d449a55","prev":"eaeffb28aa547a4504f12591d29471b63aaadbcd9c765a5c9a2348d82c4b51a6","reason":"","seq":2,"staff":"Zusuk","target":"","time":"2026-11-30T00:53:25Z","v":1}',
];
const DAY_TWO = [
  '{"args":"","category":"watch","command":"snoop","hash":"4eea29eb796a80f536f4459ce2d0dabe1bc76f13d232483096ccba335c9935ca","prev":"dde11cade40493135122f2eb6e63dba6a3397e6e827277dba2b3a5c39d449a55","reason":"petition #12","seq":3,"staff":"Zusuk","target":"Bob","time":"2026-12-01T00:53:20Z","v":1}',
  '{"args":"","category":"lookup","command":"where","hash":"943f798388f27716296234423d5f5241526aa17fd66a07225c1afc8099792d97","prev":"4eea29eb796a80f536f4459ce2d0dabe1bc76f13d232483096ccba335c9935ca","reason":"","seq":4,"staff":"Zusuk","target":"Bob","time":"2026-11-30T00:53:20Z","v":1}',
];
const EVERYTHING = '2099-01-01T00:00:00Z';

let directory: string;

beforeEach(async () => {
  resetStaffActionCacheForTests();
  directory = await mkdtemp(path.join(os.tmpdir(), 'durisweb-staff-actions-'));
  await writeFile(path.join(directory, '2026-11-30.jsonl'), DAY_ONE.join('\n') + '\n');
  await writeFile(path.join(directory, '2026-12-01.jsonl'), DAY_TWO.join('\n') + '\n');
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('staff action log', () => {
  it('matches the hashes the game wrote', () => {
    for (const line of [...DAY_ONE, ...DAY_TWO]) {
      const entry = parseStaffActionEntry(line);
      expect(entry).toBeDefined();
      expect(entry && staffActionEntryHash(entry)).toBe(entry?.hash);
    }
    expect(parseStaffActionEntry(DAY_ONE[1])?.args).toBe('obj 1234 "quoted" \\');
  });

  it('returns a day newest first with its chain linked to the day before', async () => {
    const day = await readStaffActionDay(directory, '2026-12-01', EVERYTHING, { limit: 500 });
    expect(day.entries.map((entry) => entry.seq)).toEqual([4, 3]);
    expect(day.entries[1]).toMatchObject({ target: 'Bob', reason: 'petition #12' });
    expect(day).toMatchObject({ total: 2, matched: 2, staff: ['Zusuk'] });
    expect(day.chain).toEqual({ intact: true, startsChain: false });
  });

  it('shows nothing newer than the publication delay, in lists, counts or the head', async () => {
    const until = '2026-11-30T00:53:22Z';
    expect(await listStaffActionDays(directory, until)).toEqual(['2026-11-30']);
    const day = await readStaffActionDay(directory, '2026-11-30', until, { limit: 500 });
    expect(day.entries.map((entry) => entry.seq)).toEqual([1]);
    expect(day.total).toBe(1);
    expect(await readStaffActionHead(directory, until)).toMatchObject({ seq: 1 });
    expect(await readStaffActionHead(directory, EVERYTHING)).toMatchObject({ seq: 4 });
  });

  it('computes the publication cut-off from the delay', () => {
    expect(publishedUntil(new Date('2026-12-02T10:00:00.123Z'), 24)).toBe('2026-12-01T10:00:00Z');
  });

  it('filters by player, staff and category', async () => {
    const bob = await readStaffActionDay(directory, '2026-11-30', EVERYTHING, {
      limit: 500,
      target: 'bob',
    });
    expect(bob.entries.map((entry) => entry.seq)).toEqual([1]);
    const changes = await readStaffActionDay(directory, '2026-11-30', EVERYTHING, {
      limit: 500,
      category: 'change',
    });
    expect(changes.entries.map((entry) => entry.command)).toEqual(['load']);
    const nobody = await readStaffActionDay(directory, '2026-11-30', EVERYTHING, {
      limit: 500,
      staff: 'Someone',
    });
    expect(nobody).toMatchObject({ matched: 0, total: 2 });
  });

  it('reports an edited entry', async () => {
    await writeFile(
      path.join(directory, '2026-11-30.jsonl'),
      [DAY_ONE[0].replace('"target":"Bob"', '"target":"Ann"'), DAY_ONE[1]].join('\n') + '\n',
    );
    const day = await readStaffActionDay(directory, '2026-11-30', EVERYTHING, { limit: 500 });
    expect(day.chain).toMatchObject({ intact: false, brokenAtLine: 1, reason: 'changed' });
  });
});
