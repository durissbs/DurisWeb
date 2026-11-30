import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import {
  listServerCommandDays,
  parseServerCommandEntry,
  readServerCommandDay,
  readServerCommandHead,
  resetServerCommandCacheForTests,
  serverCommandEntryHash,
  type ServerCommandEntry,
  type ServerCommandQuery,
} from '../serverCommandLog.js';

// Written by DurisMUD's scripts/command_audit.py, so these hashes prove the two
// sides compute the same canonical JSON (non-ASCII text, newline, tab, quotes).
const DAY_ONE = [
  '{"seq": 1, "time": "2025-11-30T00:00:10Z", "kind": "login", "account": "durissbs", "key": "aibot", "user": "", "cwd": "", "command": "", "session": 7, "prev": "0000000000000000000000000000000000000000000000000000000000000000", "hash": "e43f8435e66f9af19a375198b1b04fe5f0bc4cca5ee2ab8b4073710b1f6917a0"}',
  '{"seq": 2, "time": "2025-11-30T00:00:20Z", "kind": "command", "account": "durissbs", "key": "aibot", "user": "durissbs", "cwd": "/home/durissbs", "command": "cat > notes <<EOF\\nhéllo\\t\\"quoted\\" \\\\ back\\nEOF", "session": 7, "prev": "e43f8435e66f9af19a375198b1b04fe5f0bc4cca5ee2ab8b4073710b1f6917a0", "hash": "a84cab4bcb4e203c83362602f11ea3a642eb01b46d28a57a4f4eef0e2cee93d3"}',
];
const DAY_TWO = [
  '{"seq": 3, "time": "2025-12-01T00:00:05Z", "kind": "notice", "account": "", "key": "", "user": "", "cwd": "", "command": "The server booted.", "session": 0, "prev": "a84cab4bcb4e203c83362602f11ea3a642eb01b46d28a57a4f4eef0e2cee93d3", "hash": "662ea800537960fc8daee404317b3feedcc3c4f265cb3049e89aef33e0ee3aea"}',
  '{"seq": 4, "time": "2025-12-01T00:00:30Z", "kind": "command", "account": "adamr", "key": "adamr", "user": "root", "cwd": "/root", "command": "mysql -p[secret:269f89f191ad] duris", "session": 8, "prev": "662ea800537960fc8daee404317b3feedcc3c4f265cb3049e89aef33e0ee3aea", "hash": "22c7bfad12188baaa3a47082ef774756061befec81debbbe0e86097ddf24664a"}',
];
const GENESIS = '0'.repeat(64);
const ALL: ServerCommandQuery = { limit: 500 };

let directory: string;

async function writeDay(date: string, lines: string[]): Promise<void> {
  await writeFile(path.join(directory, `${date}.jsonl`), lines.join('\n') + '\n');
}

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

/** Entries chained after (seq, prev), as the publisher writes them. */
function chain(
  seq: number,
  prev: string,
  specs: Partial<ServerCommandEntry>[],
): { lines: string[]; seq: number; hash: string } {
  const lines = specs.map((spec) => {
    seq += 1;
    const entry: ServerCommandEntry = {
      seq,
      time: '2026-11-30T03:00:00Z',
      kind: 'command',
      account: 'durissbs',
      key: 'aibot',
      user: 'durissbs',
      cwd: '/home/durissbs',
      command: `command ${seq}`,
      session: 7,
      prev,
      hash: '',
      ...spec,
    };
    entry.hash = serverCommandEntryHash(entry);
    prev = entry.hash;
    return JSON.stringify(entry);
  });
  return { lines, seq, hash: prev };
}

/** Removes the 2025 fixture days, so a recent day starts its own chain. */
async function onlyRecentDays(): Promise<void> {
  await rm(path.join(directory, '2025-11-30.jsonl'));
  await rm(path.join(directory, '2025-12-01.jsonl'));
}

beforeEach(async () => {
  resetServerCommandCacheForTests();
  directory = await mkdtemp(path.join(os.tmpdir(), 'durisweb-server-commands-'));
  await writeDay('2025-11-30', DAY_ONE);
  await writeDay('2025-12-01', DAY_TWO);
  await writeFile(path.join(directory, 'notes.txt'), 'not a day');
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('server command days', () => {
  it('lists days newest first and ignores other files', async () => {
    expect(await listServerCommandDays(directory)).toEqual(['2025-12-01', '2025-11-30']);
  });

  it('lists no days when the log directory does not exist yet', async () => {
    expect(await listServerCommandDays(path.join(directory, 'missing'))).toEqual([]);
  });

  it('reports the newest entry as the chain head', async () => {
    expect(await readServerCommandHead(directory)).toEqual({
      seq: 4,
      hash: '22c7bfad12188baaa3a47082ef774756061befec81debbbe0e86097ddf24664a',
      time: '2025-12-01T00:00:30Z',
    });
  });

  it('matches the hashes the DurisMUD publisher wrote', () => {
    for (const line of [...DAY_ONE, ...DAY_TWO]) {
      const entry = parseServerCommandEntry(line);
      expect(entry).toBeDefined();
      expect(entry && serverCommandEntryHash(entry)).toBe(entry?.hash);
    }
  });
});

describe('server command chain', () => {
  it('returns a day newest first with an intact chain linked to the day before', async () => {
    const day = await readServerCommandDay(directory, '2025-12-01', ALL);
    expect(day.entries.map((entry) => entry.seq)).toEqual([4, 3]);
    expect(day.entries[0].command).toBe('mysql -p[secret:269f89f191ad] duris');
    expect(day).toMatchObject({ total: 2, matched: 2, nextBefore: null });
    expect(day.chain).toEqual({ intact: true, startsChain: false });
  });

  it('accepts a dangling first link only at the edge of the retention window', async () => {
    await rm(path.join(directory, '2025-11-30.jsonl'));
    expect((await readServerCommandDay(directory, '2025-12-01', ALL)).chain).toEqual({
      intact: true,
      startsChain: true,
    });

    await writeDay(daysAgo(2), chain(10, 'a'.repeat(64), [{}, {}]).lines);
    await rm(path.join(directory, '2025-12-01.jsonl'));
    expect((await readServerCommandDay(directory, daysAgo(2), ALL)).chain).toEqual({
      intact: false,
      brokenAtLine: 1,
      reason: 'earlier-days-missing',
      startsChain: true,
    });
  });

  it('accepts a recent first day that starts the chain', async () => {
    await onlyRecentDays();
    await writeDay(daysAgo(1), chain(0, GENESIS, [{}]).lines);
    expect((await readServerCommandDay(directory, daysAgo(1), ALL)).chain).toEqual({
      intact: true,
      startsChain: true,
    });
  });

  it('reports an edited entry', async () => {
    await writeDay('2025-12-01', [
      DAY_TWO[0],
      DAY_TWO[1].replace('adamr", "user', 'someone", "user'),
    ]);
    expect((await readServerCommandDay(directory, '2025-12-01', ALL)).chain).toEqual({
      intact: false,
      brokenAtLine: 2,
      reason: 'changed',
      startsChain: false,
    });
  });

  it('reports a removed entry, including the last entry of the day before', async () => {
    await writeDay('2025-11-30', [DAY_ONE[0]]);
    expect((await readServerCommandDay(directory, '2025-12-01', ALL)).chain).toMatchObject({
      intact: false,
      brokenAtLine: 1,
      reason: 'changed',
    });
    await writeDay('2025-11-30', DAY_ONE);
    await writeDay('2025-12-01', [DAY_TWO[1]]);
    expect((await readServerCommandDay(directory, '2025-12-01', ALL)).chain.brokenAtLine).toBe(1);
  });

  it('reports and skips a line that is not an entry', async () => {
    await writeDay('2025-11-30', [DAY_ONE[0], '{"seq": "oops"}', DAY_ONE[1]]);
    const day = await readServerCommandDay(directory, '2025-11-30', ALL);
    expect(day.entries.map((entry) => entry.seq)).toEqual([2, 1]);
    expect(day.chain).toEqual({
      intact: false,
      brokenAtLine: 2,
      reason: 'changed',
      startsChain: true,
    });
  });

  it('reports an over-long line without failing the day', async () => {
    await onlyRecentDays();
    const date = daysAgo(1);
    const first = chain(0, GENESIS, [{}]);
    const rest = chain(first.seq, first.hash, [{}]);
    await writeDay(date, [first.lines[0], 'x'.repeat(70_000), rest.lines[0]]);
    const day = await readServerCommandDay(directory, date, ALL);
    expect(day.entries.map((entry) => entry.seq)).toEqual([2, 1]);
    expect(day.chain).toMatchObject({ intact: false, brokenAtLine: 2 });
  });

  it('answers 404 for a day without a file', async () => {
    await expect(readServerCommandDay(directory, '2025-12-02', ALL)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe('server command pages', () => {
  const date = daysAgo(1);
  beforeEach(async () => {
    await onlyRecentDays();
    const specs: Partial<ServerCommandEntry>[] = [{ command: 'rm -rf /srv/evidence' }];
    for (let i = 0; i < 1200; i += 1)
      specs.push(i % 3 === 0 ? { account: 'adamr', key: 'adamr' } : { kind: 'login', command: '' });
    await writeDay(date, chain(0, GENESIS, specs).lines);
  });

  it('pages back to the oldest entry however many came after it', async () => {
    const seen: number[] = [];
    let before: number | undefined;
    for (;;) {
      const page = await readServerCommandDay(directory, date, { limit: 500, before });
      seen.push(...page.entries.map((entry) => entry.seq));
      if (page.nextBefore === null) break;
      before = page.nextBefore;
    }
    expect(seen).toHaveLength(1201);
    expect(seen[seen.length - 1]).toBe(1);
  });

  it('filters the whole day on the server', async () => {
    const found = await readServerCommandDay(directory, date, { limit: 10, text: 'EVIDENCE' });
    expect(found.entries.map((entry) => entry.command)).toEqual(['rm -rf /srv/evidence']);
    expect(found).toMatchObject({ total: 1201, matched: 1, nextBefore: null });

    const adamr = await readServerCommandDay(directory, date, { limit: 500, account: 'adamr' });
    expect(adamr.matched).toBe(400);
    expect(adamr.entries.every((entry) => entry.account === 'adamr')).toBe(true);
    expect(adamr.accounts).toEqual(['adamr', 'durissbs']);
    const logins = await readServerCommandDay(directory, date, { limit: 1, kind: 'login' });
    expect(logins).toMatchObject({ matched: 800, nextBefore: logins.entries[0].seq });
  });
});

describe('server command cache', () => {
  beforeEach(onlyRecentDays);

  it('reads what was appended, but not a line still being written', async () => {
    const date = daysAgo(1);
    const file = path.join(directory, `${date}.jsonl`);
    const first = chain(0, GENESIS, [{}, {}]);
    await writeDay(date, first.lines);
    expect((await readServerCommandDay(directory, date, ALL)).total).toBe(2);

    const more = chain(first.seq, first.hash, [{}, {}]);
    await appendFile(file, `${more.lines[0]}\n${more.lines[1].slice(0, 40)}`);
    const partial = await readServerCommandDay(directory, date, ALL);
    expect(partial.total).toBe(3);
    expect(partial.chain.intact).toBe(true);

    await appendFile(file, `${more.lines[1].slice(40)}\n`);
    const whole = await readServerCommandDay(directory, date, ALL);
    expect(whole.entries.map((entry) => entry.seq)).toEqual([4, 3, 2, 1]);
    expect(whole.chain.intact).toBe(true);
  });

  it('reads a rewritten, shorter file again from the start', async () => {
    const date = daysAgo(1);
    const first = chain(0, GENESIS, [{}, {}, {}]);
    await writeDay(date, first.lines);
    await readServerCommandDay(directory, date, ALL);
    await writeDay(date, [first.lines[0], first.lines[2]]);
    expect((await readServerCommandDay(directory, date, ALL)).chain).toMatchObject({
      intact: false,
      brokenAtLine: 2,
    });
  });
});
